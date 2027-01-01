export const runtime = "edge";
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { dashAuthorized, weekFrom } from "@/lib/dash-auth";
import { stockWeekly } from "@/lib/dash/weekly";
import { BUSINESS_TZ, publishCompanies, runways, zonedMidnight } from "@/lib/publish-dashboard";

/**
 * Content stock per client for the weekly board (dash.gershon.ai). Read-only; only the board's
 * signature opens it (lib/dash-auth.ts). Same companies and same runway as Publish's own dashboard.
 * A company that has never had a post here is left out: no content service is not "no stock".
 */
export async function GET(req: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  if (!(await dashAuthorized(req.headers.get("authorization"), "publish"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  const w = weekFrom(req.url);
  if (!w) return NextResponse.json({ error: "start and end must be a Monday-to-Sunday week" }, { status: 400, headers });
  try {
    const org = await prisma.organization.findFirst({ where: { isPrimary: true }, select: { id: true } });
    if (!org) return NextResponse.json({ error: "no workspace" }, { status: 503, headers });
    const all = await publishCompanies(org.id);
    const used = await prisma.contentItem.groupBy({ by: ["clientId"], where: { organizationId: org.id, clientId: { in: all.map((c) => c.id) } }, _count: { _all: true } });
    const ids = new Set(used.map((u) => u.clientId));
    const companies = all.filter((c) => ids.has(c.id));
    const gte = zonedMidnight(w.start, BUSINESS_TZ), lt = zonedMidnight(w.after, BUSINESS_TZ);
    const count = async (where: object) => {
      const rows = await prisma.scheduledPost.groupBy({ by: ["clientId"], where: { organizationId: org.id, clientId: { in: companies.map((c) => c.id) }, ...where }, _count: { _all: true } });
      return new Map(rows.map((r) => [r.clientId, r._count._all]));
    };
    const [stock, published, failed] = await Promise.all([
      runways(org.id, companies),
      count({ status: "POSTED", OR: [{ postedAt: { gte, lt } }, { postedAt: null, scheduledAt: { gte, lt } }] }),
      count({ status: { in: ["FAILED", "MISSED"] }, scheduledAt: { gte, lt } }),
    ]);
    return NextResponse.json(stockWeekly(stock.map((r) => ({ name: r.name, days: r.daysCovered, level: r.level, needed: r.neededIn7, published: published.get(r.clientId) || 0, failed: failed.get(r.clientId) || 0 }))), { headers });
  } catch (e) {
    console.error("dash weekly failed", (e as Error)?.message);
    return NextResponse.json({ error: "failed" }, { status: 500, headers });
  }
}
