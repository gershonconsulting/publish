export const runtime = "edge";
/**
 * /api/kb-review/:token — Knowledge validation (v0.16.0), scoped to one company and
 * one level (ki_… = internal check by the Gershon team, kc_… = the client).
 * The client level answers "not open yet" until released. Rotating the link in
 * Knowledge Base → Validation revokes it.
 *
 * v0.34.0 (Olivier 2026-12-01): the link alone is no longer the access. A client signs
 * in with LinkedIn and must be one of the company's reviewers; the ki_ link is for the
 * Gershon team (signed in to Publish) only; a team member opening the client link sees
 * a preview. The name on a verdict is the LinkedIn / Publish name, never a typed one.
 * Every opening and verdict is logged (Publish → Review access).
 *
 * GET  → { level, client, logoUrl, agency, open, sections, summary, viewer }
 * POST { section, status: "ok" | "changes", comment?, text? }
 *      text (internal only) saves a corrected section to the Knowledge Base
 *      and records the verdict on the new text.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { reviewPage, submitVerdict } from "@/lib/kb-validation";
import { kbLinkOf } from "@/lib/review-links";
import { viewerOf, logAction } from "@/lib/review-access";
import { gateResponse, viewerBlock, PREVIEW_ONLY } from "@/lib/review-gate";

const GONE = "This review link is not valid any more.";

async function brandOf(orgId: string, clientId: string) {
  const [c, o] = await Promise.all([
    prisma.client.findFirst({ where: { id: clientId }, select: { name: true, logoUrl: true } }),
    prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } }),
  ]);
  return { client: c?.name || "", logoUrl: c?.logoUrl || null, agency: o?.name || "" };
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const link = await kbLinkOf(token);
  if (!link) return NextResponse.json({ success: false, error: GONE }, { status: 404 });
  try {
    const v = await viewerOf(req, link);
    const gate = gateResponse(v, await brandOf(link.orgId, link.clientId));
    if (gate) return gate;
    return NextResponse.json({ success: true, data: { ...(await reviewPage(link.orgId, link.clientId, link.kbLevel)), viewer: viewerBlock(v) } });
  } catch {
    return NextResponse.json({ success: false, error: "Could not load." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const link = await kbLinkOf(token);
  if (!link) return NextResponse.json({ success: false, error: GONE }, { status: 404 });
  const v = await viewerOf(req, link, { log: false });
  const gate = gateResponse(v, { client: link.company, logoUrl: null, agency: "" });
  if (gate) return gate;
  const d = v.decision;
  if ((d.kind !== "client" && d.kind !== "team") || !d.canAct) return NextResponse.json({ success: false, error: PREVIEW_ONLY }, { status: 403 });
  const b = (await req.json().catch(() => null)) as { section?: unknown; status?: unknown; comment?: unknown; text?: unknown } | null;
  if (!b || typeof b.section !== "string" || (b.status !== "ok" && b.status !== "changes")) {
    return NextResponse.json({ success: false, error: "Bad request" }, { status: 400 });
  }
  try {
    const text = typeof b.text === "string" ? b.text : null;
    const comment = typeof b.comment === "string" ? b.comment : null;
    const out = await submitVerdict(link.orgId, link.clientId, link.kbLevel, { section: b.section, status: b.status, comment, name: d.name, text });
    if ("error" in out) return NextResponse.json({ success: false, error: out.error }, { status: 400 });
    await logAction(req, link.orgId, v.scope, v, link.label, text !== null ? "kb_edited" : b.status === "ok" ? "kb_correct" : "kb_changes", [b.section], comment);
    return NextResponse.json({ success: true, data: out });
  } catch {
    return NextResponse.json({ success: false, error: "Could not save." }, { status: 500 });
  }
}
