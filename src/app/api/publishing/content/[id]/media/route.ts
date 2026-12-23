export const runtime = "edge";
/**
 * POST /api/publishing/content/:id/media — set a post's picture. (v4.38.1)
 *
 * Body: { dataB64, mime, name?, width?, height?, replace? }. The page resizes
 * the picture to ≤ 2048 px JPEG before sending it, so it is a few hundred KB
 * (5 MB max). ONE picture per post: replace=true swaps the current one.
 *
 * Changing the picture of something already with the client, approved or
 * scheduled makes it a new version that needs approving again.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { publishingCaller } from "@/lib/publishing-auth";
import { resubmitIfShared } from "@/lib/approval-sync";
import { IMAGE_MIMES, MAX_IMAGES, MAX_IMAGE_BYTES, MEDIA_SELECT, markChanged, mediaUrl } from "@/lib/publishing";

function key(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  try {
    const { id } = await ctx.params;
    const item = await prisma.contentItem.findFirst({ where: { id, organizationId: c.orgId }, include: { deliveries: true } });
    if (!item) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    if (item.deliveries.some((d) => d.status === "POSTED" || d.status === "POSTING")) {
      return NextResponse.json({ success: false, error: "Already published — pictures can't change now." }, { status: 409 });
    }
    const b = (await req.json().catch(() => null)) as
      | { dataB64?: string; mime?: string; name?: string; width?: number; height?: number; replace?: boolean; added?: boolean }
      | null;
    const mime = (b?.mime || "").toLowerCase();
    const data = (b?.dataB64 || "").replace(/^data:[^,]+,/, "");
    if (!IMAGE_MIMES.includes(mime)) return NextResponse.json({ success: false, error: "Use a JPEG, PNG or GIF picture." }, { status: 400 });
    if (!data || !/^[A-Za-z0-9+/=]+$/.test(data)) return NextResponse.json({ success: false, error: "The picture is empty." }, { status: 400 });
    const size = Math.floor((data.length * 3) / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
    if (size > MAX_IMAGE_BYTES) return NextResponse.json({ success: false, error: "The picture is over 5 MB." }, { status: 400 });

    let count = await prisma.contentMedia.count({ where: { contentId: item.id } });
    if (count >= MAX_IMAGES && b?.replace) {
      await prisma.contentMedia.deleteMany({ where: { contentId: item.id } });
      count = 0;
    }
    if (count >= MAX_IMAGES) return NextResponse.json({ success: false, error: "Only one picture per post — replace it instead." }, { status: 400 });

    const m = await prisma.contentMedia.create({
      data: {
        organizationId: c.orgId,
        contentId: item.id,
        key: key(),
        position: count,
        mime,
        name: (b?.name || "").slice(0, 120) || null,
        width: Number.isFinite(b?.width) ? Math.round(b!.width!) : null,
        height: Number.isFinite(b?.height) ? Math.round(b!.height!) : null,
        sizeBytes: size,
        dataB64: data,
      },
      select: MEDIA_SELECT,
    });
    if (["IN_REVIEW", "APPROVED", "SCHEDULED", "FAILED"].includes(item.status)) {
      await markChanged(c.orgId, item.id, c.name, b?.replace && !b?.added ? "Picture replaced" : "Picture added");
    } else if (item.status === "DRAFT") {
      await resubmitIfShared(c.orgId, item.id, c.name); // the picture was what the post was missing
    }
    return NextResponse.json({ success: true, data: { ...m, url: mediaUrl(m) } });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
