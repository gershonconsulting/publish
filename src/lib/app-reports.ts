/**
 * v0.43.0 — bugs and requests about Publish itself, sent from Ask Claude.
 * One row per report in org_settings app_report:<id> (no schema change). Sending one stores
 * it and emails the team inbox (PUB-220). It starts nothing: Olivier approves every change
 * to Publish before it goes live (Olivier 2026-12-24).
 */
import prisma from "@/lib/db-raw";
import { REPORT_STATUSES, summaryOf, type AppReport, type Draft, type Picture, type ReportStatus, type ReportSummary } from "@/lib/ask-claude-model";
import { alertTeam, esc, nyTime, quote } from "@/lib/publishing";
import { publishLink, pubSubject, warn } from "@/lib/publishing-mail";

const PREFIX = "app_report:";
const where = (orgId: string, id: string) => ({ organizationId_key: { organizationId: orgId, key: PREFIX + id } });

function parse(value: string | null | undefined): AppReport | null {
  try {
    const r = JSON.parse(value || "") as AppReport;
    return r && r.id && r.title ? r : null;
  } catch {
    return null;
  }
}

export async function getReport(orgId: string, id: string): Promise<AppReport | null> {
  return parse((await prisma.orgSetting.findUnique({ where: where(orgId, id) }))?.value);
}

export async function listReports(orgId: string, take = 50): Promise<ReportSummary[]> {
  const rows = await prisma.orgSetting.findMany({
    where: { organizationId: orgId, key: { startsWith: PREFIX } },
    select: { value: true },
    orderBy: { createdAt: "desc" },
    take,
  });
  return rows.flatMap((r) => { const p = parse(r.value); return p ? [summaryOf(p)] : []; });
}

const IMPACT = { blocking: "Blocking", annoying: "Annoying", minor: "Minor" } as const;

export function reportHtml(r: AppReport): string {
  const row = (k: string, v: string | null) => (v ? `<tr><td style="padding:3px 12px 3px 0;color:#777;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:3px 0">${esc(v)}</td></tr>` : "");
  const part = (h: string, v: string | null) => (v ? `<p style="margin:14px 0 2px"><b>${h}</b></p><div style="white-space:pre-wrap">${esc(v)}</div>` : "");
  return `<p style="font-size:17px;margin:0 0 10px"><b>${esc(r.title)}</b></p>
    <table style="font-size:14px;border-collapse:collapse">
      ${row("Type", r.kind === "bug" ? "Bug" : "Change request")}${row("Impact", IMPACT[r.impact])}
      ${row("Reported by", `${r.reporter} (signed in as ${r.turn.signedInAs || "unknown"})`)}${row("When", nyTime(new Date(r.createdAt)))}
      ${row("Company", r.company || r.turn.company)}${row("Page", r.turn.page)}${row("Post", r.post_id || r.turn.postId)}
      ${row("Version", r.turn.version)}${row("Browser", r.turn.browser)}${row("Screenshots", r.pictures.length ? `${r.pictures.length}, in the report` : null)}
    </table>
    ${part("What happens", r.what_happens)}${part("Expected", r.expected)}
    ${r.steps.length ? `<p style="margin:14px 0 2px"><b>Steps</b></p><ol style="margin:0;padding-left:20px">${r.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
    ${part("What Claude checked", r.findings)}
    ${r.turn.errors.length ? part("Errors in the browser", r.turn.errors.join("\n")) : ""}
    <p style="margin:14px 0 2px"><b>In their words</b></p>${quote(r.original_words)}
    <p style="font-size:12px;color:#777">Nothing changes in Publish from this report until Olivier approves it.</p>`;
}

/** Stores the report and emails the team. Pressing Send twice gives back the first report. */
export async function sendReport(orgId: string, draft: Draft, pictures: Picture[], reporter: string, now = new Date()): Promise<AppReport> {
  const existing = await getReport(orgId, draft.id);
  if (existing) return existing;
  const { superseded: _superseded, pictures: ids, ...body } = draft;
  const report: AppReport = {
    ...body, reporter, pictures: pictures.filter((p) => ids.includes(p.id)),
    status: "new", createdAt: now.toISOString(), updatedAt: now.toISOString(), updatedBy: null, emailed: false,
  };
  const save = () => prisma.orgSetting.upsert({
    where: where(orgId, report.id),
    create: { organizationId: orgId, key: PREFIX + report.id, value: JSON.stringify(report) },
    update: { value: JSON.stringify(report) },
  });
  await save(); // stored first: an email problem never loses a report
  report.emailed = await alertTeam(
    orgId,
    pubSubject(report.company || report.turn.company, report.kind === "bug" ? "Bug reported in Publish" : "Change requested in Publish", [report.impact === "blocking" ? warn("blocking") : null, report.title]),
    reportHtml(report), "APP_REPORT",
    { href: `${publishLink("/dashboard")}?report=${report.id}`, label: "Open the report" },
    { idempotencyKey: () => `publish-app-report-${report.id}` },
  );
  if (report.emailed) await save();
  return report;
}

export async function setReportStatus(orgId: string, id: string, status: string, by: string): Promise<AppReport | null> {
  if (!(REPORT_STATUSES as readonly string[]).includes(status)) return null;
  const r = await getReport(orgId, id);
  if (!r) return null;
  const next: AppReport = { ...r, status: status as ReportStatus, updatedAt: new Date().toISOString(), updatedBy: by };
  await prisma.orgSetting.update({ where: where(orgId, id), data: { value: JSON.stringify(next) } });
  return next;
}
