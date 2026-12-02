export const runtime = "edge";
/**
 * v0.37.0 — the client uploads their own new picture for a post, on the review link
 * (Olivier 2026-12-02: "Other option they can upload their own new picture if they want").
 *
 * POST { dataB64, mime, thumbB64?, width?, height?, name? }
 *   → the picture is added to the client's own picture library (so it can be used again),
 *     becomes the post's picture, and the 3 pictures to choose from are removed.
 *
 * Same door as the review page: LinkedIn sign-in + the company's reviewer check; a Gershon
 * team member only previews. Logged on the post ("<name> uploaded their own picture …")
 * and in Review access & log ("picture_uploaded").
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { addEvent } from "@/lib/publishing";
import { postsLinkOf } from "@/lib/review-links";
import { viewerOf, logAction } from "@/lib/review-access";
import { gateResponse, PREVIEW_ONLY } from "@/lib/review-gate";
import { addLibraryPicture, attachLibraryPicture } from "@/lib/picture-library";
import { clearPictureChoices } from "@/lib/picture-choices";

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string; itemId: string }> }) {
  const { token, itemId } = await ctx.params;
  const link = await postsLinkOf(token);
  if (!link) return NextResponse.json({ success: false, error: "This review link is not valid any more." }, { status: 404 });
  const r = link.r;
  const v = await viewerOf(req, link, { log: false });
  const gate = gateResponse(v, { client: link.company, logoUrl: null, agency: "" });
  if (gate) return gate;
  if (v.decision.kind !== "client") return NextResponse.json({ success: false, error: PREVIEW_ONLY }, { status: 403 });
  if (r.approval && !r.approval.ids.includes(itemId)) return NextResponse.json({ success: false, error: "Post not found in this link." }, { status: 404 });

  const item = await prisma.contentItem.findFirst({
    where: { id: itemId, organizationId: r.orgId, ...(r.clientId ? { clientId: r.clientId } : {}) },
    select: { id: true, clientId: true, version: true, status: true, title: true },
  });
  if (!item || !item.clientId || !link.clientIds.includes(item.clientId)) return NextResponse.json({ success: false, error: "Post not found." }, { status: 404 });
  if (!["IN_REVIEW", "CHANGES_REQUESTED"].includes(item.status)) return NextResponse.json({ success: false, error: "This post isn't waiting for your review." }, { status: 400 });

  const who = v.decision.name;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const added = await addLibraryPicture(r.orgId, item.clientId, {
    dataB64: String(b?.dataB64 || ""), mime: String(b?.mime || ""), thumbB64: typeof b?.thumbB64 === "string" ? b.thumbB64 : null,
    name: typeof b?.name === "string" ? b.name : "", width: Number(b?.width), height: Number(b?.height), by: who, byClient: true,
  });
  if (added.error || !added.picture) return NextResponse.json({ success: false, error: added.error || "Could not add the picture." }, { status: 400 });

  const err = await attachLibraryPicture(r.orgId, item.id, item.clientId, added.picture.id, who, { note: false, changed: false });
  if (err) return NextResponse.json({ success: false, error: err }, { status: 400 });
  await clearPictureChoices(r.orgId, item.id);
  const email = v.who?.email ?? null;
  await addEvent(r.orgId, item.id, item.version, "comment", "client", who,
    `Uploaded their own picture for this post (kept in their picture library). Signed in with LinkedIn${email ? ` (${email})` : ""}.`);
  await logAction(req, r.orgId, v.scope, v, link.label, "picture_uploaded", [item.id], added.picture.name || added.picture.description || null);
  return NextResponse.json({ success: true });
}
