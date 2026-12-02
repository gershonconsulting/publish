export const runtime = "edge";
/**
 * v0.35.0 — the client's own picture library, on their review link
 * (/review/<token>/library). Same door as the review page: LinkedIn sign-in and the
 * company's reviewer check (lib/review-access); a Gershon team member sees a preview.
 * Every addition, edit and removal goes in the company's review log.
 *
 * GET                                          → { client, pictures, viewer, canEdit }
 * POST   { dataB64, mime, thumbB64?, name?, description?, tags?, width?, height? } → adds one
 * PATCH  { id, name?, description?, tags? }   → edits one
 * DELETE { id }                                → removes one (posts that use it keep their copy)
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { postsLinkOf } from "@/lib/review-links";
import { viewerOf, logAction, type Viewer } from "@/lib/review-access";
import { gateResponse, viewerBlock, PREVIEW_ONLY } from "@/lib/review-gate";
import { addLibraryPicture, deleteLibraryPicture, editLibraryPicture, getLibrary } from "@/lib/picture-library";
import { pictureView } from "@/lib/picture-library-http";

const ONE_COMPANY = "This link covers several companies — open your company's own review link to manage its pictures.";

type Opened =
  | { error: NextResponse }
  | { link: NonNullable<Awaited<ReturnType<typeof postsLinkOf>>>; v: Viewer; scope: string; brand: { client: string; logoUrl: string | null; agency: string } };

async function open(req: NextRequest, token: string, log: boolean): Promise<Opened> {
  const link = await postsLinkOf(token);
  if (!link) return { error: NextResponse.json({ success: false, error: "This review link is not valid any more." }, { status: 404 }) };
  const scope = link.clientIds.length === 1 ? link.clientIds[0] : null;
  const [client, org] = await Promise.all([
    scope ? prisma.client.findFirst({ where: { id: scope, organizationId: link.orgId }, select: { name: true, logoUrl: true } }) : null,
    prisma.organization.findUnique({ where: { id: link.orgId }, select: { name: true } }),
  ]);
  const brand = { client: client?.name || link.company, logoUrl: client?.logoUrl || null, agency: org?.name || "" };
  const v = await viewerOf(req, link, { log });
  const gate = gateResponse(v, brand);
  if (gate) return { error: gate };
  if (!scope) return { error: NextResponse.json({ success: false, error: ONE_COMPANY }, { status: 409 }) };
  return { link, v, scope, brand };
}

const base = (token: string) => `/api/review/${token}/library`;

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const o = await open(req, token, true);
  if ("error" in o) return o.error;
  const list = await getLibrary(o.link.orgId, o.scope);
  return NextResponse.json({
    success: true,
    data: { ...o.brand, pictures: list.map((p) => pictureView(p, base(token))), viewer: viewerBlock(o.v), canEdit: o.v.decision.kind === "client" },
  });
}

async function clientOnly(req: NextRequest, token: string) {
  const o = await open(req, token, false);
  if ("error" in o) return o;
  if (o.v.decision.kind !== "client") return { error: NextResponse.json({ success: false, error: PREVIEW_ONLY.replace("Approve or edit the posts", "Manage the picture library") }, { status: 403 }) };
  return { ...o, who: o.v.decision.name };
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const o = await clientOnly(req, token);
  if ("error" in o) return o.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const r = await addLibraryPicture(o.link.orgId, o.scope, {
    dataB64: String(b?.dataB64 || ""), mime: String(b?.mime || ""), thumbB64: typeof b?.thumbB64 === "string" ? b.thumbB64 : null,
    name: typeof b?.name === "string" ? b.name : "", description: typeof b?.description === "string" ? b.description : "",
    tags: typeof b?.tags === "string" || Array.isArray(b?.tags) ? (b!.tags as string | string[]) : "",
    width: Number(b?.width), height: Number(b?.height), by: o.who, byClient: true,
  });
  if (r.error || !r.picture) return NextResponse.json({ success: false, error: r.error || "Could not add the picture." }, { status: 400 });
  await logAction(req, o.link.orgId, o.v.scope, o.v, "Picture library", "library_added", [r.picture.id], r.picture.name || r.picture.description || null);
  return NextResponse.json({ success: true, data: pictureView(r.picture, base(token)) });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const o = await clientOnly(req, token);
  if ("error" in o) return o.error;
  const b = (await req.json().catch(() => null)) as { id?: string; name?: string; description?: string; tags?: string | string[] } | null;
  const r = await editLibraryPicture(o.link.orgId, o.scope, String(b?.id || ""), { name: b?.name, description: b?.description, tags: b?.tags });
  if (r.error || !r.picture) return NextResponse.json({ success: false, error: r.error || "Not found" }, { status: 404 });
  await logAction(req, o.link.orgId, o.v.scope, o.v, "Picture library", "library_edited", [r.picture.id], r.picture.name || null);
  return NextResponse.json({ success: true, data: pictureView(r.picture, base(token)) });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const o = await clientOnly(req, token);
  if ("error" in o) return o.error;
  const b = (await req.json().catch(() => null)) as { id?: string } | null;
  const gone = await deleteLibraryPicture(o.link.orgId, o.scope, String(b?.id || ""));
  if (!gone) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  await logAction(req, o.link.orgId, o.v.scope, o.v, "Picture library", "library_removed", [gone.id], gone.name || gone.description || null);
  return NextResponse.json({ success: true });
}
