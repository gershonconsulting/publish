"use client";

/**
 * Client review portal (v4.37.0) — the CloudCampaign-style approval page.
 * The client sees each post as it will look on LinkedIn and X, comments,
 * asks for changes or approves. Nothing is published before they approve.
 */

import { useCallback, useEffect, useState } from "react";
import { Check, CheckCheck, ImagePlus, Loader2, MessageSquare, PencilLine } from "lucide-react";
import { prepareImage } from "@/components/publishing/shared";
import { thumbOf } from "@/components/library/picture-library";
import { ReviewBadge } from "@/components/publishing/shared";
import { CLIENT_MESSAGE } from "@/lib/review-thread";
import { approvableIds, lastSubmitted, latestBatch } from "@/lib/review-focus";
import { GateScreen, ViewerBar, gateOf, type GateState, type Viewer } from "@/components/review/review-gate";

type Comment = { id: string; authorName: string | null; authorRole: "team" | "client"; kind: string; body: string | null; version: number; createdAt: string };
type Item = {
  id: string; title: string | null; text: string; textX: string | null; platforms: string; status: string; scheduledAt: string | null;
  version: number; approvedAt: string | null; approvedBy: string | null; approvedVerified?: boolean; updatedAt: string; comments: Comment[];
  deliveries: { platform: string; status: string; postUrl: string | null; postedAt: string | null }[];
  media: { id: string; key: string; position: number; width: number | null; height: number | null }[];
  /** v0.27.0: pictures the client chooses from (one becomes the post's picture). */
  pictureChoices?: { id: string; width: number | null; height: number | null; url: string; label?: string | null }[];
};
type Data = { client: string; logoUrl: string | null; agency: string; approvalName?: string | null; items: Item[]; viewer?: Viewer | null; hasLibrary?: boolean };

/** Batch a post was sent in (v4.41.0): the latest "submitted" event's
 *  "batch:<name>", else "<Company> — <Month YYYY>" of its planned date. */
function batchOf(i: Item, client: string): string {
  const sub = latestBatch(i.comments);
  if (sub) return sub;
  const d = new Date(i.scheduledAt || i.updatedAt);
  return `${client} — ${d.toLocaleString("en-US", { month: "long", year: "numeric" })}`;
}
/** Client feedback on the current version → orange, none → red. */
function hasFeedback(i: Item): boolean {
  return i.comments.some((c) => c.authorRole === "client" && (c.kind === "comment" || c.kind === "changes_requested") && c.version === i.version);
}
function fmt(iso: string | null) {
  return iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
}

