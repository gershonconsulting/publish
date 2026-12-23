export const runtime = "edge";
/**
 * /api/review/:token — the client's review portal (v4.37.0). No account:
 * the private link IS the access, scoped to one client of one workspace.
 * Rotating the link in Publishing → Accounts revokes it.
 *
 * v0.34.0 (Olivier 2026-12-01): the link is no longer enough — the reviewer signs in with
 * LinkedIn and must be one of the company's reviewers (lib/review-access-model.ts); the
 * name on an approval is the LinkedIn name, never a typed one; every opening and action
 * is logged (Publish → Review access). A Gershon team member sees a preview only.
 *
 * GET  → { client, items: posts waiting for review + recent history, with threads, viewer }
 * POST { contentId, action: "comment" | "request_changes" | "approve", name?, body?, versions? }
 *      → comment / request_changes are logged and emailed to the team; since v0.31.0
 *        no new version is written automatically (the team revises by hand).
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import type { Prisma } from "@prisma/client";
import { postsLinkOf } from "@/lib/review-links";
import { viewerOf, logAction, getLog } from "@/lib/review-access";
import { gateResponse, viewerBlock, PREVIEW_ONLY } from "@/lib/review-gate";
import { verifiedApprovals, type LogEvent } from "@/lib/review-access-model";
import { clientAction, type ClientAction } from "@/lib/publishing-review";
import { CLIENT_MESSAGE, clientVisibleEvents } from "@/lib/review-thread";
import { choicesFor } from "@/lib/picture-choices";
import { readFocus, reviewScope } from "@/lib/review-focus";
import { approvalScope, approvalActionIds, changedSince } from "@/lib/approval-links-model";
import { syncSharedPosts } from "@/lib/approval-sync";

const ITEM_SELECT = {
  id: true, title: true, text: true, textX: true, platforms: true, status: true, scheduledAt: true, version: true,
  approvedAt: true, approvedBy: true, updatedAt: true,
  comments: {
    where: { kind: { in: ["comment", "submitted", "changes_requested", "approved", "edited", "revised", "published", CLIENT_MESSAGE] } },
    select: { id: true, authorName: true, authorRole: true, kind: true, body: true, version: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  },
  deliveries: { select: { platform: true, status: true, postUrl: true, postedAt: true } },
  media: { select: { id: true, key: true, position: true, width: true, height: true }, orderBy: { position: "asc" } },
} satisfies Prisma.ContentItemSelect;

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const link = await postsLinkOf(token);
  if (!link) return NextResponse.json({ success: false, error: "This review link is not valid any more." }, { status: 404 });
  const r = link.r;
  const [client, org] = await Promise.all([
    r.clientId ? prisma.client.findFirst({ where: { id: r.clientId, organizationId: r.orgId }, select: { name: true, logoUrl: true } }) : null,
    prisma.organization.findUnique({ where: { id: r.orgId }, select: { name: true } }),
  ]);
  const brand = { client: client?.name || r.approval?.scopeName || "", logoUrl: client?.logoUrl || null, agency: org?.name || "" };
  const v = await viewerOf(req, link);
  const gate = gateResponse(v, brand);
  if (gate) return gate;
  // v0.40.1: a post on this link never stays in "Draft" — the client gets the Approve button.
  if (r.approval) await syncSharedPosts(r.orgId, r.approval.ids, r.approval.name, "Approvals").catch((e) => console.warn("[approvals] sync failed", e));
  const [waiting, history, log] = await Promise.all([
    // v0.25.1: waiting posts and history are read separately — with one "take 100" ordered by
    // date, a company with a long history could lose the batch the email was about.
    prisma.contentItem.findMany({
      where: r.approval
        ? { organizationId: r.orgId, ...(r.clientId ? { clientId: r.clientId } : {}), id: { in: r.approval.ids } }
        : { organizationId: r.orgId, clientId: r.clientId, status: { in: ["IN_REVIEW", "CHANGES_REQUESTED"] } },
      select: ITEM_SELECT,
      orderBy: [{ scheduledAt: "asc" }, { updatedAt: "desc" }],
      ...(r.approval ? {} : { take: 300 }),
    }),
    r.approval ? [] : prisma.contentItem.findMany({
      where: {
        organizationId: r.orgId,
        clientId: r.clientId,
        status: { in: ["APPROVED", "SCHEDULED", "PUBLISHED", "PARTIAL"] },
        updatedAt: { gt: new Date(Date.now() - 60 * 86400000) },
      },
      select: ITEM_SELECT,
      orderBy: [{ scheduledAt: "asc" }, { updatedAt: "desc" }],
      take: 100,
    }),
    getLog(r.orgId, v.scope),
  ]);
  const verified = verifiedApprovals(log);
  // v0.28.0: only the posts the email was about (or, on a bare link, the ones waiting) —
  // never last month's published posts.
  const items = r.approval ? approvalScope(waiting, r.approval.ids) : reviewScope([...waiting, ...history], readFocus(new URL(req.url).searchParams));
  // v0.16.2: the previous comment exchange is internal — never sent to the reviewer.
  // v0.27.0: pictures the client chooses from (waiting posts only; bytes served by …/picture/<post>/<id>).
  const choices = await choicesFor(r.orgId, waiting.map((w) => w.id));
  const visible = items.map((i) => ({
    ...i,
    approvedVerified: verified.has(i.id),
    comments: clientVisibleEvents(i.comments),
    pictureChoices: (choices[i.id] || []).map((c) => ({ id: c.id, width: c.width, height: c.height, label: c.label || null, url: `/api/review/${token}/picture/${i.id}/${c.id}` })),
  }));
  return NextResponse.json({ success: true, data: { ...brand, approvalName: r.approval?.name || null, items: visible, viewer: viewerBlock(v), hasLibrary: link.clientIds.length === 1 } });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const link = await postsLinkOf(token);
  if (!link) return NextResponse.json({ success: false, error: "This review link is not valid any more." }, { status: 404 });
  const r = link.r;
  const v = await viewerOf(req, link, { log: false });
  const gate = gateResponse(v, { client: link.company, logoUrl: null, agency: "" });
  if (gate) return gate;
  if (v.decision.kind !== "client") return NextResponse.json({ success: false, error: PREVIEW_ONLY }, { status: 403 });
  // v0.34.0: the name is the LinkedIn name — never what the browser typed.
  const who = v.decision.name;
  // v0.37.0: the post's log says who validated AND how they were identified.
  const identity = signedLine(v.who?.email ?? null);
  const b = (await req.json().catch(() => null)) as { contentId?: string; action?: string; name?: string; body?: string; ids?: unknown; versions?: unknown } | null;
  const action = b?.action as ClientAction;
  if (!["comment", "request_changes", "approve", "approve_all", "choose_picture"].includes(action) || (action !== "approve_all" && !b?.contentId)) {
    return NextResponse.json({ success: false, error: "Bad request" }, { status: 400 });
  }
  const out: { revised?: import("@/lib/publishing-revise").ReviseResult; note?: string | null } = {};
  // v0.25.1: "Approve all" on a focused link approves only the posts shown (ids).
  const ids = Array.isArray(b?.ids) ? (b!.ids as unknown[]).filter((x): x is string => typeof x === "string").slice(0, r.approval ? 2000 : 300) : null;
  // v0.40.1: the approval covers the version on the client's screen, not one saved meanwhile.
  if (action === "approve" || action === "approve_all") {
    const seen = b?.versions && typeof b.versions === "object" ? (b.versions as Record<string, unknown>) : null;
    const asked = action === "approve" ? [b!.contentId!] : ids ?? [];
    const now = seen ? await prisma.contentItem.findMany({ where: { organizationId: r.orgId, id: { in: asked } }, select: { id: true, version: true } }) : [];
    const n = changedSince(now, seen).length;
    if (n) return NextResponse.json({ success: false, changed: true, error: `${n === 1 ? "A post was" : `${n} posts were`} updated since you opened this page. The new version is now shown — please check it, then approve.` }, { status: 409 });
  }
  if (r.approval) {
    if (action !== "approve_all" && !r.approval.ids.includes(b!.contentId!)) {
      return NextResponse.json({ success: false, error: "Post not found in this approval link." }, { status: 404 });
    }
    const allowed = approvalActionIds(r.approval.ids, ids);
    const targets = await prisma.contentItem.findMany({
      where: { organizationId: r.orgId, ...(r.clientId ? { clientId: r.clientId } : {}),
        id: action === "approve_all" ? { in: allowed } : b!.contentId!,
        ...(action === "approve_all" ? { status: "IN_REVIEW" } : {}) },
      select: { id: true, clientId: true },
    });
    if (!targets.length) return NextResponse.json({ success: false, error: "No matching post to review." }, { status: 400 });
    const errors: string[] = [];
    const notes: string[] = [];
    const groups = action === "approve_all" ? [...new Set(targets.map((t) => t.clientId))] : [targets[0].clientId];
    for (const clientId of groups) {
      const groupIds = targets.filter((t) => t.clientId === clientId).map((t) => t.id);
      const err = await clientAction(r.orgId, clientId, targets[0].id, action, who, b?.body ?? null, out, groupIds, identity);
      if (err) errors.push(err);
      if (out.note) notes.push(out.note);
    }
    if (errors.length) return NextResponse.json({ success: false, error: errors.join(" ") }, { status: 400 });
    await logAction(req, r.orgId, v.scope, v, link.label, EVENT[action], action === "approve_all" ? allowed : [b!.contentId!], logDetail(action, b?.body));
    return NextResponse.json({ success: true, revised: out.revised ?? null, note: notes.join(" ") || null });
  }
  const err = await clientAction(r.orgId, r.clientId, b?.contentId || "", action, who, b?.body ?? null, out, ids, identity);
  if (err) return NextResponse.json({ success: false, error: err }, { status: 400 });
  await logAction(req, r.orgId, v.scope, v, link.label, EVENT[action], action === "approve_all" ? (ids || []) : [b!.contentId!], logDetail(action, b?.body));
  return NextResponse.json({ success: true, revised: out.revised ?? null, note: out.note ?? null });
}

/** "Signed in with LinkedIn (arouleau@altavia.co)." */
function signedLine(email: string | null): string {
  return `Signed in with LinkedIn${email ? ` (${email})` : ""}.`;
}

const EVENT: Record<ClientAction, LogEvent> = {
  approve: "approved", approve_all: "approved_all", request_changes: "changes_requested", comment: "commented", choose_picture: "picture_chosen",
};
function logDetail(action: ClientAction, body: string | undefined): string | null {
  if (action === "comment" || action === "request_changes") return (body || "").trim().slice(0, 300) || null;
  if (action === "approve" && body?.trim()) return `note: ${body.trim().slice(0, 280)}`;
  return null;
}
