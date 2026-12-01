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
 *   - Subject:  internal emails start with their number, e.g. "[PUB-201] Content inventory: …"
 *               PUB = the Publish platform; 1xx = client emails, 2xx = internal.
 *               v0.16.1: emails to the client carry no number in the subject — always
 *               "Publish by Gershon.AI - <Company (First name)> - <Month YYYY>"
 *               (clientSubject; was "Gershon Consulting Publish …" until v0.23.2); the number stays in the body header/footer.
 *   - Body:     a header line and a footer naming publish.gershon.ai, the
 *               number and the audience, plus a direct link into the platform.
 *   - Links:    always https://publish.gershon.ai (never social.gershon.ai),
 *               opened on the right client (?client=) and post (?item=).
 *
 * This file is IDENTICAL in gershonconsulting/social and gershonconsulting/publish
 * (the Publishing code still runs from Social's scheduled jobs until the
 * cutover) — change both together. The catalogue is docs/PUBLISH-EMAILS.md.
 */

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
 * Subject of every email that goes to a client's validator (PUB-1xx), v0.16.1.
 * v0.23.2: prefix changed to "Publish by Gershon.AI - <Company (First name)> - <Month YYYY>".
 * Olivier, 2026-11-10: "It should always be: Gershon Consulting Publish -
 * ClientCompanyName - Month to post", e.g.
 *   "Gershon Consulting Publish - Altavia (Alexandre) - November 2026".
 * The company is followed by the validator's first name in brackets when we
 * know it; the month is the month the posts are FOR (New York), not the send
 * month. `when` may be a ready-made label ("December 2026").
 */
export function clientSubject(company: string | null | undefined, reviewerName: string | null | undefined, when: Date | string | null | undefined = null): string {
  const name = (company || "").replace(/\s+/g, " ").trim() || "Your content";
  const first = (reviewerName || "").trim().split(/\s+/)[0] || "";
  const who = first && !name.toLowerCase().includes(`(${first.toLowerCase()})`) ? `${name} (${first})` : name;
  const month = typeof when === "string" && when.trim()
    ? when.trim()
    : (when instanceof Date && !isNaN(when.getTime()) ? when : new Date()).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" });
  return `${CLIENT_SUBJECT_PREFIX} - ${who} - ${month}`;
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
 * v0.33.1 — subject of every INTERNAL Publish email (social@, report@…), Olivier 2026-12-01:
 * "Subject should be Publish by Gershon AI ; Altavia ; Ready for publishing: 6 posts
 * validated for all emails from social". Format: "Publish by Gershon AI ; <Client> ; <What>".
 * The client name is moved out of the title; emails about no single client say "All clients".
 * Client emails keep clientSubject() ("Publish by Gershon.AI - <Company> - <Month>").
 */
export const INTERNAL_SUBJECT_PREFIX = "Publish by Gershon AI";

function escRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function internalSubject(mail: PubMail, subject: string, client?: string | null): string {
  let title = (subject || "").replace(/\s+/g, " ").trim().replace(/^\[PUB-\d+\]\s*/, "");
  if (title.startsWith(`${INTERNAL_SUBJECT_PREFIX} ; `)) return title;
  let who = (client || "").replace(/\s+/g, " ").trim();
  const cp = `${CLIENT_SUBJECT_PREFIX} - `;
  if (title.startsWith(cp)) {
    // A client validation email routed to the team (no validator set).
    const rest = title.slice(cp.length);
    const i = rest.lastIndexOf(" - ");
    const name = (i > 0 ? rest.slice(0, i) : rest).replace(/\s*\([^)]*\)\s*$/, "").trim();
    const month = i > 0 ? rest.slice(i + 3).trim() : "";
    if (!who && name && name !== "Your content") who = name;
    title = month ? `${PUBLISH_MAILS[mail].title} — ${month}` : PUBLISH_MAILS[mail].title;
  } else if (who) {
    const w = escRe(who);
    title = title
      .replace(new RegExp(`\\s+[—–-]\\s+${w}$`), "")
      .replace(new RegExp(`^${w}:\\s+`), "")
      .replace(new RegExp(`${w}\\s+[—–]\\s+`), "")
      .trim();
  }
  return `${INTERNAL_SUBJECT_PREFIX} ; ${who || "All clients"} ; ${title || PUBLISH_MAILS[mail].title}`;
}

export function numberedSubject(mail: PubMail, subject: string): string {
  const no = PUBLISH_MAILS[mail].no;
  return subject.startsWith(`[${no}]`) ? subject : `[${no}] ${subject}`;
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
