export const runtime = "edge";
/**
 * /api/publishing/content — the content board. (v4.37.0)
 *
 * GET  ?clientId=&status=A,B&from=ISO&to=ISO
 *      → { items (with deliveries + comment counts), clients, settings, live, limits }
 *      Sweeps first, so every status is current.
 * POST { clientId, title?, text, textX?, platforms, submit?, approve? }
 *      → creates an item. submit=true sends it to the client for review at once;
 *        approve=true approves it internally (no client review).
 */
import { NextRequest, NextResponse } from "next/server";
import { endedRefusal } from "@/lib/client-ended";
import { isOnline, listBrowsers, targetStatus } from "@/lib/publish-browsers";
import { directStatus } from "@/lib/linked-publish";
import prisma from "@/lib/db-raw";
import { CLIENT_MESSAGE } from "@/lib/review-thread";
import { publishingCaller } from "@/lib/publishing-auth";
import {
  ITEM_STATUSES, LINKEDIN_MAX, MAX_IMAGES, MEDIA_SELECT, addEvent, getPublisherState, getSettings, liveStatus, parsePlatforms, sweep, textProblems, xMax,
  PUBLISHING_CLIENT_WHERE, notifyReadyForPublishing } from "@/lib/publishing";
import { submitForReview } from "@/lib/publishing-review";

