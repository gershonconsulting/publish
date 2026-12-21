"use client";
/**
 * v0.40.0 — "We stopped working with them" on a client's dashboard (Olivier 2026-12-21:
 * "We can stop creating content for the companies we stop working for").
 * Ended → Publish creates nothing new for the company (Autopilot, Fill the gap, new posts,
 * review emails, approval links, scheduling) and posts scheduled for later go back to Approved.
 */
import { useCallback, useEffect, useState } from "react";
import { Ban, Loader2, RotateCcw } from "lucide-react";

type Ended = { since: string; by: string; reason?: string | null; unscheduled?: number };
type State = { name: string; ended: Ended | null; future: number; canWrite: boolean };

function day(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString("en-GB", { timeZone: "America/New_York", day: "numeric", month: "short", year: "numeric" });
}

export function EndedControl({ clientId, onChange }: { clientId: string; onChange?: () => void }) {
  const [s, setS] = useState<State | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/publishing/client-ended?clientId=${encodeURIComponent(clientId)}`, { cache: "no-store" });
      const j = await r.json();
      if (j?.success) setS(j.data);
    } catch { /* the dashboard works without it */ }
  }, [clientId]);
  useEffect(() => { setS(null); setAsking(false); setErr(null); void load(); }, [load]);

  const call = async (method: "POST" | "DELETE") => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/publishing/client-ended", { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId, reason: reason.trim() || undefined }) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) throw new Error(j?.error || `Failed (HTTP ${r.status})`);
      setAsking(false);
      setReason("");
      await load();
      onChange?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  if (!s) return null;

  if (s.ended) {
    const e = s.ended;
    return (
      <div className="mb-4 rounded-xl border border-gray-300 bg-gray-100 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-gray-800">
          <div className="font-semibold flex items-center gap-1.5"><Ban size={15} className="text-gray-500" /> We stopped working with {s.name} on {day(e.since)}</div>
          <div className="text-xs text-gray-600 mt-0.5">
            Publish creates no new content for them: no Autopilot, no new posts, no review emails, nothing scheduled.
            {e.unscheduled ? ` ${e.unscheduled} post${e.unscheduled > 1 ? "s" : ""} planned for later went back to Approved.` : ""}
            {" "}Marked by {e.by}{e.reason ? ` — ${e.reason}` : ""}. Past posts stay here.
          </div>
          {err && <div className="text-xs text-red-700 mt-1">{err}</div>}
        </div>
        {s.canWrite && (
          <button disabled={busy} onClick={() => void call("DELETE")} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-gray-800 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-60">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Working with them again
          </button>
        )}
      </div>
    );
  }

  if (!s.canWrite) return null;
  if (!asking) {
    return (
      <div className="mb-3 flex justify-end">
        <button onClick={() => setAsking(true)} className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-800 hover:underline">
          <Ban size={13} /> We stopped working with {s.name}
        </button>
      </div>
    );
  }
  return (
    <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-gray-800">
      <div className="font-semibold">Stop creating content for {s.name}?</div>
      <div className="text-xs text-gray-700 mt-1">
        Autopilot, Fill the gap, new posts, review emails and approval links stop for {s.name}.
        {s.future ? ` The ${s.future} post${s.future > 1 ? "s" : ""} scheduled for later go back to Approved and are not published.` : " Nothing is scheduled for later."}
        {" "}Nothing is deleted, and you can undo it here.
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why (optional) — e.g. campaign ended" className="flex-1 min-w-[220px] rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm" />
        <button disabled={busy} onClick={() => void call("POST")} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-gray-900 rounded-lg hover:bg-gray-800 disabled:opacity-60">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Ban size={14} />} Stop content for {s.name}
        </button>
        <button disabled={busy} onClick={() => { setAsking(false); setErr(null); }} className="px-3 py-1.5 text-sm text-gray-700 hover:underline">Cancel</button>
      </div>
      {err && <div className="text-xs text-red-700 mt-1">{err}</div>}
    </div>
  );
}
