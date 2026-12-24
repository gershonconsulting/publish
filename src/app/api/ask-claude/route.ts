export const runtime = "edge";
/**
 * Ask Claude (v0.43.0) — for the signed-in team only. Reads Publish and prepares reports;
 * changes nothing. See lib/ask-claude.ts.
 *   GET  ?chat=<id>   → { ready, chat }           the conversation to show again, or null
 *   POST { chatId?, text, pictures?, client?, reporter?, page } → one JSON event per line
 *        {t:"text",d} {t:"status",s} … then {t:"done",…} or {t:"error",error}
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { publishingCaller } from "@/lib/publishing-auth";
import { publishCompanies } from "@/lib/publish-dashboard";
import { EMPTY_PAGE, MAX_PICTURES, MAX_QUESTION, PageContext, PictureInput } from "@/lib/ask-claude-model";
import { ask, askClaudeReady, askFailure, loadChat, type AskEvent } from "@/lib/ask-claude";
import { PRODUCT_VERSION } from "@/lib/product";

const NO_STORE = { "cache-control": "no-store" };

export async function GET(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  const id = new URL(req.url).searchParams.get("chat");
  const chat = id ? await loadChat(c.orgId, c.userId, id) : null;
  return NextResponse.json({
    success: true,
    data: {
      ready: askClaudeReady(),
      chat: chat ? { shown: chat.shown.map(({ context: _c, ...s }) => s), drafts: chat.drafts, sent: chat.sent.map((s) => s.id), pictures: chat.pictures } : null,
    },
  }, { headers: NO_STORE });
}

const Body = z.object({
  chatId: z.string().max(40).nullish(),
  text: z.string().trim().min(1, "Write your message first.").max(MAX_QUESTION, "This message is too long."),
  pictures: z.array(PictureInput, { message: "This picture could not be read." }).max(MAX_PICTURES, `At most ${MAX_PICTURES} pictures per message.`).nullish(),
  client: z.string().max(60).nullish(),
  reporter: z.string().trim().max(60).nullish(),
  page: PageContext.nullish(),
});

export async function POST(req: NextRequest) {
  const c = await publishingCaller(false);
  if (c instanceof NextResponse) return c;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || "Write your message first." }, { status: 400 });
  if (!askClaudeReady()) return NextResponse.json({ success: false, error: "Ask Claude is not switched on yet: the Claude API key is missing on the server." }, { status: 503 });
  const b = parsed.data;
  const company = b.client ? (await publishCompanies(c.orgId, b.client)).find((x) => x.id === b.client) ?? null : null;
  const turn = { ...EMPTY_PAGE, ...(b.page || {}), company: company?.name ?? null, companyId: company?.id ?? null, reporter: b.reporter || "", signedInAs: c.name, version: PRODUCT_VERSION };

  const enc = new TextEncoder();
  const gone = new AbortController();
  const body = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const emit = (e: AskEvent) => { if (!gone.signal.aborted) ctrl.enqueue(enc.encode(JSON.stringify(e) + "\n")); };
      // Claude can think for a while before its first word; blank lines keep the connection open.
      const beat = setInterval(() => { if (!gone.signal.aborted) ctrl.enqueue(enc.encode("\n")); }, 10000);
      try {
        await ask(c.orgId, c.userId, { chatId: b.chatId || null, text: b.text, pictures: b.pictures || [], turn }, emit, gone.signal);
      } catch (e) {
        if (!gone.signal.aborted) {
          console.error("ask-claude failed", e instanceof Error ? `${e.name}: ${e.message.slice(0, 300)}` : e);
          emit({ t: "error", error: askFailure(e) });
        }
      } finally {
        clearInterval(beat);
        if (!gone.signal.aborted) ctrl.close();
      }
    },
    cancel() { gone.abort(); }, // panel closed or Stop pressed: stop paying for the answer
  });
  return new Response(body, { headers: { ...NO_STORE, "content-type": "application/x-ndjson; charset=utf-8", "x-accel-buffering": "no" } });
}
