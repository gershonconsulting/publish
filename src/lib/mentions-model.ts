/**
 * v0.33.0 (Olivier, 2026-12-01): "@" mentions of company pages in the post
 * editor, LinkedIn first. Pure logic, no database.
 *
 * - The post text keeps a plain "@Page Name" (what the reviewer reads).
 * - The page picked from the suggestions is saved with the post
 *   (org_settings post_mentions:<contentId>) — name exactly as on LinkedIn + urn.
 * - When the post goes out, every "@Page Name" that has a saved page becomes a
 *   real LinkedIn tag (API: little-text mention; Chrome extension: typed and
 *   picked from LinkedIn's list). Anything else stays plain text — the editor
 *   says so before scheduling.
 */
import { parseLinkedInOrg } from "./company-tag";

export type PageMention = {
  /** The page name exactly as on LinkedIn — "@" + this is what the text carries. */
  name: string;
  /** urn:li:organization:N */
  urn: string;
  network: "LINKEDIN";
  /** linkedin.com/company/<vanity> — shown to tell similar names apart. */
  vanity?: string | null;
  logo?: string | null;
};

export type MentionCandidate = PageMention & { source: "client" | "used" | "connected" | "linkedin" | "learned" };

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function mentionRe(name: string, flags = "giu"): RegExp {
  return new RegExp(`@${reEsc(name.trim())}(?![\\p{L}\\p{N}_])`, flags);
}

/** One clean list: valid urn, a name, LinkedIn, no duplicate name (last wins). */
export function cleanMentions(list: unknown): PageMention[] {
  if (!Array.isArray(list)) return [];
  const byName = new Map<string, PageMention>();
  for (const raw of list) {
    const r = (raw || {}) as Record<string, unknown>;
    const name = String(r.name || "").replace(/\s+/g, " ").trim().slice(0, 120);
    const urn = parseLinkedInOrg(String(r.urn || ""));
    if (!name || !urn || name.startsWith("@")) continue;
    const vanity = r.vanity ? String(r.vanity).replace(/[^\w.-]/g, "").slice(0, 100) || null : null;
    const logo = typeof r.logo === "string" && /^https:\/\//.test(r.logo) ? r.logo.slice(0, 600) : null;
    byName.set(name.toLowerCase(), { name, urn, network: "LINKEDIN", vanity, logo });
  }
  return Array.from(byName.values()).slice(0, 30);
}

/** Only the mentions still written in the text. */
export function usedMentions(text: string, mentions: PageMention[]): PageMention[] {
  return mentions.filter((m) => mentionRe(m.name, "iu").test(text || ""));
}

