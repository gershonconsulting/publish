/**
 * v0.42.0 — PUB-219: a post that turns "Failed" is emailed to social@ right away
 * (Olivier 2026-12-23: "une alerte par e-mail automatique à destination de social@
 * dès qu'un post passe en statut failed, afin qu'elle puisse rectifier le tir dans les temps").
 *
 * Until now failures were only in PUB-212, sent at most once per New York day from
 * 10:00: a post failing at 11:30 was reported the next morning.
 *
 * - "Failed" on a post covers four cases: the extension gave up, a connected account
 *   refused it, the browser never reported back, or nothing could publish it in time (MISSED).
 * - Everything new in one sweep is ONE email; what fails within ALERT_GAP_MS of the last
 *   alert waits for the next one, so a bad morning is not one email a minute.
 * - Each post is alerted once per run (alert-dedupe.ts ledger); again after a Retry that fails.
 * - PUB-212 keeps the sign-outs, and is the safety net for a post whose alert could not be
 *   sent for FALLBACK_AFTER_MS.
 *
 * Pure functions + the AlertStore interface (tests/failure-alert.test.mts).
 */
import type { AlertStore } from "@/lib/alert-dedupe"; // type-only: erased at runtime
import { sortEntries, type DigestEntry, type DigestKind } from "./sweep-digest";
import { plural, pubSubject, warn } from "./publishing-mail";

/** The address Olivier asked for; the workspace alert address, when different, gets a copy. */
export const FAILURE_ALERT_TO = "social@gershonconsulting.com";
export const ALERT_GAP_MS = 10 * 60 * 1000;
export const FALLBACK_AFTER_MS = 30 * 60 * 1000;
export const LAST_ALERT_KEY = "pub219_last_sent";
const MAX_POSTS = 40;

export type FailureEntry = DigestEntry & {
  /** The post may be on the network already: check before retrying. */
  unclear?: boolean;
};

export function failureRecipients(teamEmail: string | null | undefined): string[] {
  const team = (teamEmail || "").trim();
  return team && team.toLowerCase() !== FAILURE_ALERT_TO ? [FAILURE_ALERT_TO, team] : [FAILURE_ALERT_TO];
}

/** True when an alert may go out now (none in the last ALERT_GAP_MS). */
export function alertDue(lastSentMs: number | null, now: number): boolean {
  return lastSentMs == null || !Number.isFinite(lastSentMs) || now < lastSentMs || now - lastSentMs >= ALERT_GAP_MS;
}

export async function lastAlertAt(store: AlertStore): Promise<number | null> {
  try {
    const v = await store.get(LAST_ALERT_KEY);
    return v ? Number(v) : null;
  } catch {
    return null; // cannot tell: send rather than go silent
  }
}

export async function saveAlertAt(store: AlertStore, now: number): Promise<void> {
  try { await store.set(LAST_ALERT_KEY, String(now)); } catch { /* worst case: the next one is not grouped */ }
}

/** True when a failure went unreported for so long that the daily PUB-212 must carry it. */
export function needsFallback(failedAtMs: number | null | undefined, now: number): boolean {
  return failedAtMs != null && now - failedAtMs >= FALLBACK_AFTER_MS;
}

/** linked-publish.ts and the 20-minute claim timeout both say "Check the network" / "may have gone out". */
export function isUnclear(kind: DigestKind, reason: string | null | undefined): boolean {
  return kind === "stuck" || /check the network before retrying|may have gone out/i.test(reason || "");
}

export function whatToDo(e: Pick<FailureEntry, "kind" | "unclear" | "network">): string {
  if (e.unclear) return `Look on ${e.network} first. If the post is there, open it in Publish and press "It went out"; if not, press "Retry failed networks now".`;
  if (e.kind === "missed") return `The post is not on ${e.network}. Turn on the Chrome that publishes for this company and check it is signed in to ${e.network}, then press "Retry failed networks now".`;
  return `The post is not on ${e.network}. Fix the reason above, then press "Retry failed networks now".`;
}

/** "Publish by Gershon.AI - Altavia - Post failed to publish - ⚠ LinkedIn". */
export function failureSubject(entries: FailureEntry[]): string {
  const companies = [...new Set(entries.map((e) => e.company).filter((c) => c && c !== "—"))];
  const nets = [...new Set(entries.map((e) => e.network))].sort().join(" + ");
  const one = entries.length === 1;
  return pubSubject(companies.length === 1 ? companies[0] : null, one ? "Post failed to publish" : "Posts failed to publish",
    one ? [warn(nets)] : [warn(plural(entries.length, "post")), nets]);
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}

export function failureHtml(entries: FailureEntry[]): string {
  const list = sortEntries(entries) as FailureEntry[];
  const blocks = list.slice(0, MAX_POSTS).map((e) => `<div style="margin:14px 0;padding:12px 14px;border:1px solid #eee;border-left:3px solid #FE1B04;border-radius:6px">
      <div><b>${esc(e.company)}</b> · ${esc(e.network)}${e.when ? ` · <span style="color:#666">${esc(e.when)}</span>` : ""}</div>
      ${e.excerpt ? `<div style="color:#555;margin-top:6px"><i>“${esc(e.excerpt)}”</i></div>` : ""}
      <div style="margin-top:6px"><b>Reason:</b> ${esc(e.reason)}</div>
      <div style="margin-top:6px"><b>What to do:</b> ${esc(whatToDo(e))}</div>
      <div style="margin-top:8px"><a href="${esc(e.link)}" style="color:#d11200;font-weight:bold;text-decoration:none">Open this post →</a></div></div>`);
  return `<p><b>${plural(list.length, "post")} failed to publish.</b></p>${blocks.join("")}
    ${list.length > MAX_POSTS ? `<p>…and ${list.length - MAX_POSTS} more in the calendar.</p>` : ""}
    <p style="color:#666;font-size:12px">Each failed post is alerted once, and again only if it fails again after a Retry.</p>`;
}
