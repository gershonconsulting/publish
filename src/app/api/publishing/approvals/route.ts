export const runtime = "edge";
import { NextRequest, NextResponse } from "next/server";
import { endedMap, endedMessage } from "@/lib/client-ended";
import prisma from "@/lib/db-raw";
import { publishingCaller } from "@/lib/publishing-auth";
import { reviewUrl } from "@/lib/publishing";
import { APPROVAL_PREFIX, approvalInput, approvalProgress, approvalRecord, approvalUpdate, idsToSubmit, mixesCompanies, ONE_COMPANY } from "@/lib/approval-links-model";
import { submitForReview } from "@/lib/publishing-review";
import { syncSharedPosts, type NotReady } from "@/lib/approval-sync";
import { LINKEDIN_MAX, MAX_IMAGES, getSettings, xMax } from "@/lib/publishing";

type Skipped = { id: string; title: string; reason: string };

/**
 * v0.31.0 (Aina 2026-11-27): the posts of an approval link are put in "Waiting for approval"
 * (IN_REVIEW) so the client gets the Approve button. No email — the team shares the link.
 * A post that is not ready (no picture, too long for X…) stays as it is and is reported.
 */
async function submitSelection(orgId: string, ids: string[], by: string, batch: string): Promise<{ submitted: number; skipped: Skipped[] }> {
  const items = await prisma.contentItem.findMany({ where: { organizationId: orgId, id: { in: ids } }, select: { id: true, status: true, title: true, text: true } });
  const skipped: Skipped[] = [];
  let submitted = 0;
  for (const id of idsToSubmit(items, ids)) {
    const err = await submitForReview(orgId, id, by, { notify: false, batch }).catch((e) => (e instanceof Error ? e.message : "failed"));
    const it = items.find((i) => i.id === id)!;
    if (err) skipped.push({ id, title: it.title || it.text.slice(0, 60), reason: err });
    else submitted++;
  }
  return { submitted, skipped };
}

