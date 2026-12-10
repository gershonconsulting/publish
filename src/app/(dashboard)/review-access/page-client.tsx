"use client";
/**
 * Review access & log (v0.34.0, Olivier 2026-12-01): "the user should be logged in using
 * his LinkedIn connect, we should validate he has right to access … and KEEP a log of
 * what was done. Connection, validation, etc."
 *
 * Per company: who may open its review links (reviewer email from Connections, its
 * company domain, people allowed by hand), the pending requests (Allow / Refuse), and
 * the log — sign-ins, openings, approvals, changes asked, comments, knowledge answers.
 */
import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useSelectedClient } from "@/lib/selected-client";

type Who = { name: string | null; email: string | null; sub: string | null; via: "linkedin" | "team" };
type Entry = { at: string; event: string; link: string; who: Who; ids?: string[]; detail?: string | null; ip?: string | null; country?: string | null };
type Req = { sub: string; name: string | null; email: string | null; picture: string | null; at: string; link: string };
type Row = {
  scope: string; company: string; reviewerEmail: string | null;
  rules: { emails: string[]; domains: string[]; subs: string[]; refused: string[] };
  people: Array<{ sub: string; name: string | null; email: string | null }>;
  requests: Req[]; log: Entry[];
};

const LABEL: Record<string, [string, string]> = {
  signed_in: ["Signed in with LinkedIn", "bg-sky-50 text-sky-800"],
  opened: ["Opened", "bg-gray-50 text-gray-700"],
  preview: ["Team preview", "bg-gray-50 text-gray-500"],
  access_requested: ["Asked for access", "bg-amber-50 text-amber-800"],
  denied: ["Refused at the door", "bg-red-50 text-red-700"],
  approved: ["Approved", "bg-emerald-50 text-emerald-800"],
  approved_all: ["Approved all", "bg-emerald-50 text-emerald-800"],
  changes_requested: ["Asked for changes", "bg-orange-50 text-orange-800"],
  commented: ["Commented", "bg-violet-50 text-violet-800"],
  picture_chosen: ["Chose a picture", "bg-violet-50 text-violet-800"],
  picture_uploaded: ["Uploaded own picture", "bg-violet-50 text-violet-800"],
  library_added: ["Added to picture library", "bg-violet-50 text-violet-800"],
  library_edited: ["Edited a library picture", "bg-violet-50 text-violet-800"],
  library_removed: ["Removed a library picture", "bg-gray-50 text-gray-700"],
  kb_correct: ["Knowledge: correct", "bg-emerald-50 text-emerald-800"],
  kb_changes: ["Knowledge: changes asked", "bg-orange-50 text-orange-800"],
  kb_edited: ["Knowledge: edited", "bg-violet-50 text-violet-800"],
  access_granted: ["Access granted", "bg-emerald-50 text-emerald-800"],
  access_refused: ["Access refused", "bg-red-50 text-red-700"],
  access_removed: ["Access removed", "bg-gray-50 text-gray-700"],
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.success) throw new Error(j?.error || `HTTP ${r.status}`);
  return j.data as T;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function ReviewAccessClient() {
  const { clientId } = useSelectedClient();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    try { setRows(await call<Row[]>(`/api/publishing/review-access${clientId ? `?client=${encodeURIComponent(clientId)}` : ""}`)); }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not load."); }
  }, [clientId]);
  useEffect(() => { setRows(null); void load(); }, [load]);

  if (err) return <p className="text-sm text-red-600">{err}</p>;
  if (!rows) return <Loader2 className="animate-spin text-gray-400" />;
  const pending = rows.reduce((n, r) => n + r.requests.length, 0);
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 text-sm text-gray-600">
        <ShieldCheck size={16} className="text-emerald-600" />
        <span>{pending ? <b className="text-amber-700">{pending} access request{pending === 1 ? "" : "s"} to answer</b> : "No access request waiting."}</span>
        <button onClick={() => void load()} className="ml-auto inline-flex items-center gap-1 text-xs px-2 py-1 border border-gray-300 rounded-md"><RefreshCw size={12} /> Refresh</button>
      </div>
      {rows.length === 0 && <p className="text-sm text-gray-500">No review link activity yet.</p>}
      {rows.map((r) => <Company key={r.scope} r={r} onChange={setRows} single={!!clientId} />)}
    </div>
  );
}

