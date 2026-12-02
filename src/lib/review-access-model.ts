/**
 * v0.34.0 — who may open a review link, and the log of what they did (pure, tested
 * in tests/review-access.test.mts; database side in lib/review-access.ts).
 *
 * Olivier 2026-12-01: "Approved by Olivier when it is done by the user is confusing.
 * To access this page, the user should be logged in using his LinkedIn connect, we
 * should validate he has right to access and validate the page and the content and
 * KEEP a log of what was done. Connection, validation, etc."
 *
 * Before: the private link was the only access and the name was typed by hand (and
 * remembered by the browser), so a Gershon team member testing the link showed up as
 * the approver. Now:
 *   - every review page (posts /review/, knowledge /kb-review/) asks for "Sign in with
 *     LinkedIn" first; the name shown on approvals is the LinkedIn name;
 *   - a CLIENT link opens for the company's reviewers: the reviewer email set in
 *     Connections, anyone at that email's company domain (not gmail & co.), and the
 *     people the team allowed by hand. Anyone else gets "access requested" and the
 *     team is told (PUB-218);
 *   - a Gershon team member signed in to Publish sees a client link in PREVIEW only —
 *     approving for a client is done inside Publish, never on the client's page;
 *   - an INTERNAL knowledge link (ki_) is for the Gershon team only;
 *   - every sign-in, opening, refusal, request and action is logged per company.
 */

export type Identity = { sub: string; email: string | null; name: string | null; picture: string | null };
export type Rules = { emails: string[]; domains: string[]; subs: string[]; refused: string[] };
export type LinkLevel = "client" | "internal";

export type Decision =
  | { kind: "sign_in" }
  | { kind: "team"; name: string; canAct: boolean }
  | { kind: "client"; name: string; canAct: true; matched: "email" | "domain" | "person" }
  | { kind: "denied"; refused: boolean };

/** Personal mailboxes: sharing one of these domains says nothing about the company. */
export const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.fr", "live.com", "live.fr", "msn.com",
  "yahoo.com", "yahoo.fr", "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com",
  "gmx.com", "gmx.de", "gmx.fr", "web.de", "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "laposte.net", "yandex.com",
  "mail.com", "zoho.com", "fastmail.com", "hey.com", "videotron.ca", "sympatico.ca", "bell.net", "rogers.com", "shaw.ca",
]);

export function normEmail(e: string | null | undefined): string | null {
  const s = (e || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

export function domainOf(e: string | null | undefined): string | null {
  const s = normEmail(e);
  return s ? s.slice(s.lastIndexOf("@") + 1) : null;
}

export function normDomain(d: string | null | undefined): string | null {
  const s = (d || "").trim().toLowerCase().replace(/^@/, "").replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) && !FREE_MAIL.has(s) ? s : null;
}

const uniq = (a: Array<string | null>) => [...new Set(a.filter((x): x is string => !!x))];

export const EMPTY_RULES: Rules = { emails: [], domains: [], subs: [], refused: [] };

/** The company's reviewer emails (Connections) give their address and their company domain. */
export function rulesFrom(reviewerEmails: Array<string | null>, saved: Partial<Rules> = {}): Rules {
  const emails = uniq([...reviewerEmails.map(normEmail), ...(saved.emails || []).map(normEmail)]);
  const domains = uniq([...reviewerEmails.map((e) => normDomain(domainOf(e))), ...(saved.domains || []).map(normDomain)]);
  return { emails, domains, subs: uniq(saved.subs || []), refused: uniq(saved.refused || []) };
}

export function decide(
  who: Identity | null,
  team: { name: string } | null,
  level: LinkLevel,
  rules: Rules,
): Decision {
  // A Gershon team member signed in to Publish: preview of a client link, full use of an internal link.
  if (team) return { kind: "team", name: team.name || "Gershon team", canAct: level === "internal" };
  if (!who) return { kind: "sign_in" };
  if (level === "internal") return { kind: "denied", refused: false };
  if (rules.refused.includes(who.sub)) return { kind: "denied", refused: true };
  const name = (who.name || who.email || "LinkedIn member").slice(0, 80);
  if (rules.subs.includes(who.sub)) return { kind: "client", name, canAct: true, matched: "person" };
  const email = normEmail(who.email);
  if (email && rules.emails.includes(email)) return { kind: "client", name, canAct: true, matched: "email" };
  const d = domainOf(email);
  if (d && !FREE_MAIL.has(d) && rules.domains.includes(d)) return { kind: "client", name, canAct: true, matched: "domain" };
  return { kind: "denied", refused: false };
}

// ── The log ─────────────────────────────────────────────────────────────────────

export type LogEvent =
  | "signed_in" | "opened" | "access_requested" | "denied" | "preview"
  | "approved" | "approved_all" | "changes_requested" | "commented" | "picture_chosen" | "picture_uploaded"
  | "library_added" | "library_edited" | "library_removed"
  | "kb_correct" | "kb_changes" | "kb_edited"
  | "access_granted" | "access_refused" | "access_removed" | "signed_out";

export type LogEntry = {
  at: string;
  event: LogEvent;
  /** "Posts review" / "Knowledge review" / the approval link's name. */
  link: string;
  who: { name: string | null; email: string | null; sub: string | null; via: "linkedin" | "team" };
  /** Post ids (approve / changes / comment) or the knowledge section. */
  ids?: string[];
  detail?: string | null;
  ip?: string | null;
  country?: string | null;
};

export const LOG_MAX = 1000;
/** An "opened" by the same person on the same link is logged once per 30 minutes. */
export const OPEN_QUIET_MS = 30 * 60 * 1000;

export function shouldLog(log: LogEntry[], e: LogEntry): boolean {
  // A sign-in is logged once (its time is the time of the sign-in itself).
  if (e.event === "signed_in") return !log.some((x) => x.event === "signed_in" && x.at === e.at && x.who.sub === e.who.sub);
  if (e.event !== "opened" && e.event !== "preview" && e.event !== "denied") return true;
  const t = Date.parse(e.at);
  const key = e.who.sub || e.who.email || e.who.name;
  return !log.some((x) => x.event === e.event && x.link === e.link && (x.who.sub || x.who.email || x.who.name) === key && t - Date.parse(x.at) < OPEN_QUIET_MS);
}

/** Newest first, capped. */
export function appendLog(log: LogEntry[], e: LogEntry, max = LOG_MAX): LogEntry[] {
  if (!shouldLog(log, e)) return log;
  return [e, ...log].slice(0, max);
}

export function parseLog(raw: string | null | undefined): LogEntry[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x) => x && typeof x.at === "string" && typeof x.event === "string") : [];
  } catch {
    return [];
  }
}

