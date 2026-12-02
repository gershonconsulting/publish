export const runtime = "edge";
/**
 * v0.35.0 — a client's picture library, team side (Publish → Picture library).
 *
 * GET  ?client=<clientId|ws>            → { scope, company, pictures } ; without client: counts per company
 * POST { client, dataB64, mime, thumbB64?, name?, description?, tags?, width?, height? }
 *      → adds one picture (the page resizes it to ≤ 2048 px JPEG and sends a ≤ 480 px
 *        thumbnail). No description and no tags → Workers AI describes it.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { publishingCaller } from "@/lib/publishing-auth";
import { addLibraryPicture, getLibrary, libraryCounts } from "@/lib/picture-library";
import { pictureView } from "@/lib/picture-library-http";
import { reviewToken, reviewUrl } from "@/lib/publishing";

async function scopeOk(orgId: string, scope: string): Promise<{ company: string } | null> {
  if (scope === "ws") {
    const o = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
    return { company: o?.name || "Workspace" };
  }
  const cl = await prisma.client.findFirst({ where: { id: scope, organizationId: orgId }, select: { name: true } });
  return cl ? { company: cl.name } : null;
}

export async function GET(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  try {
    const scope = new URL(req.url).searchParams.get("client") || "";
    if (!scope) return NextResponse.json({ success: true, data: { counts: await libraryCounts(c.orgId) } });
    const ok = await scopeOk(c.orgId, scope);
    if (!ok) return NextResponse.json({ success: false, error: "Company not found" }, { status: 404 });
    const list = await getLibrary(c.orgId, scope);
    // The page the client's reviewers use to add their own pictures (same LinkedIn door as the review link).
    const clientLink = scope === "ws" ? null : `${reviewUrl(await reviewToken(c.orgId, scope))}/library`;
    return NextResponse.json({ success: true, data: { scope, company: ok.company, clientLink, pictures: list.map((p) => pictureView(p, `/api/publishing/library/${scope}`)) } });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  try {
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const scope = typeof b?.client === "string" ? b.client : "";
    if (!scope || !(await scopeOk(c.orgId, scope))) return NextResponse.json({ success: false, error: "Pick a company first." }, { status: 400 });
    const r = await addLibraryPicture(c.orgId, scope, {
      dataB64: String(b?.dataB64 || ""), mime: String(b?.mime || ""), thumbB64: typeof b?.thumbB64 === "string" ? b.thumbB64 : null,
      name: typeof b?.name === "string" ? b.name : "", description: typeof b?.description === "string" ? b.description : "",
      tags: typeof b?.tags === "string" || Array.isArray(b?.tags) ? (b!.tags as string | string[]) : "",
      width: Number(b?.width), height: Number(b?.height), by: c.name || "Gershon team", byClient: false,
    });
    if (r.error || !r.picture) return NextResponse.json({ success: false, error: r.error || "Could not add the picture." }, { status: 400 });
    return NextResponse.json({ success: true, data: pictureView(r.picture, `/api/publishing/library/${scope}`) });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