export function ReviewClient({ token, focusBatch = null, focusPost = null }: { token: string; focusBatch?: string | null; focusPost?: string | null }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [gate, setGate] = useState<GateState | null>(null);

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (focusPost) q.set("post", focusPost);
      else if (focusBatch) q.set("batch", focusBatch);
      const qs = q.toString();
      const r = await fetch(`/api/review/${token}${qs ? `?${qs}` : ""}`, { cache: "no-store" });
      const j = await r.json();
      // v4.59.0 audit: clear a stale error once a reload succeeds.
      // v0.34.0: LinkedIn sign-in and access check first.
      const g = j?.success ? null : gateOf(j);
      if (g) { setGate(g); setData(null); return; }
      if (j?.success) { setData(j.data); setErr(null); setGate(null); }
      else setErr(j?.error || "This review link is not valid.");
    } catch { setErr("Could not load."); }
  }, [token, focusBatch, focusPost]);

  useEffect(() => {
    void load();
    // v0.34.0: the old typed name is not used any more — the LinkedIn name is.
    try { localStorage.removeItem("review_name"); } catch {}
  }, [load]);

  // v4.59.0 audit: only replace the page when there is nothing to show yet;
  // a failed reload after approving becomes a small inline warning.
  if (gate) return <GateScreen gate={gate} what="content review" />;
  if (err && !data) return <Center><p className="text-gray-700">{err}</p></Center>;
  if (!data) return <Center><Loader2 className="animate-spin text-gray-400" /></Center>;

  // v0.28.0: the API already returns only the posts of this link (the email's batch / post,
  // or the waiting ones) — no "other posts" of the company, no published history.
  const shown = data.items;
  const canAct = !!data.viewer?.canAct;
  const waitingIds = canAct ? approvableIds(shown) : [];
  const groups = new Map<string, Item[]>();
  for (const i of shown) {
    const k = data.approvalName || batchOf(i, data.client);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(i);
  }
  const open = (l: Item[]) => l.some((i) => i.status === "IN_REVIEW" || i.status === "CHANGES_REQUESTED");
  // Open batches first, then the most recently sent one first (was: oldest batch on top).
  const ordered = Array.from(groups.entries()).sort((x, y) => Number(open(y[1])) - Number(open(x[1])) || lastSubmitted(y[1]) - lastSubmitted(x[1]));

  return (
    <div className="min-h-screen bg-[#f5f6f8]">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-3xl mx-auto px-4 py-5 flex items-center gap-3">
          {data.logoUrl && <img src={data.logoUrl} alt="" className="w-10 h-10 rounded-md object-contain bg-white border border-gray-100" />}
          <div className="flex-1">
            <div className="text-xs text-gray-500">{data.agency} · content review</div>
            <h1 className="text-2xl font-bold text-gray-900">{data.approvalName || "Content to approve"}</h1>
          </div>
          {/* v0.35.0: the company's own photos, used first for its posts. */}
          {data.hasLibrary && <a href={`/review/${token}/library`} className="text-sm text-blue-700 hover:underline whitespace-nowrap">Your picture library</a>}
        </div>
        <div className="max-w-3xl mx-auto px-4 pb-3"><ViewerBar viewer={data.viewer} /></div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-10">
        {err && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Couldn&apos;t refresh just now: {err} — what you see may be slightly out of date.
          </div>
        )}
        {waitingIds.length > 0 && <ApproveAll ids={waitingIds} versions={Object.fromEntries(shown.map((i) => [i.id, i.version]))} token={token} onDone={load} />}
        {ordered.length === 0 && (
          <p className="text-sm text-gray-500 bg-white border border-dashed border-gray-300 rounded-xl p-6 text-center">Nothing to review right now — thank you!</p>
        )}
        {ordered.map(([batch, list]) => (
          <section key={batch}>
            <div className="mb-4">
              <h2 className="text-lg font-semibold text-gray-900">{batch}</h2>
              <div className="text-sm text-gray-500">
                {list.length} item{list.length === 1 ? "" : "s"} · {list.filter((i) => ["APPROVED", "SCHEDULED", "PUBLISHED", "PARTIAL"].includes(i.status)).length} approved
                {open(list) && " · Please approve each post with the button under it."}
              </div>
            </div>
            <div className="space-y-4">
              {list.map((i) => (
                <Post key={i.id} i={i} token={token} onDone={load} canAct={canAct} actionable={canAct && i.status === "IN_REVIEW"} compact={!data.approvalName && !["IN_REVIEW", "CHANGES_REQUESTED"].includes(i.status)} />
              ))}
            </div>
          </section>
        ))}
        <p className="text-[11px] text-gray-400 text-center">This private page is for {data.client} only. Nothing is published before you approve it. Every sign-in and approval is recorded.</p>
      </main>
    </div>
  );
}

