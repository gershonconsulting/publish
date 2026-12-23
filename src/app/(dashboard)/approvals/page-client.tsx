"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, Pencil, Plus } from "lucide-react";
import { useSelectedClient } from "@/lib/selected-client";
import { ItemPanel } from "@/components/publishing/item-panel";
import type { ClientLite } from "@/components/publishing/shared";

type Approval = { token: string; name: string; clientId: string | null; scopeName: string; createdAt: string; updatedAt: string | null; count: number; approved: number; url: string };
type Item = { id: string; title: string | null; text: string; status: string; clientId: string | null; createdAt: string };
type Limits = { x: number; linkedin: number; images?: number; requireImage?: boolean };
type Selection = { items: Item[]; clients: ClientLite[]; workspace: string; limits: Limits; canWrite: boolean };
type Saved = { url: string; submitted: number; skipped: { id: string; title: string; reason: string }[]; edited: boolean };
const STATUS_LABELS: Record<string, string> = { DRAFT: "To do", IN_REVIEW: "Waiting for validation", CHANGES_REQUESTED: "Changes requested", APPROVED: "Approved" };
const statusLabel = (status: string) => STATUS_LABELS[status] || status.replaceAll("_", " ").toLowerCase();
const field = "border border-gray-300 rounded-md px-3 py-2 text-sm bg-white";
const button = "inline-flex items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50";

async function read(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...init });
  const json = await response.json();
  if (!response.ok || !json.success) throw new Error(json.error || "Could not load approvals.");
  return json.data;
}

export function ApprovalsClient() {
  const { clientId } = useSelectedClient();
  const [links, setLinks] = useState<Approval[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [created, setCreated] = useState<Saved | null>(null);
  const [revision, setRevision] = useState(0);
  // v0.40.1: shared posts the client can't approve yet, with the reason, per link.
  const [notReady, setNotReady] = useState<Record<string, Saved["skipped"]>>({});

  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    read(`/api/publishing/approvals?sync=1${clientId ? `&clientId=${encodeURIComponent(clientId)}` : ""}`)
      .then((d) => { if (active) { setLinks(d.links); setNotReady(d.notReady || {}); setCanWrite(d.canWrite); } })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [clientId, revision]);

  // v0.38.0: keep "X/Y posts approved" current while the page stays open (client approves on the link).
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      read(`/api/publishing/approvals${clientId ? `?clientId=${encodeURIComponent(clientId)}` : ""}`)
        .then((d) => { if (active) setLinks(d.links); }).catch(() => {});
    };
    const timer = setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [clientId]);

  return <main className="p-6 space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold text-gray-900">Approval links</h2>
      {canWrite && !creating && !editing && <button className={button} onClick={() => { setCreating(true); setCreated(null); }}><Plus size={16} />Create approval link</button>}
    </div>
    {(creating || editing) && <CreateApproval key={editing || clientId} editToken={editing} initialClient={clientId} onCancel={() => { setCreating(false); setEditing(null); }} onCreated={(saved) => { setCreated(saved); setCreating(false); setEditing(null); setRevision((v) => v + 1); }} />}
    {created && <div role="status" className="p-4 rounded-lg border border-emerald-200 bg-emerald-50 space-y-2">
      <p className="text-sm text-emerald-900">{created.edited ? "Approval link updated — same link as before." : "Approval link created. Share it with your client."}
        {created.submitted > 0 && ` ${created.submitted} post${created.submitted === 1 ? "" : "s"} moved to “Waiting for approval” — the client can approve them on the link.`}</p>
      {created.skipped.length > 0 && <div className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-md p-2">
        <p className="font-medium">{created.skipped.length} post{created.skipped.length === 1 ? " is" : "s are"} not ready, so the client can't approve {created.skipped.length === 1 ? "it" : "them"} yet:</p>
        <ul className="list-disc ml-5">{created.skipped.map((k) => <li key={k.id}>{k.title}: {k.reason}</li>)}</ul>
        <p className="text-xs mt-1">Fix them with “Edit” on the link, then save again.</p>
      </div>}
      <LinkActions url={created.url} />
    </div>}
    {error && <div role="alert" className="text-sm text-red-700">{error} <button className="underline" onClick={() => setRevision((v) => v + 1)}>Retry</button></div>}
    {loading ? <p className="text-sm text-gray-500">Loading approval links…</p> : !error && (links.length ? <>
      <div className="space-y-3 md:hidden">{links.map((a) => <article key={a.token} className="rounded-lg border bg-white p-4 space-y-3">
        <h3 className="font-medium text-gray-900 break-words">{a.name}</h3>
        <p className="text-sm text-gray-600 flex flex-wrap items-center gap-2">{a.scopeName} · <ApprovedCount approved={a.approved} total={a.count} /></p>
        <p className="text-xs text-gray-500">Created {new Date(a.createdAt).toLocaleString()}{a.updatedAt ? ` · edited ${new Date(a.updatedAt).toLocaleString()}` : ""}</p>
        <NotReadyPosts posts={notReady[a.token]} />
        <LinkActions url={a.url} onEdit={canWrite ? () => { setEditing(a.token); setCreating(false); setCreated(null); } : undefined} />
      </article>)}</div>
      <div className="hidden md:block overflow-x-auto border rounded-lg bg-white">
      <table className="w-full text-left text-sm">
        <thead className="bg-gray-50 text-gray-600"><tr>{["Request", "Client / workspace", "Created", "Approved", "Link"].map((label) => <th key={label} className="p-3 font-medium">{label}</th>)}</tr></thead>
        <tbody>{links.map((a) => <tr key={a.token} className="border-t align-top">
          <td className="p-3 font-medium text-gray-900">{a.name}<NotReadyPosts posts={notReady[a.token]} /></td><td className="p-3">{a.scopeName}</td>
          <td className="p-3 whitespace-nowrap">{new Date(a.createdAt).toLocaleString()}{a.updatedAt && <div className="text-xs text-gray-500">edited {new Date(a.updatedAt).toLocaleString()}</div>}</td><td className="p-3 whitespace-nowrap"><ApprovedCount approved={a.approved} total={a.count} /></td>
          <td className="p-3"><LinkActions url={a.url} onEdit={canWrite ? () => { setEditing(a.token); setCreating(false); setCreated(null); } : undefined} /></td>
        </tr>)}</tbody>
      </table>
    </div></> : <p className="text-sm text-gray-500 border border-dashed rounded-lg p-6 text-center">No approval links yet{clientId ? " for this client" : ""}.</p>)}
  </main>;
}

