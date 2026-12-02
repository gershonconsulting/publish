"use client";
/**
 * v0.35.0 — a client's picture library (Olivier 2026-12-02: "for them to store their own
 * library of pictures so we can use their pictures rather than ours … we pick and choose
 * from the content which one is the most appropriate").
 *
 * Used twice with the same look: by the Gershon team (Publish → Picture library) and by
 * the client's reviewers on their review link (/review/<token>/library). Pictures are
 * resized in the browser (≤ 2048 px JPEG) with a small thumbnail, then sent one by one.
 */
import { useMemo, useState } from "react";
import { ImagePlus, Loader2, Search, Trash2 } from "lucide-react";
import { prepareImage } from "@/components/publishing/shared";

export type LibPic = {
  id: string; name: string; description: string; tags: string[]; autoDescribed: boolean;
  width: number | null; height: number | null; by: string; byClient: boolean; at: string; uses: number;
  url: string; thumb: string;
};

export type LibraryApi = {
  add: (body: Record<string, unknown>) => Promise<{ ok: boolean; data?: LibPic; error?: string }>;
  edit: (id: string, patch: { name: string; description: string; tags: string }) => Promise<{ ok: boolean; data?: LibPic; error?: string }>;
  remove: (id: string) => Promise<{ ok: boolean; error?: string }>;
};

/** A ≤ 480 px JPEG of the picture: grids, option cards and Workers AI's description. */
export async function thumbOf(src: string): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const s = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * s));
  c.height = Math.max(1, Math.round(img.naturalHeight * s));
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8).replace(/^data:[^,]+,/, "");
}

