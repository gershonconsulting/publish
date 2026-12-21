/**
 * v0.40.0 — companies we stopped working with. Rules and wording: lib/client-ended-model.ts.
 * Stored per company in org_settings client_ended:<clientId> (no schema change, Social untouched).
 */
import prisma from "@/lib/db-raw";
import { ENDED_PREFIX, clientIdOfKey, endedKey, endedMessage, makeEnded, notEndedWhere, parseEnded, type EndedInfo } from "@/lib/client-ended-model";
import { addEvent, unscheduleItem } from "@/lib/publishing";

export { endedMessage, type EndedInfo };

/** Every ended company of a workspace → when / by whom. */
export async function endedMap(orgId: string): Promise<Map<string, EndedInfo>> {
  const rows = await prisma.orgSetting.findMany({
    where: { organizationId: orgId, key: { startsWith: ENDED_PREFIX } },
    select: { key: true, value: true },
  });
  const out = new Map<string, EndedInfo>();
  for (const r of rows) {
    const id = clientIdOfKey(r.key);
    const info = parseEnded(r.value);
    if (id && info) out.set(id, info);
  }
  return out;
}

export async function endedIds(orgId: string): Promise<Set<string>> {
  return new Set((await endedMap(orgId)).keys());
}

/** Where-fragment leaving the ended companies out: `{ ...base, ...(await notEnded(orgId)) }`. */
export async function notEnded(orgId: string): Promise<{ NOT?: { id: { in: string[] } } }> {
  return notEndedWhere(await endedIds(orgId));
}

export async function endedInfo(orgId: string, clientId: string): Promise<EndedInfo | null> {
  const r = await prisma.orgSetting.findUnique({ where: { organizationId_key: { organizationId: orgId, key: endedKey(clientId) } } });
  return parseEnded(r?.value);
}

/** null when Publish may create content for this company, else the sentence to show. */
export async function endedRefusal(orgId: string, clientId: string): Promise<string | null> {
  const info = await endedInfo(orgId, clientId);
  if (!info) return null;
  const c = await prisma.client.findFirst({ where: { id: clientId, organizationId: orgId }, select: { name: true } });
  return endedMessage(c?.name || "this company", info);
}

/**
 * Mark a company as ended. Posts scheduled for later go back to "Approved" (a note on each
 * post says why); drafts, posts waiting for the client and everything published stay as they are.
 */
export async function markEnded(orgId: string, clientId: string, by: string, reason?: string | null): Promise<EndedInfo> {
  const existing = await endedInfo(orgId, clientId);
  if (existing) return existing;
  const info = makeEnded(by, reason);
  const future = await prisma.contentItem.findMany({
    where: { organizationId: orgId, clientId, status: "SCHEDULED", scheduledAt: { gt: new Date() } },
    select: { id: true, version: true },
  });
  let unscheduled = 0;
  for (const it of future) {
    // A delivery already posting or posted → leave the post alone.
    const busy = await prisma.scheduledPost.count({ where: { contentId: it.id, status: { notIn: ["SCHEDULED"] } } });
    if (busy) continue;
    await unscheduleItem(orgId, it.id);
    await addEvent(orgId, it.id, it.version, "comment", "team", "Publishing",
      `Taken off the calendar: we stopped working with this company (${info.by}). Nothing was deleted.`).catch(() => null);
    unscheduled++;
  }
  const value = JSON.stringify({ ...info, unscheduled });
  await prisma.orgSetting.upsert({
    where: { organizationId_key: { organizationId: orgId, key: endedKey(clientId) } },
    create: { organizationId: orgId, key: endedKey(clientId), value },
    update: { value },
  });
  return { ...info, unscheduled };
}

/** "Working with them again": Publish may create content for the company again. */
export async function markWorking(orgId: string, clientId: string): Promise<boolean> {
  const r = await prisma.orgSetting.deleteMany({ where: { organizationId: orgId, key: endedKey(clientId) } });
  return r.count > 0;
}
