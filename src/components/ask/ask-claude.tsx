"use client";

/**
 * Ask Claude (v0.43.0, Olivier 2026-12-24) — on every page of Publish. Ask a question, or say
 * what is wrong: Claude looks at the posts, asks what is missing, and prepares a report the
 * person checks and sends. It changes nothing in Publish.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowUp, Bug, CheckCircle2, ImagePlus, Lightbulb, Loader2, MessageCircleQuestion, Plus, Square, X } from "lucide-react";
import { callApi } from "@/lib/api-call";
import { useSelectedClient } from "@/lib/selected-client";
import { recentPageErrors, watchPageErrors } from "@/lib/page-errors";
import { prepareImage } from "@/components/publishing/shared";
import type { AppReport, Draft, Picture, ReportStatus, ReportSummary, Shown } from "@/lib/ask-claude-model";

watchPageErrors();

const CHAT_KEY = "publish.ask.chat";
const NAME_KEY = "publish.ask.name";
const read = (k: string) => { try { return window.localStorage.getItem(k) || ""; } catch { return ""; } };
const write = (k: string, v: string) => { try { if (v) window.localStorage.setItem(k, v); else window.localStorage.removeItem(k); } catch { /* private window */ } };

const STATUS: Record<ReportStatus, { label: string; cls: string }> = {
  new: { label: "Sent", cls: "bg-gray-100 text-gray-700" },
  in_progress: { label: "In progress", cls: "bg-amber-50 text-amber-800" },
  fixed: { label: "Fixed", cls: "bg-emerald-50 text-emerald-800" },
  closed: { label: "Closed", cls: "bg-gray-100 text-gray-500" },
};
const IMPACT = { blocking: "Blocking", annoying: "Annoying", minor: "Minor" } as const;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

type Pic = { mime: string; data: string; preview: string };
type Line = Omit<Shown, "context" | "pictures"> & { images?: string[] };
type View = { v: "chat" } | { v: "reports" } | { v: "report"; id: string };

export function AskClaude() {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(false);
  const [view, setView] = useState<View>({ v: "chat" });

  // The email's "Open the report" button.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("report");
    if (id) { setView({ v: "report", id }); setOpen(true); }
  }, []);

  const show = () => {
    // A post's panel covers the right side: open on the left so both stay readable.
    setLeft(!!document.querySelector("[data-post-id]"));
    setOpen(true);
  };

  if (!open) {
    return (
      <button onClick={show} className="fixed bottom-5 right-5 z-[60] inline-flex items-center gap-2 rounded-full bg-[#111317] text-white text-sm font-semibold pl-3.5 pr-4 py-2.5 shadow-lg hover:bg-[#23262D] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D92D20]">
        <MessageCircleQuestion size={18} /> Ask Claude
      </button>
    );
  }
  return (
    <section
      role="dialog"
      aria-label="Ask Claude"
      onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
      className={`fixed z-[60] bottom-0 inset-x-0 h-[88vh] sm:inset-x-auto sm:bottom-5 sm:w-[430px] sm:h-[min(680px,calc(100vh-40px))] ${left ? "sm:left-5" : "sm:right-5"} bg-white sm:rounded-2xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden`}
    >
      {view.v === "chat"
        ? <ChatView onReports={() => setView({ v: "reports" })} onClose={() => setOpen(false)} />
        : <ReportsView view={view} setView={setView} onClose={() => setOpen(false)} />}
    </section>
  );
}

const iconBtn = "w-8 h-8 rounded-md flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-40";

/* ── Conversation ───────────────────────────────────────────────────────── */

