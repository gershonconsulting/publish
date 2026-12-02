/**
 * v0.35.0 — shared bits of the picture-library API routes (team and client sides).
 */
import { NextResponse } from "next/server";
import type { LibraryPicture } from "@/lib/picture-library-model";
import type { PictureBytes } from "@/lib/picture-library";

/** What the pages get for each picture (no bytes): the image URLs are added by the caller's base. */
export function pictureView(p: LibraryPicture, base: string) {
  return {
    id: p.id, name: p.name, description: p.description, tags: p.tags, autoDescribed: !!p.autoDescribed,
    width: p.width, height: p.height, sizeBytes: p.sizeBytes, by: p.by, byClient: p.byClient, at: p.at,
    uses: p.uses || 0, lastUsedAt: p.lastUsedAt,
    url: `${base}/${p.id}`, thumb: `${base}/${p.id}?size=thumb`,
  };
}

/** The picture (or its thumbnail) as an image answer. */
export function imageResponse(b: PictureBytes, thumb: boolean): NextResponse {
  const useThumb = thumb && !!b.thumbB64;
  const bin = atob(useThumb ? b.thumbB64! : b.dataB64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new NextResponse(bytes, {
    headers: { "Content-Type": useThumb ? "image/jpeg" : b.mime, "Cache-Control": "private, max-age=86400" },
  });
}