/** Post ids approved by a LinkedIn-signed-in reviewer (shown as "verified with LinkedIn"). */
export function verifiedApprovals(log: LogEntry[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of log) {
    if ((e.event === "approved" || e.event === "approved_all") && e.who.via === "linkedin") {
      for (const id of e.ids || []) if (!out.has(id)) out.set(id, e.who.name || e.who.email || "");
    }
  }
  return out;
}

// ── Access requests ──────────────────────────────────────────────────────────────

export type AccessRequest = { sub: string; name: string | null; email: string | null; picture: string | null; at: string; link: string; path: string };
export type AccessState = Rules & { requests: AccessRequest[] };

export function parseAccess(raw: string | null | undefined): AccessState {
  try {
    const v = raw ? JSON.parse(raw) : {};
    const arr = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
    return {
      emails: arr(v.emails), domains: arr(v.domains), subs: arr(v.subs), refused: arr(v.refused),
      requests: Array.isArray(v.requests) ? v.requests.filter((r: AccessRequest) => r && typeof r.sub === "string").slice(0, 100) : [],
    };
  } catch {
    return { ...EMPTY_RULES, requests: [] };
  }
}

/** Returns the new state and whether this is a NEW request (the team is told only once). */
export function addRequest(s: AccessState, r: AccessRequest): { state: AccessState; isNew: boolean } {
  if (s.requests.some((x) => x.sub === r.sub) || s.subs.includes(r.sub) || s.refused.includes(r.sub)) return { state: s, isNew: false };
  return { state: { ...s, requests: [r, ...s.requests].slice(0, 100) }, isNew: true };
}

export function grant(s: AccessState, sub: string): AccessState {
  return { ...s, subs: uniq([...s.subs, sub]), refused: s.refused.filter((x) => x !== sub), requests: s.requests.filter((x) => x.sub !== sub) };
}

export function refuse(s: AccessState, sub: string): AccessState {
  return { ...s, refused: uniq([...s.refused, sub]), subs: s.subs.filter((x) => x !== sub), requests: s.requests.filter((x) => x.sub !== sub) };
}

export function removePerson(s: AccessState, sub: string): AccessState {
  return { ...s, subs: s.subs.filter((x) => x !== sub), refused: s.refused.filter((x) => x !== sub) };
}

/** Only same-site paths of a review page may be the place a sign-in returns to. */
export function safeNext(next: string | null | undefined): string | null {
  const s = (next || "").trim();
  // v0.35.0: also the client's picture library page, /review/<token>/library.
  return /^\/(review|kb-review)\/[A-Za-z0-9_]+(\/library)?(\?[A-Za-z0-9_=&%.\-+]*)?$/.test(s) ? s : null;
}