export function PictureLibrary({ pictures, canEdit, api, onChange, who }: {
  pictures: LibPic[]; canEdit: boolean; api: LibraryApi; onChange: (list: LibPic[]) => void; who: "team" | "client";
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [words, setWords] = useState("");
  const [q, setQ] = useState("");

  async function addFiles(files: File[]) {
    const list = files.filter((f) => f.type.startsWith("image/"));
    if (!list.length) return;
    setErrors([]);
    let cur = pictures;
    const errs: string[] = [];
    for (let i = 0; i < list.length; i++) {
      setBusy(`Adding ${i + 1} of ${list.length}…`);
      try {
        const p = await prepareImage(list[i]);
        const thumbB64 = await thumbOf(p.preview).catch(() => "");
        const r = await api.add({ dataB64: p.dataB64, mime: p.mime, thumbB64, name: list[i].name, width: p.width, height: p.height, tags: words });
        if (r.ok && r.data) {
          cur = [r.data, ...cur];
          onChange(cur);
        } else errs.push(`${list[i].name}: ${r.error || "not added"}`);
      } catch (e) {
        errs.push(`${list[i].name}: ${e instanceof Error ? e.message : "not added"}`);
      }
    }
    setErrors(errs);
    setBusy(null);
  }

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return pictures;
    return pictures.filter((p) => `${p.name} ${p.description} ${p.tags.join(" ")}`.toLowerCase().includes(t));
  }, [pictures, q]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
        {who === "client"
          ? "Add your own photos here: your team, offices, products, events. We use them for your posts instead of stock or AI pictures, and pick the one that fits each post best. A few words on each photo (what it shows) help us pick the right one."
          : "The client's own pictures are used first for its posts: the 3 picture options and Autopilot pick the best fit from here (post words vs each picture's words) before any stock photo or AI picture. Pictures with no words get a description from Workers AI."}
      </div>

      {canEdit && (
        <div className="rounded-xl border-2 border-dashed border-gray-300 bg-white p-4"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); if (!busy) void addFiles(Array.from(e.dataTransfer.files || [])); }}>
          <div className="flex flex-wrap items-center gap-3">
            <label className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-white ${busy ? "bg-gray-400" : "bg-gray-900 cursor-pointer hover:bg-gray-700"}`}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />}
              {busy || "Add pictures"}
              <input type="file" multiple accept="image/jpeg,image/png,image/gif,image/webp,image/heic" disabled={!!busy} className="hidden"
                onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ""; void addFiles(f); }} />
            </label>
            <span className="text-xs text-gray-500">or drop them here · JPEG, PNG, GIF · several at once</span>
          </div>
          <input value={words} onChange={(e) => setWords(e.target.value)} disabled={!!busy}
            placeholder="Optional: words for the pictures you add now, e.g. team, office, Paris"
            className="mt-3 w-full text-sm border border-gray-300 rounded-md px-2 py-1.5" />
          {errors.length > 0 && <ul className="mt-2 text-xs text-red-600 space-y-0.5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
      )}

      <div className="flex items-center gap-2">
        <div className="text-sm text-gray-600">{pictures.length} picture{pictures.length === 1 ? "" : "s"}</div>
        {pictures.length > 6 && (
          <div className="ml-auto flex items-center gap-1 border border-gray-300 rounded-md px-2 py-1 bg-white">
            <Search size={14} className="text-gray-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a picture" className="text-sm outline-none" />
          </div>
        )}
      </div>

      {pictures.length === 0 && (
        <p className="text-sm text-gray-500 bg-white border border-dashed border-gray-300 rounded-xl p-6 text-center">No picture yet.</p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {shown.map((p) => <Card key={p.id} p={p} canEdit={canEdit} api={api}
          onSaved={(n) => onChange(pictures.map((x) => (x.id === n.id ? n : x)))}
          onRemoved={() => onChange(pictures.filter((x) => x.id !== p.id))} />)}
      </div>
    </div>
  );
}

function Card({ p, canEdit, api, onSaved, onRemoved }: { p: LibPic; canEdit: boolean; api: LibraryApi; onSaved: (p: LibPic) => void; onRemoved: () => void }) {
  const [name, setName] = useState(p.name);
  const [description, setDescription] = useState(p.description);
  const [tags, setTags] = useState(p.tags.join(", "));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const dirty = name !== p.name || description !== p.description || tags !== p.tags.join(", ");

  async function save() {
    setBusy(true);
    setMsg(null);
    const r = await api.edit(p.id, { name, description, tags });
    setBusy(false);
    if (r.ok && r.data) { onSaved(r.data); setTags(r.data.tags.join(", ")); setMsg("Saved"); }
    else setMsg(r.error || "Not saved");
  }
  async function remove() {
    if (!window.confirm("Remove this picture from the library? Posts that already use it keep it.")) return;
    setBusy(true);
    const r = await api.remove(p.id);
    setBusy(false);
    if (r.ok) onRemoved();
    else setMsg(r.error || "Not removed");
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col">
      <a href={p.url} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.thumb} alt={p.description || p.name} className="w-full aspect-[4/3] object-cover bg-gray-100" loading="lazy" />
      </a>
      <div className="p-3 space-y-2 text-sm flex-1 flex flex-col">
        {canEdit ? (
          <>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className="w-full border border-gray-300 rounded px-2 py-1" />
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="What it shows" className="w-full border border-gray-300 rounded px-2 py-1 text-xs" />
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Words, e.g. team, office, retail" className="w-full border border-gray-300 rounded px-2 py-1 text-xs" />
          </>
        ) : (
          <>
            <div className="font-medium text-gray-900">{p.name || "Untitled"}</div>
            {p.description && <div className="text-xs text-gray-600">{p.description}</div>}
            {p.tags.length > 0 && <div className="text-xs text-gray-500">{p.tags.join(" · ")}</div>}
          </>
        )}
        {p.autoDescribed && description === p.description && <div className="text-[11px] text-amber-700">Described automatically. Correct it if it is wrong.</div>}
        <div className="text-[11px] text-gray-400 mt-auto">
          Added by {p.by || "?"} · {new Date(p.at).toLocaleDateString()} · used in {p.uses} post{p.uses === 1 ? "" : "s"}
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy || !dirty} onClick={save} className="text-xs px-2 py-1 rounded bg-gray-900 text-white disabled:opacity-30">Save</button>
            <button type="button" disabled={busy} onClick={remove} className="ml-auto inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-gray-300 text-gray-600 hover:text-red-700">
              <Trash2 size={12} /> Remove
            </button>
            {msg && <span className="text-[11px] text-gray-500">{msg}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