export async function GET(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  try {
    await sweep(c.orgId).catch(() => null);
    const sp = new URL(req.url).searchParams;
    const where: Record<string, unknown> = { organizationId: c.orgId };
    const clientId = sp.get("clientId");
    if (clientId) where.clientId = clientId;
    const statuses = (sp.get("status") || "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => (ITEM_STATUSES as readonly string[]).includes(s));
    if (statuses.length) where.status = { in: statuses };
    const from = sp.get("from");
    const to = sp.get("to");
    if (from || to) {
      const range: Record<string, Date> = {};
      if (from && !Number.isNaN(Date.parse(from))) range.gte = new Date(from);
      if (to && !Number.isNaN(Date.parse(to))) range.lt = new Date(to);
      where.scheduledAt = range;
    } else {
      // v4.59.0 audit: take:500 by updatedAt desc used to push older unpublished
      // items (drafts, scheduled…) off the board. Without a date range, keep every
      // non-published item and only the last 60 days of published ones.
      where.OR = [{ status: { not: "PUBLISHED" } }, { updatedAt: { gte: new Date(Date.now() - 60 * 86400000) } }];
    }

    const [items, clients, settings, publisher] = await Promise.all([
      prisma.contentItem.findMany({
        where,
        include: {
          deliveries: { orderBy: { platform: "asc" } },
          media: { select: MEDIA_SELECT, orderBy: { position: "asc" } },
          _count: { select: { comments: { where: { kind: { in: ["comment", CLIENT_MESSAGE] } } } } },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: 500,
      }),
      prisma.client.findMany({
        where: { organizationId: c.orgId, archivedAt: null, status: { not: "ARCHIVED" }, ...PUBLISHING_CLIENT_WHERE },
        select: { id: true, name: true, clientType: true },
        orderBy: { name: "asc" },
      }),
      getSettings(c.orgId),
      getPublisherState(c.orgId),
    ]);

    // Which posts waiting for review already have client feedback on their
    // current version — the board shows those ORANGE (pending approval) and
    // the untouched ones RED (submitted). (v4.41.0)
    const waitingIds = items.filter((i) => i.status === "IN_REVIEW").map((i) => i.id);
    const feedback = waitingIds.length
      ? await prisma.contentComment.findMany({
          where: { contentId: { in: waitingIds }, authorRole: "client", kind: { in: ["comment", "changes_requested"] } },
          select: { contentId: true, version: true },
        })
      : [];
    const verOf = new Map(items.map((i) => [i.id, i.version]));
    const withFeedback = new Set(feedback.filter((f) => f.version === verOf.get(f.contentId)).map((f) => f.contentId));

    return NextResponse.json({
      success: true,
      data: {
        items: items.map((i) => ({ ...i, clientFeedback: withFeedback.has(i.id) })),
        clients,
        settings,
        publisher,
        live: liveStatus(publisher),
        chromes: await chromeSummary(c.orgId).catch(() => null),
        limits: { x: xMax(settings), linkedin: LINKEDIN_MAX, images: MAX_IMAGES, requireImage: settings.requireImage },
        canWrite: c.canWrite,
      },
    });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}

/** A second identical create within this window returns the first post (v0.18.3). */
const DEDUPE_MS = 10 * 60 * 1000;

export async function POST(req: NextRequest) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  try {
    const b = (await req.json().catch(() => null)) as
      | { clientId?: string; title?: string; text?: string; textX?: string; platforms?: unknown; submit?: boolean; approve?: boolean; mentions?: unknown }
      | null;
    const text = (b?.text || "").replace(/\r\n/g, "\n").trim();
    if (!text) return NextResponse.json({ success: false, error: "Write something first." }, { status: 400 });
    const platforms = parsePlatforms(b?.platforms ?? "LINKEDIN,TWITTER");
    if (!b?.clientId) return NextResponse.json({ success: false, error: "Pick a campaign or internal company first." }, { status: 400 });
    const cl = await prisma.client.findFirst({ where: { id: b.clientId, organizationId: c.orgId, ...PUBLISHING_CLIENT_WHERE }, select: { id: true } });
    if (!cl) return NextResponse.json({ success: false, error: "Publishing is only for campaign and internal companies." }, { status: 400 });
    const ended = await endedRefusal(c.orgId, cl.id); // v0.40.0
    if (ended) return NextResponse.json({ success: false, error: ended, ended: true }, { status: 409 });
    const clientId: string = cl.id;
    const draft = { text, textX: (b?.textX || "").trim() || null, platforms: platforms.join(",") };
    const problems = textProblems(draft, await getSettings(c.orgId), 0);
    if (problems.length && (b?.submit || b?.approve)) {
      return NextResponse.json({ success: false, error: problems.join(" ") }, { status: 400 });
    }

    // v0.18.3: idempotent. When Cloudflare answers a page with HTML the page
    // retries; if the first try did go through, give back that post instead of
    // making a second one (same company, same person, same text, < 10 min).
    const dup = await prisma.contentItem.findFirst({
      where: {
        organizationId: c.orgId,
        clientId,
        createdBy: c.name,
        text,
        createdAt: { gte: new Date(Date.now() - DEDUPE_MS) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (dup) return NextResponse.json({ success: true, data: dup, deduped: true });

    const item = await prisma.contentItem.create({
      data: {
        organizationId: c.orgId,
        clientId,
        title: (b?.title || "").trim() || null,
        ...draft,
        status: b?.approve ? "APPROVED" : "DRAFT",
        approvedAt: b?.approve ? new Date() : null,
        approvedBy: b?.approve ? c.name : null,
        approvedRole: b?.approve ? "team" : null,
        createdBy: c.name,
      },
    });
    await addEvent(c.orgId, item.id, 1, "created", "team", c.name);
    // v0.33.0: "@" pages picked in the editor.
    if (b?.mentions) {
      const { savePostMentions } = await import("@/lib/mentions");
      await savePostMentions(c.orgId, item.id, [draft.text, draft.textX || ""], b.mentions);
    }
    if (b?.approve) {
      await addEvent(c.orgId, item.id, 1, "approved", "team", c.name, "Approved internally");
      await notifyReadyForPublishing(c.orgId, [item.id], c.name, "approved internally");
    }
    if (b?.submit && !b?.approve) {
      const err = await submitForReview(c.orgId, item.id, c.name);
      if (err) return NextResponse.json({ success: true, data: item, warning: err });
    }
    return NextResponse.json({ success: true, data: item });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}

/** v4.63.0: how many publishing Chromes are online, and how many accounts no Chrome can post to. */
async function chromeSummary(orgId: string): Promise<{ online: number; total: number; problems: number }> {
  const { destinationsOf, getTarget, clientRoutedIds } = await import("@/lib/publishing");
  const browsers = await listBrowsers(orgId);
  if (!browsers.length) return { online: 0, total: 0, problems: 0 };
  const routed = await clientRoutedIds(orgId);
  const clients = await prisma.client.findMany({
    where: { organizationId: orgId, archivedAt: null, status: { not: "ARCHIVED" }, ...PUBLISHING_CLIENT_WHERE },
    select: { id: true },
  });
  let problems = 0;
  for (const cl of clients) {
    if (routed.includes(cl.id)) continue;
    for (const d of destinationsOf(await getTarget(orgId, cl.id))) {
      if (await directStatus(orgId, cl.id, d).catch(() => null)) continue; // v0.14.1: posts through the API
      if (targetStatus(browsers, d.network, d.target).level !== "ok") problems++;
    }
  }
  return { online: browsers.filter((b) => isOnline(b)).length, total: browsers.length, problems };
}