function ApprovedCount({ approved, total }: { approved: number; total: number }) {
  const done = total > 0 && approved === total;
  const tone = done ? "bg-emerald-50 text-emerald-800 border-emerald-200" : approved > 0 ? "bg-amber-50 text-amber-900 border-amber-200" : "bg-gray-50 text-gray-700 border-gray-200";
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`} title="Counted from each post's current status">
    {approved}/{total} post{total === 1 ? "" : "s"} approved</span>;
}

function NotReadyPosts({ posts }: { posts?: Saved["skipped"] }) {
  if (!posts?.length) return null;
  return <details className="mt-1 text-xs font-normal text-amber-900">
    <summary className="cursor-pointer">{posts.length} post{posts.length === 1 ? "" : "s"} still in draft — the client can't approve {posts.length === 1 ? "it" : "them"} yet</summary>
    <ul className="list-disc ml-5 mt-1">{posts.map((p) => <li key={p.id}>{p.title}: {p.reason}</li>)}</ul>
  </details>;
}

function LinkActions({ url, onEdit }: { url: string; onEdit?: () => void }) {
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(url); setMessage("Link copied"); setManual(false); }
    catch { setManual(true); setMessage("Select and copy this link:"); }
  }
  return <div className="flex flex-wrap items-center gap-2">
    <a href={url} target="_blank" rel="noopener noreferrer" className={button}><ExternalLink size={14} />Open link</a>
    <button className={button} onClick={copy}><Copy size={14} />Copy link</button>
    {onEdit && <button className={button} onClick={onEdit}><Pencil size={14} />Edit</button>}
    {message && <span role="status" className="text-xs text-gray-600">{message}</span>}
    {manual && <input aria-label="Approval link" readOnly value={url} onFocus={(e) => e.target.select()} className={`${field} w-full`} />}
  </div>;
}

function CreateApproval({ initialClient, editToken, onCancel, onCreated }: { initialClient: string; editToken: string | null; onCancel: () => void; onCreated: (saved: Saved) => void }) {
  const [scope, setScope] = useState(editToken ? "" : initialClient);
  const [openId, setOpenId] = useState<string | null>(null);
  const [ready, setReady] = useState(!editToken);
  const [name, setName] = useState("");
  const [data, setData] = useState<Selection | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  // v0.31.0: editing loads the saved name, scope and selection first (same link, same URL).
  useEffect(() => {
    if (!editToken) return;
    let active = true;
    read(`/api/publishing/approvals?token=${encodeURIComponent(editToken)}`)
      .then((d) => { if (active) { setName(d.name); setScope(d.clientId || ""); setSelected(new Set(d.ids)); setReady(true); } })
      .catch((e) => { if (active) { setError(e.message); setLoading(false); } });
    return () => { active = false; };
  }, [editToken]);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    setLoading(true); setError("");
    read(`/api/publishing/approvals?select=1${scope ? `&clientId=${encodeURIComponent(scope)}` : ""}`)
      .then((d) => { if (active) setData(d); })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [scope, revision, ready]);
  const clientName = useCallback((id: string | null) => data?.clients.find((c) => c.id === id)?.name || data?.workspace || "Workspace", [data]);
  const shown = (data?.items || []).filter((i) => (!status || status === i.status) && `${i.title || ""} ${i.text} ${clientName(i.clientId)}`.toLowerCase().includes(search.toLowerCase()));
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const result = editToken
        ? await read("/api/publishing/approvals", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: editToken, name, ids: [...selected] }) })
        : await read("/api/publishing/approvals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, clientId: scope || null, ids: [...selected] }) });
      onCreated({ url: result.url, submitted: result.submitted || 0, skipped: result.skipped || [], edited: !!editToken });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create the link."); setBusy(false); }
  }
  return <><form onSubmit={submit} className="rounded-lg border bg-white p-5 space-y-4">
    <h3 className="font-semibold text-gray-900">{editToken ? "Edit approval link" : "Create approval link"}</h3>
    <div className="grid gap-4 md:grid-cols-2">
      <label className="text-sm font-medium">Request name<input required maxLength={160} disabled={busy} value={name} onChange={(e) => setName(e.target.value)} placeholder="Amphasys – Publications de décembre" className={`${field} block mt-1 w-full`} /></label>
      <label className="text-sm font-medium">Client / workspace<select disabled={busy || loading || !!editToken} value={scope} onChange={(e) => { setScope(e.target.value); setSelected(new Set()); setStatus(""); }} className={`${field} block mt-1 w-full`}>
        <option value="">{data?.workspace || "Workspace"} — all content</option>
        {data?.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
    </div>
    <p className="text-sm text-gray-500">Choose posts in any status. Posts not yet sent (“To do”, “Changes requested”) go straight to “Waiting for approval”, so the client can approve them on the link — no email is sent. Approved and published posts keep their status. Use “Edit post” to change a post’s text or picture.</p>
    <div className="flex flex-wrap gap-3">
      <input aria-label="Search content" placeholder="Search content…" value={search} onChange={(e) => setSearch(e.target.value)} className={`${field} flex-1`} />
      <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className={field}>
        <option value="">All statuses</option>
        {[...new Set(data?.items.map((i) => i.status))].sort().map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
      </select>
    </div>
    <p className="text-sm text-gray-600" aria-live="polite">{selected.size} selected · {shown.length} shown{selected.size > 0 && " · selections are kept when filtering"}</p>
    <div className="max-h-96 overflow-y-auto rounded-md border divide-y">
      {loading ? <p className="p-4 text-sm text-gray-500">Loading content…</p> : shown.length ? shown.map((i) => <div key={i.id} className="flex gap-2 items-start hover:bg-gray-50"><label className="flex flex-1 min-w-0 gap-3 p-3 cursor-pointer">
        <input type="checkbox" className="mt-1" disabled={busy} checked={selected.has(i.id)} onChange={(e) => setSelected((prev) => { const next = new Set(prev); if (e.target.checked) next.add(i.id); else next.delete(i.id); return next; })} />
        <div className="min-w-0 flex-1"><div className="font-medium text-sm text-gray-900">{i.title || i.text.slice(0, 90) || "Untitled post"}</div>
          <p className="text-sm text-gray-500 line-clamp-2 whitespace-pre-wrap">{i.text}</p>
          <p className="text-xs text-gray-500 mt-1">{clientName(i.clientId)} · {statusLabel(i.status)} · {new Date(i.createdAt).toLocaleDateString()}</p>
        </div>
      </label>
      <button type="button" disabled={busy} onClick={() => setOpenId(i.id)} className={`${button} m-3 shrink-0 !py-1 text-xs`}><Pencil size={12} />Edit post</button>
      </div>) : <p className="p-4 text-sm text-gray-500">No matching content.</p>}
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error} {!data && <button type="button" className="underline" onClick={() => setRevision((v) => v + 1)}>Retry</button>}</p>}
    {selected.size > 2000 && <p className="text-sm text-red-700">Choose up to 2,000 posts per link.</p>}
    <div className="flex gap-2">
      <button type="submit" disabled={busy || loading || !data || !name.trim() || !selected.size || selected.size > 2000} className={`${button} !bg-gray-900 text-white hover:!bg-gray-800`}>{busy ? (editToken ? "Saving…" : "Creating…") : editToken ? `Save changes (${selected.size})` : `Create link (${selected.size})`}</button>
      <button type="button" disabled={busy} onClick={onCancel} className={button}>Cancel</button>
    </div>
  </form>
  {/* Outside the form: the editor's own buttons must never submit the link. */}
  {openId && data && <ItemPanel id={openId} clients={data.clients} limits={data.limits} canWrite={data.canWrite} onClose={() => setOpenId(null)} onChanged={() => setRevision((v) => v + 1)} />}
  </>;
}