function ChatView({ onReports, onClose }: { onReports: () => void; onClose: () => void }) {
  const pathname = usePathname() || "";
  const { clientId, clients } = useSelectedClient();
  const company = clients?.find((c) => c.id === clientId)?.name;
  const [ready, setReady] = useState<boolean | null>(null);
  const [chatId, setChatId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [text, setText] = useState("");
  const [pics, setPics] = useState<Pic[]>([]);
  const [name, setName] = useState("");
  const [live, setLive] = useState<string | null>(null); // the answer as it is written
  const [status, setStatus] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const busy = live !== null;

  useEffect(() => {
    setName(read(NAME_KEY));
    const id = read(CHAT_KEY);
    let on = true;
    void callApi(`/api/ask-claude${id ? `?chat=${encodeURIComponent(id)}` : ""}`, { cache: "no-store" }).then((j) => {
      if (!on) return;
      if (!j.success) { setErr(j.error || "Could not open Ask Claude."); return; }
      const d = j.data as { ready: boolean; chat: { shown: Shown[]; drafts: Draft[]; sent: string[]; pictures: Picture[] } | null };
      setReady(d.ready);
      if (!d.chat) return;
      const src = new Map(d.chat.pictures.map((p) => [p.id, `data:${p.mime};base64,${p.data}`]));
      setChatId(id);
      setLines(d.chat.shown.map((s) => ({ role: s.role, text: s.text, drafts: s.drafts, images: s.pictures?.flatMap((p) => src.get(p) ?? []) })));
      setDrafts(Object.fromEntries(d.chat.drafts.map((x) => [x.id, x])));
      setSent(new Set(d.chat.sent));
    });
    box.current?.focus();
    return () => { on = false; abort.current?.abort(); };
  }, []);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [lines, live, status, err]);

  const addFiles = useCallback(async (files: File[]) => {
    for (const f of files.filter((x) => x.type.startsWith("image/")).slice(0, 3)) {
      try {
        const p = await toShot(f);
        setPics((cur) => (cur.length >= 3 ? cur : [...cur, p]));
      } catch (e) { setErr(e instanceof Error ? e.message : "This picture could not be read."); }
    }
  }, []);

  const fresh = () => {
    abort.current?.abort();
    write(CHAT_KEY, "");
    setChatId(""); setLines([]); setDrafts({}); setSent(new Set()); setErr(null); setLive(null); setStatus("");
    box.current?.focus();
  };

  async function send() {
    const q = text.trim();
    if (!q || busy) return;
    const mine = pics;
    setErr(null); setText(""); setPics([]); setLive(""); setStatus("Reading your message…");
    setLines((l) => [...l, { role: "user", text: q, images: mine.map((p) => p.preview) }]);
    const ctl = new AbortController();
    abort.current = ctl;
    let done = false;
    let failed: string | null = null;
    try {
      const res = await fetch("/api/ask-claude", {
        method: "POST", signal: ctl.signal, headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chatId: chatId || null, text: q, pictures: mine.map(({ mime, data }) => ({ mime, data })), client: clientId || null, reporter: name.trim() || null,
          page: {
            page: pathname, postId: document.querySelector<HTMLElement>("[data-post-id]")?.dataset.postId || "",
            browser: navigator.userAgent.slice(0, 300), screen: `${window.innerWidth}×${window.innerHeight}`, errors: recentPageErrors(),
          },
        }),
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error || "Publish's server did not answer. Send your message again.");
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done: over } = await reader.read();
        if (over) break;
        buf += value;
        const parts = buf.split("\n");
        buf = parts.pop() || "";
        for (const p of parts) {
          if (!p.trim()) continue;
          const e = JSON.parse(p);
          if (e.t === "text") { setStatus(""); setLive((t) => (t ?? "") + e.d); }
          else if (e.t === "status") { setLive(""); setStatus(e.s); }
          else if (e.t === "error") failed = e.error;
          else if (e.t === "done") {
            done = true;
            setChatId(e.chatId); write(CHAT_KEY, e.chatId);
            setDrafts((d) => ({ ...d, ...Object.fromEntries((e.drafts as Draft[]).map((x) => [x.id, x])) }));
            setLines((l) => [...l, e.message]);
          }
        }
      }
      if (!done && !failed) failed = "The connection was cut before the answer was complete. Send your message again.";
    } catch (e) {
      if (!ctl.signal.aborted) failed = e instanceof TypeError ? "The connection was cut. Send your message again." : e instanceof Error ? e.message : "Something went wrong. Send your message again.";
    }
    if (abort.current !== ctl) return; // a new conversation was started meanwhile
    abort.current = null;
    if (!done) {
      // Nothing was saved: give the message back so it can be sent again.
      if (ctl.signal.aborted && !failed) failed = "Stopped.";
      setLines((l) => l.slice(0, -1)); setText((t) => t || q); setPics((p) => (p.length ? p : mine));
    }
    setErr(failed); setLive(null); setStatus("");
  }

  const latestOf = (ids: string[]) => ids.filter((id) => drafts[id]);

  return (
    <>
      <header className="flex items-center gap-1 pl-4 pr-2 h-14 border-b border-gray-200 flex-shrink-0">
        <div className="flex-1 min-w-0">
          <h2 className="text-[15px] font-semibold text-gray-900 leading-tight">Ask Claude</h2>
          <p className="text-xs text-gray-500 truncate">{company ? `About ${company}` : "About all clients"}</p>
        </div>
        <button onClick={onReports} className="text-xs font-semibold text-gray-700 rounded-md px-2.5 h-8 hover:bg-gray-100">Reports</button>
        <button onClick={fresh} disabled={!lines.length} className={iconBtn} title="New conversation" aria-label="New conversation"><Plus size={17} /></button>
        <button onClick={onClose} className={iconBtn} title="Close" aria-label="Close"><X size={17} /></button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4" aria-live="polite">
        {!lines.length && !busy && (
          <div className="text-sm text-gray-700 space-y-3">
            <p>Something not working, or should it work differently? Say it here, in French or English. Claude looks into it and prepares a report for the team.</p>
            <div className="space-y-1.5">
              {([[Bug, "Something is not working: "], [Lightbulb, "I would like this to change: "], [MessageCircleQuestion, "Why did this post not go out? "]] as const).map(([Icon, t]) => (
                <button key={t} onClick={() => { setText(t); box.current?.focus(); }} className="w-full flex items-center gap-2.5 text-left rounded-lg border border-gray-200 px-3 py-2 hover:bg-gray-50">
                  <Icon size={15} className="text-gray-500 flex-shrink-0" /> {t.replace(/: $/, "").trim()}
                </button>
              ))}
            </div>
            <p className="text-xs text-gray-500">You can paste a screenshot. The page you are on and any error are added for you.</p>
          </div>
        )}
        {lines.map((l, i) =>
          l.role === "user" ? (
            <div key={i} className="flex flex-col items-end gap-1.5">
              {!!l.images?.length && <div className="flex gap-1.5">{l.images.map((s, k) => <Shot key={k} src={s} />)}</div>}
              <div className="max-w-[88%] rounded-2xl rounded-br-md bg-[#111317] text-white text-sm px-3.5 py-2 whitespace-pre-wrap break-words">{l.text}</div>
            </div>
          ) : (
            <div key={i} className="space-y-3">
              {l.text && <Rich text={l.text} />}
              {latestOf(l.drafts || []).map((id) => (
                <DraftCard key={id} draft={drafts[id]} chatId={chatId} sent={sent.has(id)} name={name} disabled={busy}
                  replaced={!!drafts[id].superseded}
                  onName={(n) => { setName(n); write(NAME_KEY, n.trim()); }}
                  onSent={() => setSent((s) => new Set(s).add(id))} />
              ))}
            </div>
          ))}
        {busy && (live ? <Rich text={live} /> : <div className="text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> {status || "Thinking…"}</div>)}
        {err && <div role="alert" className="text-sm rounded-lg px-3 py-2 bg-red-50 text-red-800">{err}</div>}
        {ready === false && <div className="text-sm rounded-lg px-3 py-2 bg-amber-50 text-amber-900">Ask Claude is not switched on yet: the Claude API key is missing on the server.</div>}
        <div ref={end} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="border-t border-gray-200 p-3 flex-shrink-0">
        {!!pics.length && (
          <div className="flex gap-2 mb-2">
            {pics.map((p, i) => (
              <div key={i} className="relative">
                <Shot src={p.preview} />
                <button type="button" onClick={() => setPics((c) => c.filter((_, k) => k !== i))} aria-label="Remove screenshot" className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-gray-900 text-white flex items-center justify-center"><X size={11} /></button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-end gap-1.5 rounded-xl border border-gray-300 focus-within:border-gray-500 p-1.5">
          <button type="button" onClick={() => file.current?.click()} disabled={pics.length >= 3} className={iconBtn} title="Add a screenshot" aria-label="Add a screenshot"><ImagePlus size={17} /></button>
          <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { void addFiles([...(e.target.files || [])]); e.target.value = ""; }} />
          <textarea
            ref={box} value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(6, Math.max(1, text.split("\n").length, Math.ceil(text.length / 44)))} maxLength={6000}
            aria-label="Your message" placeholder="Write your message…" disabled={ready === false}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
            onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); void addFiles(f); } }}
            className="flex-1 min-w-0 resize-none text-sm py-1.5 outline-none bg-transparent"
          />
          {busy
            ? <button type="button" onClick={() => abort.current?.abort()} className="w-8 h-8 rounded-lg bg-gray-900 text-white flex items-center justify-center" title="Stop" aria-label="Stop"><Square size={12} fill="currentColor" /></button>
            : <button type="submit" disabled={!text.trim() || ready === false} className="w-8 h-8 rounded-lg bg-[#FE1B04] text-white flex items-center justify-center disabled:bg-gray-200 disabled:text-gray-400" title="Send" aria-label="Send"><ArrowUp size={17} /></button>}
        </div>
      </form>
    </>
  );
}