/** "@word" tokens typed in the text (start of text or after a non-word char; e-mails ignored). */
export function typedAts(text: string): { at: number; word: string }[] {
  const out: { at: number; word: string }[] = [];
  for (const m of String(text || "").matchAll(/(^|[^\p{L}\p{N}_.@])@([\p{L}\p{N}_][\p{L}\p{N}_.&'-]*)/gu)) {
    out.push({ at: (m.index ?? 0) + m[1].length, word: m[2].replace(/[.'-]+$/, "") });
  }
  return out;
}

export type MentionReport = {
  /** Pages that will be real, clickable tags. */
  linked: PageMention[];
  /** "@…" written without picking a page — will appear as plain text on LinkedIn. */
  plain: string[];
};

/**
 * What will be a real tag on LinkedIn. `extra` = mentions known without a
 * pick (the company's own @tag when its page id is set).
 */
export function mentionReport(text: string, mentions: PageMention[], extra: PageMention[] = []): MentionReport {
  const all = [...mentions, ...extra].sort((a, b) => b.name.length - a.name.length);
  // Blank out every linked mention (longest first), then whatever "@…" is left is plain.
  let rest = String(text || "");
  const linked: PageMention[] = [];
  for (const m of all) {
    const re = mentionRe(m.name);
    if (re.test(rest)) {
      if (!linked.some((l) => l.urn === m.urn && l.name === m.name)) linked.push(m);
      rest = rest.replace(mentionRe(m.name), (s) => " ".repeat(s.length));
    }
  }
  const plain: string[] = [];
  for (const t of typedAts(rest)) if (t.word && !plain.some((p) => p.toLowerCase() === t.word.toLowerCase())) plain.push(t.word);
  return { linked, plain };
}

/** The "@query" being typed right before the caret, or null. Spaces allowed (page names have them). */
export function activeQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = String(text || "").slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && /[\p{L}\p{N}_.@]/u.test(before[at - 1])) return null; // e-mail / "a@b"
  const q = before.slice(at + 1);
  if (q.length > 60 || /[\n#@]/.test(q) || /\s{2,}/.test(q) || /^\s/.test(q)) return null;
  if (q.split(" ").length > 6) return null;
  return { start: at, query: q };
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const SOURCE_RANK: Record<MentionCandidate["source"], number> = { used: 0, client: 1, connected: 2, learned: 3, linkedin: 4 };

/** Candidates that match the typed letters, best first; one entry per page. */
export function rankCandidates(query: string, list: MentionCandidate[], max = 8): MentionCandidate[] {
  const q = norm(query);
  const urlV = vanityFromUrl(query);
  const urlId = pageIdFromUrl(query);
  const seen = new Set<string>();
  const scored: { c: MentionCandidate; s: number }[] = [];
  for (const c of list) {
    if (seen.has(c.urn)) continue;
    const n = norm(c.name);
    const v = norm(c.vanity || "");
    let s = -1;
    if (urlId) s = c.urn === `urn:li:organization:${urlId}` ? 5 : -1;
    else if (urlV) s = (c.vanity || "").toLowerCase() === urlV ? 5 : -1;
    else if (!q) s = 1;
    else if (n === q || v === q) s = 5;
    else if (n.startsWith(q)) s = 4;
    else if (n.split(" ").some((w) => w.startsWith(q))) s = 3;
    else if (v.startsWith(q.replace(/ /g, "-")) || v.startsWith(q.replace(/ /g, ""))) s = 2;
    else if (n.includes(q)) s = 1;
    if (s < 0) continue;
    seen.add(c.urn);
    scored.push({ c, s });
  }
  return scored
    .sort((a, b) => b.s - a.s || SOURCE_RANK[a.c.source] - SOURCE_RANK[b.c.source] || a.c.name.localeCompare(b.c.name))
    .slice(0, max)
    .map((x) => x.c);
}

/** linkedin.com/company/<vanity> → vanity; numeric ids are not vanities. */
export function vanityFromUrl(s: string): string | null {
  const m = String(s || "").match(/linkedin\.com\/(?:company|showcase)\/([^/?#\s]+)/i);
  if (!m) return null;
  const v = decodeURIComponent(m[1]);
  return /^\d+$/.test(v) ? null : v.toLowerCase();
}

/** v0.36.1: linkedin.com/company/<digits> → the page id (a numeric page address is the id itself). */
export function pageIdFromUrl(s: string): string | null {
  const m = String(s || "").match(/linkedin\.com\/(?:company|showcase)\/(\d{3,})(?:[/?#\s]|$)/i);
  return m ? m[1] : null;
}

/** v0.36.1: a page address pasted after @ (by name or by id). */
export function isPageUrl(s: string): boolean {
  return /linkedin\.com\/(?:company|showcase)\/[^/?#\s]+/i.test(String(s || ""));
}

/** Likely LinkedIn vanity names for what was typed ("Altavia North" → altavia-north, altavianorth). */
export function vanityGuesses(query: string): string[] {
  const fromUrl = vanityFromUrl(query);
  if (fromUrl) return [fromUrl];
  if (isPageUrl(query)) return []; // numeric page address: looked up by id, not by name
  const n = norm(query);
  if (n.length < 2) return [];
  const words = n.split(" ");
  return Array.from(new Set([words.join("-"), words.join(""), words[0]].filter((x) => x.length >= 2))).slice(0, 3);
}
