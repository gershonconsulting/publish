"use client";
/**
 * Publish → Picture library (v0.35.0). With a company picked in the menu: its library
 * (add, describe, remove) and the link its reviewers use to add their own pictures.
 * Without: every company with its picture count.
 */
import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { useSelectedClient } from "@/lib/selected-client";
import { PictureLibrary, type LibPic, type LibraryApi } from "@/components/library/picture-library";

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  try {
    const r = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
    const j = await r.json().catch(() => null);
    return j?.success ? { ok: true, data: j.data } : { ok: false, error: j?.error || `HTTP ${r.status}` };
  } catch {
    return { ok: false, error: "Network error — try again." };
  }
}

export function PictureLibraryTeam() {
  const { clientId, setClientId, clients } = useSelectedClient();
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [lib, setLib] = useState<{ scope: string; company: string; clientLink: string | null; pictures: LibPic[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setErr(null);
    setLib(null);
    if (!clientId) {
      const r = await call("/api/publishing/library");
      if (r.ok) setCounts((r.data as { counts: Record<string, number> }).counts);
      else setErr(r.error || "Could not load.");
      return;
    }
    const r = await call(`/api/publishing/library?client=${encodeURIComponent(clientId)}`);
    if (r.ok) setLib(r.data as typeof lib);
    else setErr(r.error || "Could not load.");
  }, [clientId]);
  useEffect(() => { void load(); }, [load]);

  if (err) return <p className="text-sm text-red-600">{err}</p>;

  if (!clientId) {
    if (!counts || !clients) return <Loader2 className="animate-spin text-gray-400" />;
    return (
      <div className="space-y-2">
        <p className="text-sm text-gray-600">Pick a company to see and add its pictures.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {clients.map((c) => (
            <button key={c.id} type="button" onClick={() => setClientId(c.id)}
              className="flex items-center justify-between rounded-lg border border-gray-200 bg-white px-3 py-2 text-left text-sm hover:border-gray-400">
              <span className="font-medium text-gray-900 truncate">{c.name}</span>
              <span className={`text-xs ${counts[c.id] ? "text-emerald-700" : "text-amber-700"}`}>{counts[c.id] ? `${counts[c.id]} pictures` : "no picture yet"}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (!lib) return <Loader2 className="animate-spin text-gray-400" />;
  const scope = lib.scope;
  const api: LibraryApi = {
    add: async (body) => { const r = await call("/api/publishing/library", { method: "POST", body: JSON.stringify({ ...body, client: scope }) }); return { ...r, data: r.data as LibPic | undefined }; },
    edit: async (id, patch) => { const r = await call(`/api/publishing/library/${scope}/${id}`, { method: "PATCH", body: JSON.stringify(patch) }); return { ...r, data: r.data as LibPic | undefined }; },
    remove: (id) => call(`/api/publishing/library/${scope}/${id}`, { method: "DELETE" }),
  };
  return (
    <div className="space-y-4">
      {lib.clientLink && (
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm">
          <div className="text-gray-700">
            {lib.company}&apos;s reviewers add their own pictures here (LinkedIn sign-in, same people as the review link):
          </div>
          <div className="mt-1 flex items-center gap-2">
            <code className="text-xs bg-gray-50 border border-gray-200 rounded px-2 py-1 truncate">{lib.clientLink}</code>
            <button type="button" onClick={() => { void navigator.clipboard.writeText(lib.clientLink!); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
              className="inline-flex items-center gap-1 text-xs px-2 py-1 border border-gray-300 rounded-md"><Copy size={12} /> {copied ? "Copied" : "Copy link"}</button>
          </div>
        </div>
      )}
      <PictureLibrary who="team" canEdit pictures={lib.pictures} api={api} onChange={(pictures) => setLib({ ...lib, pictures })} />
    </div>
  );
}
