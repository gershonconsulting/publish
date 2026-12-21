export const runtime = "edge";
/**
 * /api/publishing/client-ended — v0.40.0 companies we stopped working with
 * (Olivier 2026-12-21: "We can stop creating content for the companies we stop working for").
 *
 * GET                    → every ended company: { clientId, name, since, by, reason, unscheduled }
 * GET ?clientId=…        → { ended: EndedInfo | null, future: posts still scheduled after now }
 * POST   { clientId, reason? } → mark ended: Publish creates nothing new for it, future scheduled
 *                               posts go back to "Approved" (nothing deleted)
 * DELETE { clientId }          → "Working with them again"
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { publishingCaller } from "@/lib/publishing-auth";
import { PUBLISHING_CLIENT_WHERE } from "@/lib/publishing";
import { endedInfo, endedMap, markEnded, markWorking } from "@/lib/client-ended";

async function company(orgId: string, id: unknown) {
  if (typeof id !== "string" || !id) return null;
  return prisma.client.findFirst({ where: { id, organizationId: orgId, ...PUBLISHING_CLIENT_WHERE }, select: { id: true, name: true } });
}

export async function GET(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  const clientId = new URL(req.url).searchParams.get("clientId");
  if (clientId) {
    const cl = await company(c.orgId, clientId);
    if (!cl) return NextResponse.json({ success: false, error: "Unknown company." }, { status: 404 });
    const future = await prisma.contentItem.count({ where: { organizationId: c.orgId, clientId: cl.id, status: "SCHEDULED", scheduledAt: { gt: new Date() } } });
    return NextResponse.json({ success: true, data: { clientId: cl.id, name: cl.name, ended: await endedInfo(c.orgId, cl.id), future, canWrite: c.canWrite } });
  }
  const map = await endedMap(c.orgId);
  const names = new Map((await prisma.client.findMany({ where: { id: { in: [...map.keys()] }, organizationId: c.orgId }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
  const list = [...map.entries()].map(([id, info]) => ({ clientId: id, name: names.get(id) || "—", ...info })).sort((a, b) => a.name.localeCompare(b.name));
  return NextResponse.json({ success: true, data: { ended: list, canWrite: c.canWrite } });
}

export async function POST(req: NextRequest) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const b = (await req.json().catch(() => null)) as { clientId?: unknown; reason?: unknown } | null;
  const cl = await company(c.orgId, b?.clientId);
  if (!cl) return NextResponse.json({ success: false, error: "Pick the company first." }, { status: 400 });
  const info = await markEnded(c.orgId, cl.id, c.name, typeof b?.reason === "string" ? b.reason : null);
  return NextResponse.json({ success: true, data: { clientId: cl.id, name: cl.name, ended: info } });
}

export async function DELETE(req: NextRequest) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const b = (await req.json().catch(() => null)) as { clientId?: unknown } | null;
  const cl = await company(c.orgId, b?.clientId ?? new URL(req.url).searchParams.get("clientId"));
  if (!cl) return NextResponse.json({ success: false, error: "Pick the company first." }, { status: 400 });
  const changed = await markWorking(c.orgId, cl.id);
  return NextResponse.json({ success: true, data: { clientId: cl.id, name: cl.name, ended: null, changed } });
}
