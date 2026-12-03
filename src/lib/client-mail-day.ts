import { claimValue, isMonthKey, type OnceResult, type OnceStore } from "@/lib/monthly-once";

/**
 * v0.36.2 (HELD, client-facing) — daily guard per recipient + client + month + kind.
 *
 * Resend audit 2026-12-02 (Altavia, arouleau@altavia.co): the same subject
 * "Publish by Gershon.AI - Altavia - December 2026 posts for review - Alexandre" arrived 3x on
 * 12-01, 2x on 12-02 (one "· New reply") and 3x ("November 2026") on 11-27.
 * Root cause: every path that mails a validator builds the SAME month-only subject, and the
 * guards only look at their own event — PUB-101 one mail per post VERSION (burst window only
 * groups sends < 10 min apart), PUB-102 per exact post set, PUB-105 per version, TEAM_REPLY
 * (the "New reply" mail) no guard at all. Three posts sent for review a quarter of an hour
 * apart = three mails that look identical. The review link already shows every post, so one
 * mail per day and kind is enough.
 *
 * Guard: org_settings `client_mail_day:<kind>:<NY day>:<YYYY-MM>:<clientId>:<recipient>`
 * claimed atomically before sending (same OnceStore as the monthly guard), released when the
 * send failed, plus a deterministic Resend Idempotency-Key on that email.
 */
export const DAY_MAIL_PREFIX = "client_mail_day:";
export type ClientMailKind = "review" | "version" | "reply";

/** New York calendar day "YYYY-MM-DD". */
export function nyDay(now: number | Date = Date.now()): string {
  return new Date(now).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/** "YYYY-MM" (New York) of the month the posts are FOR. */
export function nyMonthKey(when: Date | number | null | undefined, fallbackNow = Date.now()): string {
  const d = when instanceof Date || typeof when === "number" ? new Date(when) : new Date(fallbackNow);
  const t = isNaN(d.getTime()) ? new Date(fallbackNow) : d;
  return nyDay(t).slice(0, 7);
}

export function dayMailKey(kind: ClientMailKind, day: string, monthKey: string, clientId: string, recipient: string): string {
  return `${DAY_MAIL_PREFIX}${kind}:${day}:${monthKey}:${clientId}:${recipient.trim().toLowerCase()}`;
}

export function dayMailIdempotencyKey(kind: ClientMailKind, day: string, monthKey: string, clientId: string, recipient: string): string {
  return `publish-day-${kind}-${day}-${monthKey}-${clientId}-${recipient.trim().toLowerCase()}`.slice(0, 256);
}

/**
 * Sends a client mail at most once per (kind, New York day, month, client, recipient).
 * `send` gets the deterministic Idempotency-Key; true = Resend accepted (or the mail was held for grouping).
 */
export async function sendOncePerDayKind(
  store: OnceStore,
  p: { kind: ClientMailKind; clientId: string; recipient: string; monthKey: string },
  send: (idempotencyKey: string) => Promise<boolean>,
  now = Date.now(),
): Promise<OnceResult> {
  if (!p.clientId || !p.recipient || !isMonthKey(p.monthKey)) throw new Error(`sendOncePerDayKind: bad client/recipient/month "${p.clientId}"/"${p.recipient}"/"${p.monthKey}"`);
  const day = nyDay(now);
  const key = dayMailKey(p.kind, day, p.monthKey, p.clientId, p.recipient);
  if (!(await store.claim(key, claimValue("pending", now), now))) return "already_sent";
  let ok = false;
  try {
    ok = await send(dayMailIdempotencyKey(p.kind, day, p.monthKey, p.clientId, p.recipient));
  } catch {
    ok = false;
  }
  if (ok) await store.confirm(key, claimValue("sent", now));
  else await store.release(key);
  return ok ? "sent" : "failed";
}
