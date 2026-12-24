export const runtime = "edge";
/**
 * Reports sent from Ask Claude (v0.43.0) — signed-in team only.
 *   GET              → { reports }        ?id=<id> → { report } in full, with its screenshots
 *   POST { chatId, draftId, reporter }   sends a prepared report: stored + PUB-220 to the team
 *   PATCH { id, status }                 new | in_progress | fixed | closed (a label only)
 */
import { NextRequest, NextResponse } from "next/server";
import { publishingCaller } from "@/lib/publishing-auth";
import { getReport, listReports, sendReport, setReportStatus } from "@/lib/app-reports";
import { summaryOf } from "@/lib/ask-claude-model";
import { loadChat, saveChat } from "@/lib/ask-claude";

const bad = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });
const ok = (data: unknown) => NextResponse.json({ success: true, data }, { headers: { "cache-control": "no-store" } });
type Json = Record<string, unknown>;

export async function GET(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return ok({ reports: await listReports(c.orgId), canWrite: c.canWrite });
  const report = await getReport(c.orgId, id);
  return report ? ok({ report, canWrite: c.canWrite }) : bad("This report was not found.", 404);
}

export async function POST(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  const b = (await req.json().catch(() => ({}))) as Json;
  const reporter = String(b.reporter || "").trim().slice(0, 60);
  if (!reporter) return bad("Write your name first, so we know who to come back to.");
  const chatId = String(b.chatId || "");
  const chat = await loadChat(c.orgId, c.userId, chatId);
  const draft = chat?.drafts.find((d) => d.id === b.draftId);
  if (!chat || !draft) return bad("This report was not found. Ask Claude to prepare it again.", 404);
  if (draft.superseded) return bad("A corrected version of this report replaced it.", 409);
  try {
    const report = await sendReport(c.orgId, draft, chat.pictures, reporter);
    if (!chat.sent.some((s) => s.id === report.id)) await saveChat(c.orgId, c.userId, chatId, { ...chat, sent: [...chat.sent, { id: report.id, title: report.title }] });
    return ok({ report: summaryOf(report), emailed: report.emailed });
  } catch {
    return bad("The report could not be saved. Press Send again.", 500);
  }
}

export async function PATCH(req: NextRequest) {
  const c = await publishingCaller(true);
  if (c instanceof NextResponse) return c;
  const b = (await req.json().catch(() => ({}))) as Json;
  const report = await setReportStatus(c.orgId, String(b.id || ""), String(b.status || ""), c.name);
  return report ? ok({ report: summaryOf(report) }) : bad("This report or status was not found.", 404);
}