function Company({ r, onChange, single }: { r: Row; onChange: (rows: Row[]) => void; single: boolean }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [add, setAdd] = useState("");
  const [showAll, setShowAll] = useState(false);

  async function act(body: Record<string, string>) {
    setBusy(true); setMsg(null);
    try {
      const data = await call<Row[]>("/api/publishing/review-access", { method: "POST", body: JSON.stringify({ scope: r.scope, ...body }) });
      // The answer covers this company only (or the workspace) — merge it back into the list.
      onChange(single ? data : (await call<Row[]>("/api/publishing/review-access")));
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not save."); }
    setBusy(false);
  }
  function addRule() {
    const v = add.trim();
    if (!v) return;
    void act(v.includes("@") && !v.startsWith("@") ? { action: "add_email", email: v } : { action: "add_domain", domain: v });
    setAdd("");
  }

  const log = showAll ? r.log : r.log.slice(0, 25);
  return (
    <section className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
        <h2 className="font-semibold text-gray-900">{r.company}</h2>
        {r.requests.length > 0 && <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">{r.requests.length} waiting</span>}
        {busy && <Loader2 size={14} className="animate-spin text-gray-400" />}
        {msg && <span className="text-xs text-red-600">{msg}</span>}
      </div>

      {r.requests.length > 0 && (
        <div className="px-4 py-3 bg-amber-50 border-b border-amber-100 space-y-2">
          <div className="text-xs font-semibold text-amber-900">Asked for access</div>
          {r.requests.map((q) => (
            <div key={q.sub} className="flex flex-wrap items-center gap-2 text-sm">
              {q.picture && <img src={q.picture} alt="" className="w-6 h-6 rounded-full" />}
              <b>{q.name || "Unknown name"}</b>
              <span className="text-gray-600">{q.email || "no email from LinkedIn"}</span>
              <span className="text-xs text-gray-500">· {q.link} · {when(q.at)}</span>
              <button disabled={busy} onClick={() => act({ action: "grant", sub: q.sub })} className="ml-auto inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-emerald-600 text-white"><Check size={12} /> Allow</button>
              <button disabled={busy} onClick={() => act({ action: "refuse", sub: q.sub })} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md border border-red-300 text-red-700"><X size={12} /> Refuse</button>
            </div>
          ))}
        </div>
      )}

      {r.scope !== "ws" && (
        <div className="px-4 py-3 border-b border-gray-100 text-sm space-y-2">
          <div className="text-xs font-semibold text-gray-700">Who can open this company&apos;s review links (after signing in with LinkedIn)</div>
          <div className="flex flex-wrap gap-2">
            {r.reviewerEmail && <Chip label={`${r.reviewerEmail} (reviewer in Connections)`} />}
            {r.rules.emails.filter((e) => e !== r.reviewerEmail?.toLowerCase()).map((e) => <Chip key={e} label={e} onRemove={() => act({ action: "remove_email", email: e })} />)}
            {r.rules.domains.map((d) => <Chip key={d} label={`everyone @${d}`} onRemove={r.reviewerEmail?.toLowerCase().endsWith("@" + d) ? undefined : () => act({ action: "remove_domain", domain: d })} />)}
            {r.people.filter((p) => r.rules.subs.includes(p.sub)).map((p) => <Chip key={p.sub} label={`${p.name || "LinkedIn member"}${p.email ? ` · ${p.email}` : ""} (allowed by hand)`} onRemove={() => act({ action: "remove", sub: p.sub })} />)}
            {r.people.filter((p) => r.rules.refused.includes(p.sub)).map((p) => <Chip key={p.sub} tone="red" label={`${p.name || "LinkedIn member"} — refused`} onRemove={() => act({ action: "remove", sub: p.sub })} />)}
            {!r.reviewerEmail && !r.rules.emails.length && !r.rules.domains.length && !r.rules.subs.length && (
              <span className="text-xs text-amber-700">Nobody yet — set the reviewer email in Connections, or add an email / company domain here. Others will appear above as requests.</span>
            )}
          </div>
          <div className="flex gap-2">
            <input value={add} onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addRule()} placeholder="Add an email (name@company.com) or a company domain (company.com)" className="flex-1 text-sm border border-gray-300 rounded-md px-2 py-1" />
            <button disabled={busy || !add.trim()} onClick={addRule} className="inline-flex items-center gap-1 text-xs px-3 py-1 rounded-md bg-gray-900 text-white disabled:opacity-40"><Plus size={12} /> Add</button>
          </div>
        </div>
      )}

      <div className="px-4 py-3">
        <div className="text-xs font-semibold text-gray-700 mb-2">Log</div>
        {r.log.length === 0 ? <p className="text-xs text-gray-500">Nothing yet.</p> : (
          <table className="w-full text-xs">
            <thead><tr className="text-left text-gray-500"><th className="py-1 pr-2">When</th><th className="pr-2">What</th><th className="pr-2">Who</th><th className="pr-2">Link</th><th>Details</th></tr></thead>
            <tbody>
              {log.map((e, n) => {
                const [label, tone] = LABEL[e.event] || [e.event, "bg-gray-50 text-gray-700"];
                return (
                  <tr key={n} className="border-t border-gray-100 align-top">
                    <td className="py-1 pr-2 whitespace-nowrap text-gray-600">{when(e.at)}</td>
                    <td className="pr-2"><span className={`px-1.5 py-0.5 rounded ${tone}`}>{label}</span></td>
                    <td className="pr-2">{e.who.name || "—"}{e.who.email ? <span className="text-gray-500"> · {e.who.email}</span> : null}<span className="text-gray-400"> · {e.who.via === "team" ? "Gershon team" : "LinkedIn"}</span></td>
                    <td className="pr-2 text-gray-600">{e.link}</td>
                    <td className="text-gray-600">{[e.ids?.length ? `${e.ids.length} item${e.ids.length === 1 ? "" : "s"}` : "", e.detail || "", e.country || ""].filter(Boolean).join(" · ")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {r.log.length > 25 && <button onClick={() => setShowAll(!showAll)} className="mt-2 text-xs underline text-gray-600">{showAll ? "Show less" : `Show all ${r.log.length}`}</button>}
      </div>
    </section>
  );
}

function Chip({ label, onRemove, tone }: { label: string; onRemove?: () => void; tone?: "red" }) {
  return (
    <span className={`inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full border ${tone === "red" ? "border-red-200 bg-red-50 text-red-700" : "border-gray-200 bg-gray-50 text-gray-700"}`}>
      {label}
      {onRemove && <button onClick={onRemove} aria-label="Remove" className="text-gray-400 hover:text-gray-700"><X size={12} /></button>}
    </span>
  );
}
