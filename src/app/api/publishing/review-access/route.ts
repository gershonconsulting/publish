export const runtime = "edge";
/**
 * /api/publishing/review-access (v0.34.0) — who may open each company's review links,
 * pending access requests, and the log of sign-ins, openings and approvals.
 *   GET  ?client=<id>  → AccessOverview[] (one company, or every company with activity)
 *   POST { scope, action: grant|refuse|remove (sub) | add_email|remove_email (email) | add_domain|remove_domain (domain) }
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { publishingCaller } from "@/lib/publishing-auth";
import { accessOverview, changeAccess, type AccessChange } from "@/lib/review-access";

export async function GET(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  const client = req.nextUrl.searchParams.get("client") || null;
  try {
    return NextResponse.json({ success: true, data: await accessOverview(c.orgId, client) });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const b = (await req.json().catch(() => null)) as ({ scope?: unknown } & Record<string, unknown>) | null;
  const scope = typeof b?.scope === "string" ? b.scope : "";
  const action = typeof b?.action === "string" ? b.action : "";
  if (!scope) return NextResponse.json({ success: false, error: "Bad request" }, { status: 400 });
  if (scope !== "ws") {
    const ok = await prisma.client.findFirst({ where: { id: scope, organizationId: c.orgId }, select: { id: true } });
    if (!ok) return NextResponse.json({ success: false, error: "Company not found" }, { status: 404 });
  }
  let ch: AccessChange | null = null;
  if (["grant", "refuse", "remove"].includes(action) && typeof b?.sub === "string") ch = { action: action as "grant", sub: b.sub };
  else if (["add_email", "remove_email"].includes(action) && typeof b?.email === "string") ch = { action: action as "add_email", email: b.email };
  else if (["add_domain", "remove_domain"].includes(action) && typeof b?.domain === "string") ch = { action: action as "add_domain", domain: b.domain };
  if (!ch) return NextResponse.json({ success: false, error: "Bad request" }, { status: 400 });
  try {
    const err = await changeAccess(c.orgId, scope, ch, c.name || "Gershon team");
    if (err) return NextResponse.json({ success: false, error: err }, { status: 400 });
    return NextResponse.json({ success: true, data: await accessOverview(c.orgId, scope === "ws" ? null : scope) });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
