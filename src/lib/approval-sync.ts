/**
 * v0.40.1 — posts shared on an approval link are "Waiting for validation", never "Draft".
 * Rules: sharedPostState() in lib/approval-links-model.ts. No email is ever sent from here.
 *
 * INTERNAL companies are left out: their waiting posts are approved automatically after 48 h
 * (Autopilot), so an old draft must not be moved without a person asking for it.
 */
import prisma from "@/lib/db-raw";
import { APPROVAL_PREFIX, approvalRecord, sharedPostState } from "@/lib/approval-links-model";
import { submitForReview } from "@/lib/publishing-review";

export type NotReady = { id: string; title: string; reason: string };
export const HELD_REASON = "Put back to draft by the team — send it again when it is ready.";

/** Moves the link's remaining drafts to "Waiting for validation"; says why a post could not move. */
export async function syncSharedPosts(orgId: string, ids: string[], batch: string, by: string): Promise<{ submitted: number; notReady: NotReady[] }> {
  const out = { submitted: 0, notReady: [] as NotReady[] };
  if (!ids.length) return out;
  const internal = await prisma.client.findMany({ where: { organizationId: orgId, clientType: "INTERNAL" }, select: { id: true } });
  const internalIds = new Set(internal.map((c) => c.id));
  const found = await prisma.contentItem.findMany({
    where: { organizationId: orgId, id: { in: ids }, status: "DRAFT" },
    select: {
      id: true, clientId: true, status: true, title: true, text: true,
      comments: { where: { kind: { in: ["submitted", "reopened"] } }, select: { kind: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  for (const d of found.filter((i) => !i.clientId || !internalIds.has(i.clientId))) {
    const state = sharedPostState({ status: d.status, lastMove: d.comments[0]?.kind });
    if (state === "leave") continue;
    const err = state === "held"
      ? HELD_REASON
      : await submitForReview(orgId, d.id, by, { notify: false, batch, preparePictures: false }).catch((e) => (e instanceof Error ? e.message : "failed"));
    if (err) out.notReady.push({ id: d.id, title: d.title || d.text.slice(0, 60), reason: err });
    else out.submitted++;
  }
  return out;
}

/** After the team changed a post: the new version goes back to the client if the post is on an approval link. */
export async function resubmitIfShared(orgId: string, itemId: string, by: string): Promise<void> {
  try {
    const rows = await prisma.orgSetting.findMany({
      where: { organizationId: orgId, key: { startsWith: APPROVAL_PREFIX }, value: { contains: itemId } },
      orderBy: { createdAt: "desc" },
    });
    for (const row of rows) {
      let value: unknown = null;
      try { value = JSON.parse(row.value); } catch { continue; }
      const link = approvalRecord.safeParse(value);
      if (!link.success || !link.data.ids.includes(itemId)) continue;
      await syncSharedPosts(orgId, [itemId], link.data.name, by);
      return;
    }
  } catch (e) {
    // The edit itself is saved; the next opening of the link (or of Approvals) tries again.
    console.warn("[approvals] could not send the new version back to the client", e);
  }
}
