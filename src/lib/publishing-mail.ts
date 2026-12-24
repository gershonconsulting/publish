/**
 * Every email the Publish platform sends — numbered, branded, with direct links.
 *
 * Olivier, 2026-10-26: "The title should be coming from publish.gershon.ai so
 * we know where it is coming from. Make sure that all emails do have a number
 * so we know which platform is being sent from. And make sure that we have
 * direct links to access the platform to go ahead and validate this content.
 * We have two types of emails: the one for clients and the one for internal."
 *
 * So, for every Publish email:
 *   - From:     "GC Publish · publish.gershon.ai" (internal), "Gershon Consulting · publish.gershon.ai" (clients)
 *               (v0.11.2 briefly used "GC " for clients too; reverted Nov 10)
 *               address publish@gershon.ai, replies go to social@gershonconsulting.com
 *   - Subject:  v0.34.1 Gershon.AI standard for ALL emails (pubSubject / clientSubject):
 *               "Publish by Gershon.AI - <Company> - <What> - <elements>". No [PUB-xxx] prefix any more;
 *               PUB = the Publish platform; 1xx = client emails, 2xx = internal (header/footer).
 *               (v0.16.1–v0.34.0 client format was "Publish by Gershon.AI - <Company (First name)> - <Month YYYY>".)
 *   - Body:     a header line and a footer naming publish.gershon.ai, the
 *               number and the audience, plus a direct link into the platform.
 *   - Links:    always https://publish.gershon.ai (never social.gershon.ai),
 *               opened on the right client (?client=) and post (?item=).
 *
 * This file is IDENTICAL in gershonconsulting/social and gershonconsulting/publish
 * (the Publishing code still runs from Social's scheduled jobs until the
 * cutover) — change both together. The catalogue is docs/PUBLISH-EMAILS.md.
 */

import { gaSubject } from "./ga-subject.js";

export const PUBLISH_HOST = "publish.gershon.ai";
export const PUBLISH_ORIGIN = `https://${PUBLISH_HOST}`;
export const PUBLISH_FROM_ADDRESS = "publish@gershon.ai"; // gershon.ai is the verified Resend domain
export const PUBLISH_REPLY_TO = "social@gershonconsulting.com";

export type MailAudience = "client" | "internal";

type MailDef = { no: string; audience: MailAudience; title: string };

