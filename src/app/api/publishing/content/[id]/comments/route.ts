export const runtime = "edge";
/**
 * POST /api/publishing/content/:id/comments { body, revise? } — the team's side of the review thread. (v4.37.0)
 * v4.55.0: the comment also writes a new version of the post (unless revise === false).
 * v0.41.0: { audience: "client" } = a message the client reads under the post on the review /
 * approval link (and by email while the post is with them). Anything else is an internal note:
 * never shown and never emailed to the client. A message to the client never rewrites the post.
 *
 * PATCH { commentId, audience } — show an existing team comment to the client, or hide it again. No email.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { publishingCaller } from "@/lib/publishing-auth";
import { addEvent, esc, getTarget, quote, reviewToken, reviewUrl, sendMail } from "@/lib/publishing";
import { audienceOf, canSwitchAudience, kindFor } from "@/lib/review-thread";
import { focusedReviewUrl } from "@/lib/review-focus";
import { reviseFromComment, type ReviseResult } from "@/lib/publishing-revise";
import { clientSubject } from "@/lib/publishing-mail";
import { claimAnnouncement, dbOnceStore, releaseAnnouncement } from "@/lib/monthly-once-db";
import { nyMonthKey, sendOncePerDayKind } from "@/lib/client-mail-day";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const { id } = await ctx.params;
  const item = await prisma.contentItem.findFirst({ where: { id, organizationId: c.orgId } });
  if (!item) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  const b = (await req.json().catch(() => null)) as { body?: string; notifyClient?: boolean; revise?: boolean; audience?: string } | null;
  const body = (b?.body || "").trim();
  if (!body) return NextResponse.json({ success: false, error: "Write a comment first." }, { status: 400 });
  const audience = audienceOf(b?.audience);
  if (audience === "client" && !item.clientId) return NextResponse.json({ success: false, error: "Pick the client first — this post has nobody to write to." }, { status: 400 });
  await addEvent(c.orgId, item.id, item.version, kindFor(audience), "team", c.name, body);
  const revised: ReviseResult | null = b?.revise === false || audience === "client" ? null : await reviseFromComment(c.orgId, item.id, body, { role: "team", name: c.name });
  // A message to the client, or a new version, is emailed while the item is with them. An internal note is not.
  if (item.clientId && (audience === "client" || revised?.revised) && b?.notifyClient !== false && ["IN_REVIEW", "CHANGES_REQUESTED"].includes(item.status)) {
    const t = await getTarget(c.orgId, item.clientId);
    if (t.reviewerEmail) {
      const href = focusedReviewUrl(reviewUrl(await reviewToken(c.orgId, item.clientId)), { post: item.id });
      const company = await prisma.client.findFirst({ where: { id: item.clientId }, select: { name: true } });
      if (revised?.revised) {
        // v0.23.1: this version is now in the client's inbox — a later "Send for review"
        // of the same version does not email them again as PUB-101 (Altavia 2026-11-18).
        if (await claimAnnouncement(c.orgId, item.id, revised.version, "PUB-105")) {
          // v0.36.2 (HELD): at most one "New version" mail per recipient + company + month + day.
          const once = await sendOncePerDayKind(dbOnceStore(c.orgId), { kind: "version", clientId: item.clientId, recipient: t.reviewerEmail, monthKey: nyMonthKey(item.scheduledAt) }, (dayKey) => sendMail(
            t.reviewerEmail,
            clientSubject(company?.name, t.reviewerName, item.scheduledAt, ["New version"]),
            `<p>Here is the new version, ready for your review:</p>${quote(revised.text)}`,
            { href, label: "Review the new version" },
            "NEW_VERSION",
            undefined,
            { idempotencyKey: dayKey },
          ));
          if (once === "failed") await releaseAnnouncement(c.orgId, item.id, revised.version);
        }
      } else {
        // v0.36.2 (HELD): "New reply" had no guard at all — now one per recipient + company + month + day.
        await sendOncePerDayKind(dbOnceStore(c.orgId), { kind: "reply", clientId: item.clientId, recipient: t.reviewerEmail, monthKey: nyMonthKey(item.scheduledAt) }, (dayKey) => sendMail(
          t.reviewerEmail,
          clientSubject(company?.name, t.reviewerName, item.scheduledAt, ["New reply"]),
          `<p><b>${esc(c.name || "Your copywriter")}</b> replied:</p>${quote(body)}<p>On:</p>${quote(item.text)}`,
          { href, label: "Open the review" },
          "TEAM_REPLY",
          undefined,
          { idempotencyKey: dayKey },
        ));
      }
    }
  }
  return NextResponse.json({ success: true, revised });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => null)) as { commentId?: unknown; audience?: unknown } | null;
  if (typeof b?.commentId !== "string" || (b.audience !== "client" && b.audience !== "internal")) {
    return NextResponse.json({ success: false, error: "Bad request" }, { status: 400 });
  }
  const comment = await prisma.contentComment.findFirst({
    where: { id: b.commentId, contentId: id, content: { organizationId: c.orgId } },
    select: { id: true, kind: true, authorRole: true, authorName: true },
  });
  if (!comment) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  if (!canSwitchAudience(comment)) return NextResponse.json({ success: false, error: "Only a comment written by the team can be shown to the client." }, { status: 400 });
  await prisma.contentComment.update({ where: { id: comment.id }, data: { kind: kindFor(b.audience) } });
  return NextResponse.json({ success: true });
}
