export const runtime = "edge";
/**
 * /api/extension/publish/due — hand the publishing browser its next delivery.
 * (v4.37.0, extension 0.15.0)
 *
 * GET (extension token) ?skip=TWITTER,LINKEDIN   (networks this browser is signed out of)
 *   → { enabled, post: { id, platform, target, text, scheduledAt, media: [{url,mime,name}], segments? } | null }
 *   segments (v0.24.0, LinkedIn only): [{text}|{mention}] — the company tag to type and pick.
 *
 * One delivery per call, CLAIMED atomically (SCHEDULED → POSTING), so nothing
 * is published twice even with two browsers. The extension loops until it
 * gets null, so LinkedIn and X go out back to back.
 *
 * v0.6.0: the workspace token must belong to the Gershon (primary) workspace —
 * Publish is internal (lib/publish-extension-caller.ts). Claim semantics are
 * unchanged. Called by Publish's own extension (publish-extension-v0.1.0).
 */
import { isWeekendInstant } from "@/lib/work-days";
import { NextRequest, NextResponse } from "next/server";
import { deliveryScope } from "@/lib/publish-caller";
import { refusedStatus, resolvePublishExtensionCaller } from "@/lib/publish-extension-caller";
import prisma from "@/lib/db-raw";
import { getPublisherState, getSettings, savePublisherState, sweep } from "@/lib/publishing";
import { hasTag, liSegments, type LiSegment } from "@/lib/company-tag";
import { listBrowsers, shouldHandTo, validBrowserId } from "@/lib/publish-browsers";

function parseMedia(j: string | null): { url: string; mime: string; name: string }[] {
  if (!j) return [];
  try {
    const a = JSON.parse(j);
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  try {
    // A client's own browser (gp_ key) only ever sees that company's posts;
    // the workspace browser never sees companies set to publish on their own. (v4.42.0)
    const caller = await resolvePublishExtensionCaller(req);
    if (!caller.ok) {
      return NextResponse.json({ success: false, code: caller.reason, error: caller.reason === "not_internal" ? "Publish is for the Gershon workspace only" : "Extension not bound to a workspace" }, { status: refusedStatus(caller.reason) });
    }
    const orgId = caller.orgId;
    const st = await getPublisherState(orgId, caller.clientId);
    st.lastSeenAt = new Date().toISOString();
    await savePublisherState(orgId, st, caller.clientId);
    await sweep(orgId).catch(() => null);
    const settings = await getSettings(orgId);
    if (!settings.enabled) return NextResponse.json({ success: true, data: { enabled: false, post: null } });

    const qs = new URL(req.url).searchParams;
    const skip = (qs.get("skip") || "").split(",").filter(Boolean);
    // v4.63.0: only the Chrome that can publish to this account gets the post.
    const browserId = validBrowserId(qs.get("browser"));
    const browsers = await listBrowsers(orgId);
    const now = Date.now();
    // v0.23.3: no publishing on Saturday/Sunday (New York) for any client.
    if (isWeekendInstant(new Date(now))) return NextResponse.json({ success: true, data: { enabled: true, post: null } });
    const candidates = await prisma.scheduledPost.findMany({
      where: {
        ...(await deliveryScope(orgId, caller.clientId)),
        status: "SCHEDULED",
        platform: skip.length ? { notIn: skip } : undefined,
        scheduledAt: { lte: new Date(now), gte: new Date(now - settings.graceMinutes * 60000) },
      },
      orderBy: [{ scheduledAt: "asc" }, { platform: "asc" }],
      take: 25,
    });
    // v4.60.0: posts of a company with a connected account go through the API, not this browser.
    const { apiRouted } = await import("@/lib/linked-publish");
    const linkedCache = new Map();
    for (const d of candidates) {
      if (await apiRouted(orgId, d, linkedCache)) continue;
      if (!shouldHandTo(browserId, browsers, d.platform, d.target)) continue;
      const claimed = await prisma.scheduledPost.updateMany({
        where: { id: d.id, status: "SCHEDULED" },
        data: { status: "POSTING", claimedAt: new Date(), attempts: { increment: 1 } },
      });
      if (claimed.count === 1) {
        // v0.24.0 (extension 0.3.0): the company tag as a piece the browser TYPES,
        // so LinkedIn turns it into a real tag. Older extensions ignore `segments`.
        let segments: LiSegment[] | undefined;
        if (d.platform === "LINKEDIN" && d.text) {
          try {
            // v0.33.0: the company tag + every page picked with "@" in the editor.
            const { mentionsForDelivery } = await import("@/lib/mentions");
            const names = (await mentionsForDelivery(orgId, d.contentId, d.clientId)).map((m) => m.name).filter((n) => hasTag(d.text, n));
            if (names.length) segments = liSegments(d.text, names);
          } catch { /* plain text, as before */ }
        }
        return NextResponse.json({
          success: true,
          data: {
            enabled: true,
            post: { id: d.id, platform: d.platform, target: d.target, text: d.text, scheduledAt: d.scheduledAt, media: parseMedia(d.mediaJson), segments },
          },
        });
      }
    }
    return NextResponse.json({ success: true, data: { enabled: true, post: null } });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