/** The catalogue. Never reuse or renumber a code — add new ones at the end of their range. */
export const PUBLISH_MAILS = {
  // ── 1xx: to the client's reviewer ─────────────────────────────────────────
  REVIEW_ONE: { no: "PUB-101", audience: "client", title: "New post to review" },
  REVIEW_BATCH: { no: "PUB-102", audience: "client", title: "Batch of posts to review" },
  AUTOPILOT_MONTH: { no: "PUB-103", audience: "client", title: "Autopilot month to validate" },
  REVIEW_REMINDER: { no: "PUB-104", audience: "client", title: "Reminder: posts waiting for approval" },
  NEW_VERSION: { no: "PUB-105", audience: "client", title: "New version of your post" },
  TEAM_REPLY: { no: "PUB-106", audience: "client", title: "New reply on your post review" },
  // ── 2xx: to the Gershon team ──────────────────────────────────────────────
  INVENTORY: { no: "PUB-201", audience: "internal", title: "Content inventory (daily)" },
  READY_FOR_PUBLISHING: { no: "PUB-202", audience: "internal", title: "Validated — ready for publishing" },
  CLIENT_COMMENTED: { no: "PUB-203", audience: "internal", title: "Client commented on a post" },
  CLIENT_CHANGES: { no: "PUB-204", audience: "internal", title: "Client asked for changes" },
  POST_MISSED: { no: "PUB-205", audience: "internal", title: "Scheduled post did not go out" },
  POST_STUCK: { no: "PUB-206", audience: "internal", title: "Post may not have gone out" },
  POST_FAILED_BROWSER: { no: "PUB-207", audience: "internal", title: "Post failed to publish (Chrome extension)" },
  POST_FAILED_ACCOUNT: { no: "PUB-208", audience: "internal", title: "Post failed to publish (connected account)" },
  SIGNED_OUT: { no: "PUB-209", audience: "internal", title: "Network signed out — posts on hold" },
  AUTOPILOT_REWROTE: { no: "PUB-210", audience: "internal", title: "Autopilot rewrote posts from comments" },
  AUTOPILOT_SCHEDULE_FAILED: { no: "PUB-211", audience: "internal", title: "Autopilot could not schedule posts" },
  // v0.7.5 (Publish): ONE email per sweep run with every post that did not go out
  // and every network sign-out. In Publish it replaces PUB-205…209, which are no
  // longer sent on their own (kept here so the numbers are never reused).
  SWEEP_DIGEST: { no: "PUB-212", audience: "internal", title: "Posts that did not go out (digest)" },
  // v0.14.0: a person's own LinkedIn profile connection (client LinkedIn connect link) needs a new "Allow".
  // Goes to the team, who forward the link themselves (Olivier, 2026-11-09: "I will do the sending").
  LI_PERSONAL_EXPIRING: { no: "PUB-213", audience: "internal", title: "Personal LinkedIn connection expiring" },
  // v0.16.0: Knowledge validation (internal check, then the client) — a section needs
  // changes, or a level is complete. The review links themselves are never emailed by Publish.
  KB_VALIDATION: { no: "PUB-214", audience: "internal", title: "Knowledge validation update" },
  // v0.21.0: every Monday, which companies lack a direct LinkedIn / X connection — to report@gershonconsulting.com.
  CONN_WEEKLY: { no: "PUB-215", audience: "internal", title: "Weekly connections report" },
  // v0.22.0: semi-autopilot — the written month waits for the team's check before any client sees it.
  AUTOPILOT_TEAM_CHECK: { no: "PUB-216", audience: "internal", title: "Autopilot month to check before the client" },
  // v0.25.0: every Monday, status of every Publish feature (🔴 started / 🟠 pending validation / 🟢 done) — to social@gershonconsulting.com.
  FEATURE_WEEKLY: { no: "PUB-217", audience: "internal", title: "Weekly feature status" },
  // v0.34.0: someone signed in with LinkedIn on a client review link but is not one of the
  // company's reviewers — the team allows or refuses them in Review access.
  REVIEW_ACCESS: { no: "PUB-218", audience: "internal", title: "Review link access requested" },
  // v0.42.0: posts that just failed, at once, to social@gershonconsulting.com (Olivier 2026-12-23).
  POST_FAILED_NOW: { no: "PUB-219", audience: "internal", title: "Post failed to publish (immediate alert)" },
  // v0.43.0: a bug or change request about Publish itself, sent from Ask Claude (Olivier 2026-12-24).
  APP_REPORT: { no: "PUB-220", audience: "internal", title: "Bug or change request from Ask Claude" },
  // A validation email (1xx) that goes to the team because the company has no
  // reviewer is re-labelled internal at send time, keeping its number.
} as const satisfies Record<string, MailDef>;

export type PubMail = keyof typeof PUBLISH_MAILS;

/** A page of publish.gershon.ai, opened on a client and/or a post. */
export function publishLink(path = "/publishing", opts: { client?: string | null; item?: string | null } = {}): string {
  const u = new URL(path, PUBLISH_ORIGIN);
  if (opts.client) u.searchParams.set("client", opts.client);
  if (opts.item) u.searchParams.set("item", opts.item);
  return u.toString();
}

function escHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}

export function publishFrom(audience: MailAudience): string {
  const override = (process.env.PUBLISH_MAIL_FROM || "").trim();
  const address = override || PUBLISH_FROM_ADDRESS;
  const name = audience === "internal" ? `GC Publish · ${PUBLISH_HOST}` : `Gershon Consulting · ${PUBLISH_HOST}`; // Nov 10: clients get "Gershon Consulting · …" again (Olivier)
  return `"${name}" <${address}>`;
}