function ApproveAll({ ids, versions, token, onDone }: { ids: string[]; versions: Record<string, number>; token: string; onDone: () => void }) {
  const n = ids.length;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go() {
    if (!confirm(`Approve all ${n} post${n === 1 ? "" : "s"} waiting for your review?`)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/review/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "approve_all", ids, versions }) });
      const j = await r.json();
      if (j?.changed) onDone(); // show the new version
      if (!j?.success) throw new Error(j?.error || "Could not approve.");
      setMsg(j.note || "All approved — thank you.");
      onDone();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not approve."); }
    setBusy(false);
  }
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
      <div className="flex-1 text-sm text-gray-700"><b>{n}</b> post{n === 1 ? " is" : "s are"} waiting for your approval on this page.</div>
      <button disabled={busy} onClick={go} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-white bg-emerald-600 rounded-lg disabled:opacity-50">
        {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={16} />} Approve all ({n})
      </button>
      {msg && <span className="text-xs text-gray-600 w-full">{msg}</span>}
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen flex items-center justify-center bg-[#f5f6f8] px-4 text-center">{children}</div>;
}
function Post({ i, token, onDone, actionable, compact, canAct }: { i: Item; token: string; onDone: () => void; actionable?: boolean; compact?: boolean; canAct: boolean }) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const nets = i.platforms.split(",");

  const choices = i.pictureChoices || [];
  async function choosePicture(choiceId: string) {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/review/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contentId: i.id, action: "choose_picture", body: choiceId }) });
      const j = await r.json();
      if (!j?.success) throw new Error(j?.error || "Could not choose this picture.");
      setMsg("Picture chosen — you can approve the post now.");
      onDone();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not choose this picture."); }
    setBusy(false);
  }

  // v0.37.0: the client uploads their own new picture for the post (kept in their library).
  async function uploadPicture(file: File | undefined) {
    if (!file) return;
    setBusy(true); setMsg("Uploading your picture…");
    try {
      const p = await prepareImage(file);
      const thumbB64 = await thumbOf(p.preview).catch(() => "");
      const r = await fetch(`/api/review/${token}/picture/${i.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataB64: p.dataB64, mime: p.mime, thumbB64, width: p.width, height: p.height, name: file.name }),
      });
      const j = await r.json();
      if (!j?.success) throw new Error(j?.error || "Could not upload this picture.");
      setMsg("Your picture is now the picture of this post (and it is kept in your picture library). You can approve the post now.");
      onDone();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not upload this picture."); }
    setBusy(false);
  }

  async function send(action: "comment" | "request_changes" | "approve") {
    if (action !== "approve" && !body.trim()) { setMsg(action === "request_changes" ? "Tell us what to change." : "Write a comment first."); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/review/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contentId: i.id, action, body, versions: { [i.id]: i.version } }) });
      const j = await r.json();
      if (j?.changed) onDone(); // show the new version
      if (!j?.success) throw new Error(j?.error || "Could not send.");
      setBody("");
      // v0.31.0: comments are never turned into a new version automatically — our team revises.
      setMsg(
        action === "approve" ? "Approved — thank you."
          : action === "request_changes" ? "Sent — our team will update the post and send you the new version."
          : "Comment sent — our team will get back to you.",
      );
      onDone();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not send."); }
    setBusy(false);
  }

  // v0.16.2: the API only sends the external exchange (see lib/review-thread.ts).
  const thread = i.comments.filter((c) => c.kind !== "submitted");

  return (
    <article className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
        {i.title && <span className="text-sm font-medium text-gray-900">{i.title}</span>}
        <span className="text-[11px] text-gray-500 ml-auto">Version {i.version}{i.scheduledAt ? ` · planned ${fmt(i.scheduledAt)}` : ""}</span>
      </div>
      <div className={`p-4 grid gap-3 ${nets.length > 1 && !compact ? "md:grid-cols-2" : ""}`}>
        {nets.includes("LINKEDIN") && <Preview net="LinkedIn" color="#0A66C2" text={i.text} media={i.media} compact={compact} />}
        {nets.includes("TWITTER") && (!compact || !nets.includes("LINKEDIN")) && <Preview net="X" color="#000" text={i.textX?.trim() || i.text} media={i.media} compact={compact} />}
      </div>
      {canAct && (actionable || i.status === "CHANGES_REQUESTED") && (choices.length > 0 || !compact) && (
        <div className="px-4 pb-3">
          <div className={`rounded-lg p-3 ${choices.length ? "border-2 border-violet-200 bg-violet-50" : "border border-gray-200 bg-gray-50"}`}>
            {choices.length > 0 && (
              <>
                <div className="text-sm font-semibold text-gray-900 mb-1">Choose the picture for this post</div>
                <p className="text-[11px] text-gray-600 mb-2">Pick one of these {choices.length} — it will be published with the post. Or upload your own picture below. Then approve.</p>
                <div className="grid grid-cols-3 gap-2">
                  {choices.map((c, n) => (
                    <div key={c.id} className="flex flex-col">
                      <a href={c.url} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={c.url} alt={`Picture ${n + 1}`} className="w-full aspect-[4/3] object-cover rounded border border-gray-200 bg-white" />
                      </a>
                      {c.label && <div className="mt-1 text-[10px] text-gray-600 text-center">{c.label}</div>}
                      <button disabled={busy} onClick={() => choosePicture(c.id)} className="mt-1 text-xs px-2 py-1.5 rounded-lg bg-violet-700 text-white disabled:opacity-50">
                        Choose picture {n + 1}
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            <label className={`inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer ${choices.length ? "mt-3" : ""} ${busy ? "opacity-50 pointer-events-none" : ""} text-violet-800`}>
              <ImagePlus size={14} />
              {choices.length ? "Upload your own picture instead" : "Prefer another picture? Upload your own"}
              <input type="file" accept="image/jpeg,image/png,image/gif" className="hidden" disabled={busy}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void uploadPicture(f); }} />
            </label>
          </div>
        </div>
      )}
      {i.deliveries.some((d) => d.postUrl) && (
        <div className="px-4 pb-3 flex gap-3 text-xs">
          {i.deliveries.filter((d) => d.postUrl).map((d) => (
            <a key={d.platform} href={d.postUrl!} target="_blank" rel="noreferrer" className="underline text-gray-700">View on {d.platform === "TWITTER" ? "X" : "LinkedIn"}</a>
          ))}
        </div>
      )}
      <div className="px-4 pb-3">
        <ReviewBadge status={i.status} clientFeedback={hasFeedback(i)} big />
        {i.approvedAt && ["APPROVED", "SCHEDULED", "PUBLISHED", "PARTIAL"].includes(i.status) && (
          <div className="text-[11px] text-gray-500 text-center mt-1">Approved on {new Date(i.approvedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}{i.approvedBy ? ` by ${i.approvedBy}` : ""}{i.approvedVerified ? " · signed in with LinkedIn" : ""}</div>
        )}
      </div>
      {thread.length > 0 && (
        <div className="border-t border-gray-100 px-4 py-3">
          <div className="text-xs font-semibold text-gray-700 mb-2 inline-flex items-center gap-1"><MessageSquare size={12} /> Your exchange with us</div>
          <div className="space-y-2">
            {thread.map((c) => (
              <div key={c.id} className={`text-sm rounded-lg px-3 py-2 ${c.authorRole === "client" ? "bg-white border border-gray-200 ml-8" : "bg-violet-50 border border-violet-100 mr-8"}`}>
                <div className="text-[11px] text-gray-500 mb-0.5">
                  <strong className="text-gray-800">{c.authorRole === "client" ? (c.authorName || "You") : c.kind === CLIENT_MESSAGE ? (c.authorName || "Our team") : "Copywriter"}</strong> · v{c.version} · {fmt(c.createdAt)}
                  {c.kind === "changes_requested" && <span className="ml-1 text-orange-700">asked for changes</span>}
                  {c.kind === "approved" && <span className="ml-1 text-sky-700">approved</span>}
                  {c.kind === "revised" && <span className="ml-1 text-emerald-700">new version</span>}
                </div>
                {c.body && <div className="whitespace-pre-wrap text-gray-900">{c.body}</div>}
              </div>
            ))}
          </div>
          {/* v0.41.0: approved / published posts have no comment box below — the client can still answer here. */}
          {canAct && !actionable && i.status !== "CHANGES_REQUESTED" && (
            <div className="mt-3">
              <textarea aria-label="Your reply" value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder="Write a reply…" className="w-full text-sm border border-gray-300 rounded-lg p-2 bg-white" />
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <button disabled={busy || !body.trim()} onClick={() => send("comment")} className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg disabled:opacity-50">
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />} Reply
                </button>
                {msg && <span className="text-xs text-gray-600">{msg}</span>}
              </div>
            </div>
          )}
        </div>
      )}
      {/* v0.40.1: the team's preview shows where the client's Approve button is. */}
      {!canAct && i.status === "IN_REVIEW" && (
        <div className="border-t-2 border-gray-200 px-4 py-4 bg-gray-50 flex flex-wrap items-center gap-2">
          <button disabled className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-white bg-emerald-600 rounded-lg opacity-50">
            <Check size={14} /> Approve
          </button>
          <span className="text-[11px] text-gray-500">Preview — the client can press this button.</span>
        </div>
      )}
      {canAct && (actionable || i.status === "CHANGES_REQUESTED") && (
        <div className="border-t-2 border-gray-200 px-4 py-4 bg-gray-50">
            <>
              <label htmlFor={`c-${i.id}`} className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 mb-1">
                <MessageSquare size={14} /> {thread.length > 0 ? "Reply or comment on this post" : "Your comments on this post"}
              </label>
              <p className="text-[11px] text-gray-500 mb-2">Write what you would like changed — our team will update the post and send you the new version. Or approve the post as it is.</p>
              <textarea id={`c-${i.id}`} value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Type your comment here…" className="w-full text-sm border border-gray-300 rounded-lg p-2 bg-white" />
              <div className="flex flex-wrap items-center gap-2 mt-2">
                {actionable && (
                  <button disabled={busy || choices.length > 0} title={choices.length ? "Choose the picture first" : undefined} onClick={() => send("approve")} className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-white bg-emerald-600 rounded-lg disabled:opacity-50">
                    <Check size={14} /> Approve
                  </button>
                )}
                {actionable && (
                  <button disabled={busy} onClick={() => send("request_changes")} className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-orange-800 bg-orange-50 border border-orange-200 rounded-lg disabled:opacity-50">
                    <PencilLine size={14} /> Request changes
                  </button>
                )}
                <button disabled={busy} onClick={() => send("comment")} className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg disabled:opacity-50">
                  <MessageSquare size={14} /> {thread.length > 0 ? "Send reply" : "Comment only"}
                </button>
                {busy && <span className="inline-flex items-center gap-1 text-xs text-gray-500"><Loader2 size={14} className="animate-spin text-gray-400" /></span>}
                {msg && <span className="text-xs text-gray-600">{msg}</span>}
              </div>
            </>
        </div>
      )}
    </article>
  );
}

function Pictures({ media, compact }: { media: Item["media"]; compact?: boolean }) {
  if (!media?.length) return null;
  const shown = compact ? media.slice(0, 1) : media;
  return (
    <div className={`mt-2 grid gap-1 ${shown.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
      {shown.map((m) => (
        <a key={m.id} href={`/api/media/${m.id}?k=${m.key}`} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/media/${m.id}?k=${m.key}`}
            alt=""
            loading="lazy"
            className={`w-full rounded-md bg-gray-100 ${shown.length > 1 || compact ? "h-36 object-cover" : "max-h-96 object-contain"}`}
          />
        </a>
      ))}
    </div>
  );
}

function Preview({ net, color, text, media, compact }: { net: string; color: string; text: string; media: Item["media"]; compact?: boolean }) {
  return (
    <div className="border border-gray-200 rounded-lg p-3">
      <div className="flex items-center gap-1.5 mb-2">
        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded text-white" style={{ background: color }}>{net === "X" ? "𝕏" : "in"}</span>
        <span className="text-xs text-gray-500">{net} preview</span>
      </div>
      <p className={`text-sm text-gray-900 whitespace-pre-wrap break-words ${compact ? "line-clamp-3" : ""}`}>{text}</p>
      <Pictures media={media} compact={compact} />
    </div>
  );
}
