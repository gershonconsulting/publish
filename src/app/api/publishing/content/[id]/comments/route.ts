export const runtime = "edge";
/**
 * POST /api/publishing/content/:id/comments { body, revise? } — the team's side of the review thread. (v4.37.0)
 * v4.55.0: the comment also writes a new version of the post (unless revise === false).
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { publishingCaller } from "@/lib/publishing-auth";
import { addEvent, esc, getTarget, quote, reviewToken, reviewUrl, sendMail } from "@/lib/publishing";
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
  const b = (await req.json().catch(() => null)) as { body?: string; notifyClient?: boolean; revise?: boolean } | null;
  const body = (b?.body || "").trim();
  if (!body) return NextResponse.json({ success: false, error: "Write a comment first." }, { status: 400 });
  await addEvent(c.orgId, item.id, item.version, "comment", "team", c.name, body);
  const revised: ReviseResult | null = b?.revise === false ? null : await reviseFromComment(c.orgId, item.id, body, { role: "team", name: c.name });
  // Reply reaches the client by email while the item is with them.
  if (item.clientId && b?.notifyClient !== false && ["IN_REVIEW", "CHANGES_REQUESTED"].includes(item.status)) {
    const t = await getTarget(c.orgId, item.clientId);
    if (t.reviewerEmail) {
      const href = reviewUrl(await reviewToken(c.orgId, item.clientId));
      const company = await prisma.client.findFirst({ where: { id: item.clientId }, select: { name: true } });
      if (revised?.revised) {
        // v0.23.1: this version is now in the client's inbox — a later "Send for review"
        // of the same version does not email them again as PUB-101 (Altavia 2026-11-18).
        if (await claimAnnouncement(c.orgId, item.id, revised.version, "PUB-105")) {
          // v0.36.2 (HELD): at most one "New version" mail per recipient + company + month + day.
          const once = await sendOncePerDayKind(dbOnceStore(c.orgId), { kind: "version", clientId: item.clientId, recipient: t.reviewerEmail, monthKey: nyMonthKey(item.scheduledAt) }, (dayKey) => sendMail(
            t.reviewerEmail,
            clientSubject(company?.name, t.reviewerName, item.scheduledAt, ["New version"]),
            `<p><b>${esc(c.name || "Your copywriter")}</b> wrote:</p>${quote(body)}<p>Here is the new version, ready for your review:</p>${quote(revised.text)}`,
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