/** Olivier, 2026-11-23: subject now starts "Publish by Gershon.AI" (was "Gershon Consulting Publish"). */
export const CLIENT_SUBJECT_PREFIX = "Publish by Gershon.AI";

/**
 * v0.34.1 — Gershon.AI email subject standard (Olivier, approved "OK all" 2026-12-01),
 * for EVERY Publish email, client and internal:
 *   "Publish by Gershon.AI - <CLIENT> - <What the email is about> - <el1 · el2>"
 * CLIENT is a company, never a person (the person goes in the elements); "All clients"
 * for multi-client mail, "Gershon Consulting" for Gershon's own operations. Problems start
 * the elements with "⚠ ". No prefixes: the PUB-xxx number lives in the header/footer only.
 * Spec: gershonconsulting/radar supabase/functions/_shared/EMAIL_SUBJECT_STANDARD.md.
 */
export const PUBLISH_TOOL = "Publish";
export const ALL_CLIENTS = "All clients";
export const GERSHON_OPS = "Gershon Consulting";

export function pubSubject(client: string | null | undefined, what: string, elements: Array<string | null | undefined> = []): string {
  return gaSubject(PUBLISH_TOOL, (client || "").trim() || ALL_CLIENTS, what, elements);
}

/** A problem element: "⚠ 13 posts". */
export function warn(text: string): string {
  return `⚠ ${text.replace(/^⚠\s*/, "")}`;
}

/** "Dec 1" — the New York day, for subjects. */
export function nyShort(when: Date | number = Date.now()): string {
  return new Date(when).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function monthLabel(when: Date | string | null | undefined): string {
  return typeof when === "string" && when.trim()
    ? when.trim()
    : (when instanceof Date && !isNaN(when.getTime()) ? when : new Date()).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" });
}

/**
 * Subject of every email that goes to a client's validator (PUB-1xx).
 * v0.34.1 (subject standard): "Publish by Gershon.AI - Altavia - December 2026 posts for review - Alexandre · 6 posts".
 * The company alone is the CLIENT part (a trailing "(Name)" is dropped); the validator's first
 * name is the first element. The month is the month the posts are FOR (New York), not the send
 * month; `when` may be a ready-made label ("December 2026"). `more` = extra elements.
 */
export function clientSubject(
  company: string | null | undefined,
  reviewerName: string | null | undefined,
  when: Date | string | null | undefined = null,
  more: Array<string | null | undefined> = [],
): string {
  const name = (company || "").replace(/\s+/g, " ").trim().replace(/\s*\([^)]*\)\s*$/, "") || "Your company";
  const first = (reviewerName || "").trim().split(/\s+/)[0] || "";
  return pubSubject(name, `${monthLabel(when)} posts for review`, [first, ...more]);
}

/**
 * v0.23.2 — the posts themselves, in the client email (Olivier, 2026-11-23:
 * "No content in the email!" — PUB-102 only listed "10-12, 11-12…").
 * One block per post: the day it goes out (New York) and the full text.
 */
export type DigestPost = { title?: string | null; text: string; scheduledAt?: Date | null };

export function postsDigestHtml(posts: DigestPost[], maxChars = 1500): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  return posts
    .map((p, i) => {
      const day = p.scheduledAt && !isNaN(p.scheduledAt.getTime())
        ? p.scheduledAt.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" })
        : (p.title || "").trim() || `Post ${i + 1}`;
      const raw = (p.text || "").trim();
      const body = raw.length > maxChars ? `${raw.slice(0, maxChars).trimEnd()}…` : raw;
      return `<div style="margin:14px 0;padding:12px 14px;border:1px solid #eee;border-left:3px solid #FE1B04;border-radius:6px">
        <div style="font-size:13px;font-weight:bold;color:#d11200;margin-bottom:6px">${i + 1}. ${esc(day)}</div>
        <div style="white-space:pre-wrap;color:#222">${esc(body) || "<i>(no text)</i>"}</div></div>`;
    })
    .join("");
}

