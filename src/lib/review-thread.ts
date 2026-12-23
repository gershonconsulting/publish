/**
 * v0.16.2 — internal vs external exchanges on a post.
 * Olivier (2026-11-10): "We have internal exchanges about the post and
 * external exchanges with the client. He should not see the internal."
 *
 * External (shown on the client review page):
 *  - the client's own comment / changes_requested / approved events,
 *  - a "revised" event (new version) written in answer to a CLIENT comment,
 *  - v0.41.0: a team message explicitly addressed to the client (CLIENT_MESSAGE).
 * Internal (never sent to the review page): team notes, revisions made from
 * a team comment, edits, previous versions, anything else.
 * "submitted" events are kept only for their batch name (page grouping) and
 * flagged so the page never lists them as messages.
 */
export type ThreadEvent = {
  id: string; authorName: string | null; authorRole: string; kind: string;
  body: string | null; version: number; createdAt: Date | string;
};

/**
 * v0.41.0 (Aina 2026-12-23): a team comment meant for the client has its own kind, so the
 * client page can show it while plain "comment" events by the team stay internal. Older
 * comments never said who they were for: the team shares them one by one ("Show to client").
 */
export const CLIENT_MESSAGE = "client_message";
export type Audience = "client" | "internal";

/** Anything but an explicit "client" is internal — a note never reaches the client by default. */
export function audienceOf(x: unknown): Audience {
  return x === "client" ? "client" : "internal";
}
export function kindFor(a: Audience): string {
  return a === "client" ? CLIENT_MESSAGE : "comment";
}

/** Names used by the system for its own notes ("Moved from the weekend…"). */
const SYSTEM_AUTHORS = new Set(["Publishing", "Publish", "Autopilot", "Intelligence"]);

/** May the team switch this comment between internal and client-visible? */
export function canSwitchAudience(e: Pick<ThreadEvent, "kind" | "authorRole" | "authorName">): boolean {
  if (e.authorRole !== "team") return false;
  if (e.kind === CLIENT_MESSAGE) return true;
  return e.kind === "comment" && !!e.authorName && !SYSTEM_AUTHORS.has(e.authorName);
}

const ASKS = new Set(["comment", "changes_requested"]);

export function clientVisibleEvents<T extends ThreadEvent>(events: T[]): T[] {
  const sorted = [...events].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  const out: T[] = [];
  let lastAskByClient = false;
  for (const e of sorted) {
    if (e.kind === "submitted") {
      out.push({ ...e, authorName: null, body: e.body && e.body.startsWith("batch:") ? e.body : null });
      continue;
    }
    if (e.kind === CLIENT_MESSAGE) { out.push(e); continue; }
    if (ASKS.has(e.kind)) {
      lastAskByClient = e.authorRole === "client";
      if (lastAskByClient) out.push(e);
      continue;
    }
    if (e.kind === "approved" && e.authorRole === "client") { out.push(e); continue; }
    if (e.kind === "revised" && lastAskByClient) {
      out.push(e);
      lastAskByClient = false;
    }
  }
  return out;
}
