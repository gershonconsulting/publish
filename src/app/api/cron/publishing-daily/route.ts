export const runtime = "edge";
/**
 * /api/cron/publishing-daily — every morning (v4.39.0):
 *   1. reminds each client's reviewer about posts waiting > 2 days;
 *   2. emails the team the content-inventory warnings (one week of approved
 *      content per client) and the overdue reviews — only when something
 *      needs attention, once a day, and (v0.7.5) only when that changed;
 *   3. (v0.14.0) PUB-213 to the team when a personal LinkedIn connection
 *      expires within 10 days / has expired — the team forwards the link.
 *   4. (v0.20.0) brings every company's connection history up to date.
 *   5. (v0.21.0) on Mondays (New York), PUB-215 — weekly connections report to
 *      report@gershonconsulting.com: companies lacking a direct LinkedIn/X connection.
 *   6. (v0.25.0) on Mondays (New York), PUB-217 — weekly feature status (🔴 started / 🟠 pending
 *      validation / 🟢 done) to social@gershonconsulting.com.
 * POST, Bearer CRON_SECRET. ?force=1 resends today's team email; ?connReport=1 sends PUB-215 now;
 * ?featureStatus=1 sends PUB-217 now.
 * Triggered by .github/workflows/publishing-daily.yml.
 */
import { NextRequest, NextResponse } from "next/server";
import { orgsForInventory, remindReviewers, teamDigest } from "@/lib/publishing-inventory";
import { remindLiExpiring } from "@/lib/li-connect-link";
import prisma from "@/lib/db-raw";
import { PUBLISHING_CLIENT_WHERE } from "@/lib/publishing";
import { getLinked } from "@/lib/linked-accounts";
import { syncConnLog } from "@/lib/conn-log";
import { weeklyConnReport } from "@/lib/conn-report";
import { weeklyFeatureStatus } from "@/lib/feature-status";

/** v0.20.0: write expiries (nobody saves anything when a token runs out) into each company's connection history. */
async function syncAllConnLogs(orgId: string): Promise<number> {
  const clients = await prisma.client.findMany({ where: { organizationId: orgId, archivedAt: null, status: { not: "ARCHIVED" }, ...PUBLISHING_CLIENT_WHERE }, select: { id: true } });
  let n = 0;
  for (const cl of clients) { await syncConnLog(orgId, cl.id, await getLinked(orgId, cl.id)).catch(() => null); n++; }
  return n;
}

/** Saturday or Sunday in America/New_York. */
function isNyWeekend(d: Date): boolean {
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(d);
  return wd === "Sat" || wd === "Sun";
}

export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET || process.env.DIGEST_SECRET || process.env.HEALTH_SECRET;
  if (!secret || (req.headers.get("authorization") || "") !== `Bearer ${secret}`) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const qs = new URL(req.url).searchParams;
    const force = qs.get("force") === "1";
    const forceConn = qs.get("connReport") === "1";
    const forceFeatures = qs.get("featureStatus") === "1";
    const out: Record<string, unknown> = {};
    // Olivier 2026-12-07: "Don't create report for week-ends." On Saturday and Sunday (New York)
    // no team digest and no reviewer reminders go out; connection upkeep and the Monday reports
    // are untouched. ?weekend=1 overrides.
    const weekend = isNyWeekend(new Date()) && qs.get("weekend") !== "1";
    for (const orgId of await orgsForInventory()) {
      const reminders = weekend ? [] : await remindReviewers(orgId);
      const digest = weekend ? { sent: false, rows: [], unchanged: false, skipped: "weekend" } : await teamDigest(orgId, Date.now(), force);
      const liExpiring = await remindLiExpiring(orgId).catch(() => []);
      const connLogs = await syncAllConnLogs(orgId).catch(() => 0);
      const connReport = await weeklyConnReport(orgId, Date.now(), forceConn).catch((e) => ({ sent: false, skipped: e instanceof Error ? e.message : "failed" }));
      const featureStatus = await weeklyFeatureStatus(orgId, Date.now(), forceFeatures).catch((e) => ({ sent: false, skipped: e instanceof Error ? e.message : "failed" }));
      out[orgId] = {
        reminders,
        liExpiring,
        connLogs,
        connReport,
        featureStatus,
        teamEmail: digest.sent,
        unchanged: !!digest.unchanged, // v0.7.5: same state as the last email sent → not resent
        warnings: digest.rows.filter((r) => r.level !== "ok").map((r) => ({ client: r.name, days: r.coverageDays, level: r.level })),
      };
    }
    return NextResponse.json({ success: true, data: out });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
