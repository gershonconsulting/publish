"use client";
/**
 * v0.35.0 — the client's picture library (Olivier 2026-12-02: "for them to store their own
 * library of pictures so we can use their pictures rather than ours"). The company's
 * reviewers add, describe and remove their photos; a Gershon team member sees a preview.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { GateScreen, ViewerBar, gateOf, type GateState, type Viewer } from "@/components/review/review-gate";
import { PictureLibrary, type LibPic, type LibraryApi } from "@/components/library/picture-library";

type Data = { client: string; logoUrl: string | null; agency: string; pictures: LibPic[]; viewer?: Viewer | null; canEdit: boolean };

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  try {
    const r = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
    const j = await r.json().catch(() => null);
    return j?.success ? { ok: true, data: j.data } : { ok: false, error: j?.error || `HTTP ${r.status}` };
  } catch {
    return { ok: false, error: "Network error — try again." };
  }
}

export function ReviewLibraryClient({ token }: { token: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [gate, setGate] = useState<GateState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const url = `/api/review/${token}/library`;

  const load = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: "no-store" });
      const j = await r.json();
      const g = j?.success ? null : gateOf(j);
      if (g) { setGate(g); setData(null); return; }
      if (j?.success) { setData(j.data); setErr(null); setGate(null); }
      else setErr(j?.error || "This link is not valid.");
    } catch { setErr("Could not load."); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  if (gate) return <GateScreen gate={gate} what="picture library" />;
  if (err && !data) return <div className="min-h-screen flex items-center justify-center px-4"><p className="text-gray-700">{err}</p></div>;
  if (!data) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-gray-400" /></div>;

  const api: LibraryApi = {
    add: async (body) => { const r = await call(url, { method: "POST", body: JSON.stringify(body) }); return { ...r, data: r.data as LibPic | undefined }; },
    edit: async (id, patch) => { const r = await call(url, { method: "PATCH", body: JSON.stringify({ id, ...patch }) }); return { ...r, data: r.data as LibPic | undefined }; },
    remove: (id) => call(url, { method: "DELETE", body: JSON.stringify({ id }) }),
  };

  return (
    <div className="min-h-screen bg-[#f5f6f8]">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 py-5 flex items-center gap-3">
          {data.logoUrl && <img src={data.logoUrl} alt="" className="w-10 h-10 rounded-md object-contain bg-white border border-gray-100" />}
          <div className="flex-1">
            <div className="text-xs text-gray-500">{data.agency} · {data.client}</div>
            <h1 className="text-2xl font-bold text-gray-900">Your picture library</h1>
          </div>
          <Link href={`/review/${token}`} className="text-sm text-blue-700 hover:underline">Posts to review</Link>
        </div>
        <div className="max-w-5xl mx-auto px-4 pb-3"><ViewerBar viewer={data.viewer} /></div>
      </header>
      <main className="max-w-5xl mx-auto px-4 py-6">
        <PictureLibrary who="client" canEdit={data.canEdit} pictures={data.pictures} api={api} onChange={(pictures) => setData({ ...data, pictures })} />
        <p className="text-[11px] text-gray-400 text-center mt-8">This private page is for {data.client} only. Every sign-in and change is recorded.</p>
      </main>
    </div>
  );
}
