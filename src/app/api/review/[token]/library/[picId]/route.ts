export const runtime = "edge";
/** v0.35.0 — one picture of the client's library on their review link [?size=thumb]. Same door as the page. */
import { NextRequest, NextResponse } from "next/server";
import { postsLinkOf } from "@/lib/review-links";
import { viewerOf } from "@/lib/review-access";
import { getPictureBytes } from "@/lib/picture-library";
import { imageResponse } from "@/lib/picture-library-http";

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string; picId: string }> }) {
  const { token, picId } = await ctx.params;
  const link = await postsLinkOf(token);
  if (!link || link.clientIds.length !== 1) return new NextResponse("Not found", { status: 404 });
  const v = await viewerOf(req, link, { log: false });
  if (v.decision.kind !== "client" && v.decision.kind !== "team") return new NextResponse("Not found", { status: 404 });
  const b = await getPictureBytes(link.orgId, link.clientIds[0], picId);
  if (!b) return new NextResponse("Not found", { status: 404 });
  return imageResponse(b, new URL(req.url).searchParams.get("size") === "thumb");
}
