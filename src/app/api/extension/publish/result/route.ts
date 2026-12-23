export const runtime = "edge";
/**
 * /api/extension/publish/result — what happened when the browser published.
 * (v4.37.0, extension 0.15.0)
 *
 * POST (extension token) { id, outcome, postUrl?, error? }
 *   "posted"              clicked Post AND found it on the page/profile → POSTED, verified
 *   "clicked_unconfirmed" clicked Post, not visible yet → POSTED, confirmed later
 *                         by the collection. Never retried.
 *   "failed_before_click" nothing reached the network → retried (3 tries), then FAILED
 *
 * v0.6.0: the workspace token must belong to the Gershon (primary) workspace —
 * Publish is internal (lib/publish-extension-caller.ts). Claim semantics are
 * unchanged. Called by Publish's own extension (publish-extension-v0.1.0).
 */
import { NextRequest, NextResponse } from "next/server";
import { deliveryScope } from "@/lib/publish-caller";
import { refusedStatus, resolvePublishExtensionCaller } from "@/lib/publish-extension-caller";
import prisma from "@/lib/db-raw";
import {
  MAX_ATTEMPTS, NET_LABEL, addEvent, getPublisherState, rollUp, savePublisherState, type Net,
} from "@/lib/publishing";
import { learnFromResult, validBrowserId } from "@/lib/publish-browsers";

function postIdFrom(url: string | null | undefined): string | null {
  const m = (url || "").match(/\/status(?:es)?\/(\d+)|urn:li:(?:activity|share|ugcPost):(\d+)|activity-(\d+)/);
  return m ? m[1] || m[2] || m[3] : null;
}

export async function POST(req: NextRequest) {
  try {
    const caller = await resolvePublishExtensionCaller(req);
    if (!caller.ok) {
      return NextResponse.json({ success: false, code: caller.reason, error: caller.reason === "not_internal" ? "Publish is for the Gershon workspace only" : "Extension not bound to a workspace" }, { status: refusedStatus(caller.reason) });
    }
    const b = (await req.json().catch(() => null)) as { id?: string; outcome?: string; postUrl?: string | null; error?: string | null; browser?: string; tags?: { name: string; real: boolean }[] } | null;
    if (!b?.id) return NextResponse.json({ success: false, error: "id required" }, { status: 400 });
    const d = await prisma.scheduledPost.findFirst({ where: { id: b.id, ...(await deliveryScope(caller.orgId, caller.clientId)) } });
    if (!d) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });

    const now = new Date();
    const error = (b.error || "").slice(0, 500) || null;
    const st = await getPublisherState(caller.orgId, caller.clientId);
    let status: string;

    if (b.outcome === "posted" || b.outcome === "clicked_unconfirmed") {
      const ok = b.outcome === "posted" && !!b.postUrl;
      await prisma.scheduledPost.update({
        where: { id: d.id },
        data: {
          status: "POSTED", postedAt: now, postUrl: b.postUrl || null, externalPostId: postIdFrom(b.postUrl),
          verifiedAt: ok ? now : null, verifiedVia: ok ? "extension" : null,
          lastError: ok ? null : "Published; waiting for confirmation on the page.",
        },
      });
      st.lastPostAt = now.toISOString();
      st.lastError = null;
      status = "POSTED";
    } else {
      const giveUp = d.attempts >= MAX_ATTEMPTS;
      status = giveUp ? "FAILED" : "SCHEDULED";
      await prisma.scheduledPost.update({
        where: { id: d.id },
        data: { status, claimedAt: null, lastError: error || "Publishing failed before posting.", alertedAt: giveUp ? now : null },
      });
      st.lastError = error;
      // v0.7.5: no email here any more — the FAILED post (alertedAt set) goes into
      // the next sweep's immediate alert to social@ (PUB-219, lib/failure-alert.ts).
    }
    await savePublisherState(caller.orgId, st, caller.clientId);
    await learnFromResult(caller.orgId, validBrowserId(b.browser), d.platform, d.target, b.outcome || "", error).catch(() => null);
    if (d.contentId) {
      await rollUp(d.contentId);
      if (status === "FAILED") {
        const item = await prisma.contentItem.findUnique({ where: { id: d.contentId }, select: { version: true } });
        await addEvent(caller.orgId, d.contentId, item?.version ?? 1, "failed", "team", "Publish", `${NET_LABEL[d.platform as Net] ?? d.platform}: ${error || "failed"}`);
      }
    }
    // v0.24.0: say on the post whether the company tag became a real LinkedIn tag.
    if (d.contentId && status === "POSTED" && Array.isArray(b.tags) && b.tags.length) {
      const item = await prisma.contentItem.findUnique({ where: { id: d.contentId }, select: { version: true } });
      const line = b.tags.slice(0, 5).map((t) =>
        t.real ? `@${String(t.name).slice(0, 100)} tagged (linked to the page)`
          : `@${String(t.name).slice(0, 100)} stayed plain text — LinkedIn did not suggest the page`).join("; ");
      await addEvent(caller.orgId, d.contentId, item?.version ?? 1, "comment", "team", "Publish", `LinkedIn: ${line}.`).catch(() => null);
    }
    return NextResponse.json({ success: true, data: { status } });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