/** Screenshots are made small enough to send: longest side 1568 px, JPEG. */
async function toShot(f: File): Promise<Pic> {
  const p = await prepareImage(f);
  const img = new Image();
  img.src = p.preview;
  await img.decode();
  const scale = Math.min(1, 1568 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(p.preview);
  const url = c.toDataURL("image/jpeg", 0.82);
  return { mime: "image/jpeg", data: url.slice(url.indexOf(",") + 1), preview: url };
}

function Shot({ src }: { src: string }) {
  const [big, setBig] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setBig(true)} aria-label="Enlarge the screenshot">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="Screenshot" className="w-16 h-16 object-cover rounded-lg border border-gray-200" />
      </button>
      {big && (
        <button type="button" onClick={() => setBig(false)} aria-label="Close the screenshot" className="fixed inset-0 z-[70] bg-black/70 flex items-center justify-center p-6 cursor-zoom-out">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="Screenshot" className="max-w-full max-h-full rounded-lg" />
        </button>
      )}
    </>
  );
}

/** Paragraphs, lists, **bold** and `code` — what Claude writes in a short answer. No HTML. */
function Rich({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
    p.startsWith("**") && p.length > 4 ? <strong key={i} className="font-semibold">{p.slice(2, -2)}</strong>
    : p.startsWith("`") && p.length > 2 ? <code key={i} className="bg-gray-100 rounded px-1 text-[13px]">{p.slice(1, -1)}</code> : p);
  return (
    <div className="text-sm text-gray-900 leading-relaxed space-y-1.5 break-words">
      {text.split("\n").filter((l) => l.trim()).map((l, i) => {
        const li = l.match(/^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/);
        if (li) return <div key={i} className="flex gap-2"><span className="text-gray-500 flex-shrink-0">{li[2] ? `${li[2]}.` : "•"}</span><span className="min-w-0">{inline(li[3])}</span></div>;
        return <p key={i}>{inline(l.replace(/^#+\s*/, ""))}</p>;
      })}
    </div>
  );
}

/* ── A report ───────────────────────────────────────────────────────────── */

function ReportBodyView({ r }: { r: Pick<Draft, "what_happens" | "expected" | "steps" | "findings" | "original_words"> }) {
  const part = (h: string, v: string | null) => v && <div><dt className="text-xs font-semibold text-gray-500">{h}</dt><dd className="whitespace-pre-wrap break-words">{v}</dd></div>;
  return (
    <dl className="text-sm text-gray-900 space-y-2.5">
      {part("What happens", r.what_happens)}
      {part("Expected", r.expected)}
      {r.steps.length > 0 && <div><dt className="text-xs font-semibold text-gray-500">Steps</dt><dd><ol className="list-decimal pl-5">{r.steps.map((s, i) => <li key={i}>{s}</li>)}</ol></dd></div>}
      {part("What Claude checked", r.findings)}
      {part("Original message", r.original_words)}
    </dl>
  );
}

function DraftCard({ draft: d, chatId, sent, replaced, name, disabled, onName, onSent }: {
  draft: Draft; chatId: string; sent: boolean; replaced: boolean; name: string; disabled: boolean; onName: (n: string) => void; onSent: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState("");
  if (replaced && !sent) return <p className="text-xs text-gray-500">Earlier version of the report, replaced below.</p>;
  const go = async () => {
    setBusy(true); setErr(null);
    const j = await callApi("/api/ask-claude/reports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chatId, draftId: d.id, reporter: name }) });
    setBusy(false);
    if (!j.success) { setErr(j.error || "Could not send. Press Send again."); return; }
    if (!(j.data as { emailed: boolean }).emailed) setNote("Saved in Reports, but the email to the team did not go out.");
    onSent();
  };
  return (
    <article className="rounded-xl border border-gray-300 overflow-hidden">
      <div className="px-3.5 pt-3 pb-2.5 border-b border-gray-100">
        <div className="text-xs text-gray-500">{d.kind === "bug" ? "Bug" : "Change request"} · {IMPACT[d.impact]}{d.company ? ` · ${d.company}` : ""}</div>
        <h3 className="text-sm font-semibold text-gray-900 mt-0.5">{d.title}</h3>
      </div>
      <div className="px-3.5 py-3"><ReportBodyView r={d} /></div>
      <div className="px-3.5 py-2.5 bg-gray-50 border-t border-gray-100">
        {sent ? (
          <div className="text-sm text-emerald-800"><span className="font-semibold inline-flex items-center gap-1.5"><CheckCircle2 size={15} /> Report sent</span>{note && <span className="block text-amber-800 mt-1">{note}</span>}</div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void go(); }} className="flex items-center gap-2">
            <input value={name} onChange={(e) => onName(e.target.value)} maxLength={60} placeholder="Your name" aria-label="Your name" className="flex-1 min-w-0 rounded-lg border border-gray-300 bg-white px-2.5 h-8 text-sm" />
            <button disabled={busy || disabled || !name.trim()} className="h-8 rounded-lg bg-gray-900 text-white text-xs font-semibold px-3 inline-flex items-center gap-1.5 disabled:opacity-50">{busy && <Loader2 size={12} className="animate-spin" />} Send report</button>
          </form>
        )}
        {err && <p role="alert" className="text-xs text-red-700 mt-1.5">{err}</p>}
        {!sent && <p className="text-xs text-gray-500 mt-1.5">Something to correct? Tell Claude and it prepares a new version.</p>}
      </div>
    </article>
  );
}

/* ── Reports already sent ───────────────────────────────────────────────── */

function Badge({ s }: { s: ReportStatus }) {
  return <span className={`text-[11px] font-medium rounded-full px-2 py-0.5 whitespace-nowrap ${STATUS[s].cls}`}>{STATUS[s].label}</span>;
}

function ReportsView({ view, setView, onClose }: { view: View; setView: (v: View) => void; onClose: () => void }) {
  const [list, setList] = useState<ReportSummary[] | null>(null);
  const [report, setReport] = useState<AppReport | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = view.v === "report" ? view.id : "";

  useEffect(() => {
    let on = true;
    setErr(null); setReport(null);
    void callApi(`/api/ask-claude/reports${id ? `?id=${encodeURIComponent(id)}` : ""}`, { cache: "no-store" }).then((j) => {
      if (!on) return;
      if (!j.success) { setErr(j.error || "Could not load the reports."); return; }
      const d = j.data as { reports?: ReportSummary[]; report?: AppReport; canWrite: boolean };
      setCanWrite(d.canWrite);
      if (d.reports) setList(d.reports);
      if (d.report) setReport(d.report);
    });
    return () => { on = false; };
  }, [id]);

  const move = async (status: string) => {
    const j = await callApi("/api/ask-claude/reports", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, status }) });
    if (!j.success) { setErr(j.error || "Could not change the status."); return; }
    setErr(null);
    setReport((r) => (r ? { ...r, ...(j.data as { report: ReportSummary }).report } : r));
  };

  return (
    <>
      <header className="flex items-center gap-1 px-2 h-14 border-b border-gray-200 flex-shrink-0">
        <button onClick={() => setView(id ? { v: "reports" } : { v: "chat" })} className={iconBtn} aria-label={id ? "Back to the reports" : "Back to the conversation"}><ArrowLeft size={17} /></button>
        <h2 className="flex-1 text-[15px] font-semibold text-gray-900">{id ? "Report" : "Reports"}</h2>
        <button onClick={onClose} className={iconBtn} title="Close" aria-label="Close"><X size={17} /></button>
      </header>
      <div className="flex-1 overflow-y-auto">
        {err && <div role="alert" className="m-4 text-sm rounded-lg px-3 py-2 bg-red-50 text-red-800">{err}</div>}
        {!err && (id ? !report : !list) && <div className="p-4 text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</div>}
        {!id && list && (list.length === 0
          ? <p className="p-4 text-sm text-gray-600">No report yet. Tell Claude what is wrong and send the report it prepares.</p>
          : <ul className="divide-y divide-gray-100">
              {list.map((r) => (
                <li key={r.id}>
                  <button onClick={() => setView({ v: "report", id: r.id })} className="w-full text-left px-4 py-3 hover:bg-gray-50 flex items-start gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-gray-900">{r.title}</span>
                      <span className="block text-xs text-gray-500 mt-0.5">{r.reporter} · {day(r.createdAt)}{r.company ? ` · ${r.company}` : ""}</span>
                    </span>
                    <Badge s={r.status} />
                  </button>
                </li>
              ))}
            </ul>)}
        {id && report && (
          <div className="p-4 space-y-4">
            <div>
              <div className="text-xs text-gray-500">{report.kind === "bug" ? "Bug" : "Change request"} · {IMPACT[report.impact]}{report.company ? ` · ${report.company}` : ""}</div>
              <h3 className="text-[15px] font-semibold text-gray-900 mt-0.5">{report.title}</h3>
              <div className="text-xs text-gray-500 mt-0.5">{report.reporter} · {day(report.createdAt)} · {report.turn.page} · v{report.turn.version}</div>
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">Status
              {canWrite
                ? <select value={report.status} onChange={(e) => void move(e.target.value)} className="rounded-lg border border-gray-300 text-sm px-2 py-1">{(Object.keys(STATUS) as ReportStatus[]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</select>
                : <Badge s={report.status} />}
            </label>
            <ReportBodyView r={report} />
            {report.turn.errors.length > 0 && <div className="text-sm"><div className="text-xs font-semibold text-gray-500">Errors in the browser</div><pre className="whitespace-pre-wrap break-words text-xs mt-1">{report.turn.errors.join("\n")}</pre></div>}
            {report.pictures.length > 0 && <div className="flex gap-2">{report.pictures.map((p) => <Shot key={p.id} src={`data:${p.mime};base64,${p.data}`} />)}</div>}
          </div>
        )}
      </div>
    </>
  );
}