export async function GET(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  const sp = new URL(req.url).searchParams;
  const editToken = sp.get("token");
  if (editToken) {
    const row = await prisma.orgSetting.findFirst({ where: { organizationId: c.orgId, key: APPROVAL_PREFIX + editToken } });
    let value: unknown = null;
    try { value = row ? JSON.parse(row.value) : null; } catch { value = null; }
    const rec = approvalRecord.safeParse(value);
    if (!rec.success) return NextResponse.json({ success: false, error: "Approval link not found." }, { status: 404 });
    return NextResponse.json({ success: true, data: { token: editToken, name: rec.data.name, clientId: rec.data.clientId, ids: rec.data.ids } });
  }
  if (sp.get("select") === "1") {
    const clientId = sp.get("clientId");
    // No status/date/take restriction: even old published posts are selectable.
    const [items, clients, org] = await Promise.all([
      prisma.contentItem.findMany({
        where: { organizationId: c.orgId, ...(clientId ? { clientId } : {}) },
        select: { id: true, title: true, text: true, status: true, clientId: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      }),
      prisma.client.findMany({ where: { organizationId: c.orgId }, select: { id: true, name: true, clientType: true }, orderBy: { name: "asc" } }),
      prisma.organization.findUnique({ where: { id: c.orgId }, select: { name: true } }),
    ]);
    // v0.31.0: limits + canWrite let the Approvals page open the post editor in place.
    const settings = await getSettings(c.orgId);
    const limits = { x: xMax(settings), linkedin: LINKEDIN_MAX, images: MAX_IMAGES, requireImage: settings.requireImage };
    return NextResponse.json({ success: true, data: { items, clients, workspace: org?.name || "Workspace", limits, canWrite: c.canWrite } });
  }
  const rows = await prisma.orgSetting.findMany({
    where: { organizationId: c.orgId, key: { startsWith: APPROVAL_PREFIX } },
    orderBy: { createdAt: "desc" },
  });
  const records = rows.flatMap((row) => {
    let value;
    try { value = JSON.parse(row.value); } catch { return []; }
    const record = approvalRecord.safeParse(value);
    if (!record.success) return [];
    const a = record.data;
    if (sp.get("clientId") && a.clientId !== sp.get("clientId")) return [];
    return [{ token: row.key.slice(APPROVAL_PREFIX.length), a }];
  });
  // v0.40.1: opening Approvals (sync=1, not the one-minute refresh) repairs posts already shared
  // but still in Draft, and says which ones the client can't approve yet and why.
  let notReady: Record<string, NotReady[]> | undefined;
  if (sp.get("sync") === "1" && c.canWrite) {
    notReady = {};
    for (const { token, a } of records) {
      const s = await syncSharedPosts(c.orgId, a.ids, a.name, c.name);
      if (s.notReady.length) notReady[token] = s.notReady;
    }
  }
  // v0.38.0: "X/Y posts approved" from the posts' current status — one query for every link.
  const allIds = [...new Set(records.flatMap((r) => r.a.ids))];
  const statuses = allIds.length
    ? await prisma.contentItem.findMany({ where: { organizationId: c.orgId, id: { in: allIds } }, select: { id: true, status: true } })
    : [];
  const links = records.map(({ token, a }) => {
    const progress = approvalProgress(statuses, a.ids);
    return { token, name: a.name, clientId: a.clientId, scopeName: a.scopeName, createdAt: a.createdAt,
      updatedAt: a.updatedAt || null, count: progress.total, approved: progress.approved, url: reviewUrl(token) };
  });
  return NextResponse.json({ success: true, data: { links, canWrite: c.canWrite, ...(notReady ? { notReady } : {}) } });
}

export async function POST(req: NextRequest) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const parsed = approvalInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
  const b = parsed.data;
  const [items, client, org] = await Promise.all([
    prisma.contentItem.findMany({
      where: { organizationId: c.orgId, ...(b.clientId ? { clientId: b.clientId } : {}), id: { in: b.ids } },
      select: { id: true, clientId: true },
    }),
    b.clientId ? prisma.client.findFirst({ where: { id: b.clientId, organizationId: c.orgId }, select: { name: true } }) : null,
    prisma.organization.findUnique({ where: { id: c.orgId }, select: { name: true } }),
  ]);
  if (items.length !== b.ids.length || (b.clientId && !client)) {
    return NextResponse.json({ success: false, error: "Some selected posts are no longer available in this scope. Refresh and try again." }, { status: 400 });
  }
  if (mixesCompanies(items)) return NextResponse.json({ success: false, error: ONE_COMPANY }, { status: 400 });
  // v0.40.0: no approval request for a company we stopped working with.
  const ended = await endedMap(c.orgId);
  const stopped = [...new Set(items.map((i) => i.clientId).filter((id): id is string => !!id && ended.has(id)))];
  if (stopped.length) {
    const cl = await prisma.client.findFirst({ where: { id: stopped[0], organizationId: c.orgId }, select: { name: true } });
    return NextResponse.json({ success: false, error: endedMessage(cl?.name || "this company", ended.get(stopped[0])!), ended: true }, { status: 409 });
  }
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = "ga_" + Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
  const record = { ...b, scopeName: client?.name || org?.name || "Workspace", createdAt: new Date().toISOString(), createdBy: c.name };
  // One record per request, using the existing workspace settings store. Creating a link
  // never approves or emails; since v0.31.0 its waiting-to-send posts go to "Waiting for approval".
  await prisma.orgSetting.create({ data: { organizationId: c.orgId, key: APPROVAL_PREFIX + token, value: JSON.stringify(record) } });
  const sub = await submitSelection(c.orgId, b.ids, c.name, b.name);
  return NextResponse.json({ success: true, data: { token, url: reviewUrl(token), ...sub } }, { status: 201 });
}

/** v0.31.0: edit a link's name and selection. Same token, same URL; the scope never changes. */
export async function PUT(req: NextRequest) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const parsed = approvalUpdate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
  const b = parsed.data;
  const row = await prisma.orgSetting.findFirst({ where: { organizationId: c.orgId, key: APPROVAL_PREFIX + b.token } });
  let value: unknown = null;
  try { value = row ? JSON.parse(row.value) : null; } catch { value = null; }
  const prev = approvalRecord.safeParse(value);
  if (!row || !prev.success) return NextResponse.json({ success: false, error: "Approval link not found." }, { status: 404 });
  const items = await prisma.contentItem.findMany({
    where: { organizationId: c.orgId, ...(prev.data.clientId ? { clientId: prev.data.clientId } : {}), id: { in: b.ids } },
    select: { id: true, clientId: true },
  });
  if (items.length !== b.ids.length) {
    return NextResponse.json({ success: false, error: "Some selected posts are no longer available in this scope. Refresh and try again." }, { status: 400 });
  }
  if (mixesCompanies(items)) return NextResponse.json({ success: false, error: ONE_COMPANY }, { status: 400 });
  const record = { ...prev.data, name: b.name, ids: b.ids, updatedAt: new Date().toISOString(), updatedBy: c.name };
  await prisma.orgSetting.update({ where: { id: row.id }, data: { value: JSON.stringify(record) } });
  const sub = await submitSelection(c.orgId, b.ids, c.name, b.name);
  return NextResponse.json({ success: true, data: { token: b.token, url: reviewUrl(b.token), ...sub } });
}
