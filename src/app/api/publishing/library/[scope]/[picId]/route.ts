export const runtime = "edge";
/**
 * v0.35.0 — one picture of a client's library, team side.
 *
 * GET    [?size=thumb]                      → the picture (or its thumbnail)
 * PATCH  { name?, description?, tags? }      → edit what it shows (used to match it to posts)
 * DELETE                                    → remove it from the library (posts keep their copy)
 */
import { NextRequest, NextResponse } from "next/server";
import { publishingCaller } from "@/lib/publishing-auth";
import { deleteLibraryPicture, editLibraryPicture, getLibrary, getPictureBytes } from "@/lib/picture-library";
import { imageResponse, pictureView } from "@/lib/picture-library-http";

type Ctx = { params: Promise<{ scope: string; picId: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  const { scope, picId } = await ctx.params;
  const b = await getPictureBytes(c.orgId, scope, picId);
  if (!b) return new NextResponse("Not found", { status: 404 });
  return imageResponse(b, new URL(req.url).searchParams.get("size") === "thumb");
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const { scope, picId } = await ctx.params;
  const b = (await req.json().catch(() => null)) as { name?: string; description?: string; tags?: string | string[] } | null;
  const r = await editLibraryPicture(c.orgId, scope, picId, { name: b?.name, description: b?.description, tags: b?.tags });
  if (r.error || !r.picture) return NextResponse.json({ success: false, error: r.error || "Not found" }, { status: 404 });
  return NextResponse.json({ success: true, data: pictureView(r.picture, `/api/publishing/library/${scope}`) });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const { scope, picId } = await ctx.params;
  if (!(await getLibrary(c.orgId, scope)).some((p) => p.id === picId)) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  await deleteLibraryPicture(c.orgId, scope, picId);
  return NextResponse.json({ success: true });
}