/**
 * Last line of defence for internal emails (PUB-2xx, and PUB-1xx routed to the team): a subject
 * already in the standard is kept; anything else gets the standard wrapper, without any old
 * "[PUB-xxx] " prefix (the number stays in the header/footer). Idempotent.
 */
export function internalSubject(mail: PubMail, subject: string, client?: string | null): string {
  const title = (subject || "").replace(/\s+/g, " ").trim().replace(/^\[PUB-\d+\]\s*/, "");
  if (title.startsWith(`${CLIENT_SUBJECT_PREFIX} - `)) return title;
  return standardOf(mail, title) ?? pubSubject(client, title || PUBLISH_MAILS[mail].title);
}

/**
 * Plain subjects still built in publishing.ts / autopilot.ts, mapped to the standard
 * (company out of the title into CLIENT, counts into the elements, ⚠ for problems).
 */
function standardOf(mail: PubMail, t: string): string | null {
  let m: RegExpMatchArray | null;
  if (mail === "READY_FOR_PUBLISHING" && (m = t.match(/^Ready for publishing: (\d+ posts?) validated(?: — (.+))?$/))) {
    const companies = (m[2] || "").split(", ").map((c) => c.trim()).filter((c) => c && c !== "—");
    return pubSubject(companies.length === 1 ? companies[0] : null, "Ready for publishing", [`${m[1]} validated`, ...(companies.length > 1 ? companies.slice(0, 4) : [])]);
  }
  if (mail === "AUTOPILOT_TEAM_CHECK" && (m = t.match(/^Autopilot: (.+) — (.+) to check before the client$/))) {
    return pubSubject(m[1], `Autopilot ${m[2]} posts to check before the client`);
  }
  if (mail === "AUTOPILOT_REWROTE" && (m = t.match(/^Autopilot rewrote (\d+ posts?) from your comments$/))) {
    return pubSubject(null, "Autopilot rewrote posts from comments", [m[1]]);
  }
  if (mail === "AUTOPILOT_SCHEDULE_FAILED") {
    return pubSubject(null, "Autopilot could not schedule approved posts", [warn("action needed")]);
  }
  return null;
}

/** @deprecated v0.34.1 — no more "[PUB-xxx]" in subjects; kept as an alias of internalSubject. */
export function numberedSubject(mail: PubMail, subject: string): string {
  return internalSubject(mail, subject);
}

/** Wraps a body in the Publish header + footer and the direct-link button. */
export function publishHtml(
  mail: PubMail,
  audience: MailAudience,
  html: string,
  cta?: { href: string; label: string } | null,
): string {
  const def = PUBLISH_MAILS[mail];
  const link = `<a href="${PUBLISH_ORIGIN}" style="color:#d11200;text-decoration:none;font-weight:bold">${PUBLISH_HOST}</a>`;
  const kind = audience === "internal" ? "Internal" : "Client";
  const header = `<div style="font-size:12px;color:#777;border-bottom:1px solid #eee;padding-bottom:6px;margin-bottom:14px">
      <b style="color:#111">Publish</b> · ${link} · Email <b style="color:#111">${def.no}</b> · ${kind}</div>`;
  const button = cta
    ? `<p style="margin:18px 0"><a href="${cta.href}" style="display:inline-block;background:#FE1B04;color:#fff;padding:11px 18px;border-radius:6px;text-decoration:none;font-weight:bold">${escHtml(cta.label)} →</a></p>
       <p style="font-size:12px;color:#777;margin-top:-8px">Direct link: <a href="${cta.href}" style="color:#555">${escHtml(cta.href)}</a></p>`
    : "";
  const footer = `<div style="font-size:11px;color:#999;border-top:1px solid #eee;padding-top:8px;margin-top:20px">
      ${def.no} · ${escHtml(def.title)} — sent by Publish (${link}) for Gershon Consulting.
      ${audience === "internal" ? `Internal email. <a href="${PUBLISH_ORIGIN}/publishing" style="color:#999">Open Publish</a>` : "Questions? Just reply to this email."}</div>`;
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111">${header}${html}${button}${footer}</div>`;
}
