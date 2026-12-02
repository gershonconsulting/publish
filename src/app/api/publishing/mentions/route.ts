export const runtime = "edge";
/**
 * /api/publishing/mentions?q=<letters> (v0.33.0) — LinkedIn pages to tag with "@"
 * in the post editor. Team only.
 *   → { suggestions: [{ name, urn, vanity, logo, source }], linkedinSearch: "ok" | "no-connection" | "error" | "skipped", linkedinError }
 * /api/publishing/mentions?clientId=… → { company: { name, urn|null } | null } — the company's own @tag,
 *   so the editor knows whether that tag will be a real one.
 */
import { NextRequest, NextResponse } from "next/server";
import { publishingCaller } from "@/lib/publishing-auth";
import { suggestMentions } from "@/lib/mentions";
import { resolveTag } from "@/lib/publishing";
import prisma from "@/lib/db-raw";

export async function GET(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  try {
    const clientId = req.nextUrl.searchParams.get("clientId");
    if (clientId) {
      const cl = await prisma.client.findFirst({ where: { id: clientId, organizationId: c.orgId }, select: { id: true } });
      if (!cl) return NextResponse.json({ success: true, data: { company: null } });
      const t = await resolveTag(c.orgId, cl.id);
      return NextResponse.json({ success: true, data: { company: !t.off && t.name ? { name: t.name, urn: t.linkedinUrn } : null } });
    }
    const q = (req.nextUrl.searchParams.get("q") || "").slice(0, 120);
    return NextResponse.json({ success: true, data: await suggestMentions(c.orgId, q) });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
