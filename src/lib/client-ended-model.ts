/**
 * v0.40.0 — companies we stopped working with (Olivier 2026-12-21: "We can stop
 * creating content for the companies we stop working for").
 *
 * Pure helpers (no database) so they can be tested with node --test.
 *
 * A company is "ended" when the team marks it so in Publish (org_settings
 * client_ended:<clientId>). Kept in Publish's own settings, NOT in Client.status:
 * Social shares the clients table and still watches some former clients
 * (e.g. Urban Factory, relaunch planned), so Publish must not pause or archive
 * them there.
 *
 * Ended = Publish creates nothing new for the company: no Autopilot month, no
 * "Fill the gap" drafts, no new post, no review email or approval link, no
 * inventory / connection / LinkedIn-expiry nagging. Posts already scheduled for
 * later go back to "Approved" (nothing is deleted). History stays readable, and
 * "Working with them again" undoes it all except the unscheduling.
 */

export const ENDED_PREFIX = "client_ended:";

export type EndedInfo = {
  /** ISO date-time the company was marked as ended. */
  since: string;
  /** Who marked it ("Olivier Attia", "Client registry"…). */
  by: string;
  /** Optional words ("Campaign ended", "company sold"). */
  reason?: string | null;
  /** Future posts taken off the calendar when it was marked. */
  unscheduled?: number;
};

export function endedKey(clientId: string): string {
  return ENDED_PREFIX + clientId;
}

export function clientIdOfKey(key: string): string | null {
  return key.startsWith(ENDED_PREFIX) && key.length > ENDED_PREFIX.length ? key.slice(ENDED_PREFIX.length) : null;
}

export function parseEnded(raw: string | null | undefined): EndedInfo | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<EndedInfo>;
    if (!v || typeof v !== "object" || typeof v.since !== "string" || !v.since) return null;
    return {
      since: v.since,
      by: typeof v.by === "string" && v.by ? v.by : "Gershon team",
      reason: typeof v.reason === "string" && v.reason.trim() ? v.reason.trim().slice(0, 300) : null,
      unscheduled: typeof v.unscheduled === "number" ? v.unscheduled : undefined,
    };
  } catch {
    return null;
  }
}

export function makeEnded(by: string, reason: string | null | undefined, now: Date = new Date()): EndedInfo {
  const r = (reason || "").trim().slice(0, 300);
  return { since: now.toISOString(), by: (by || "").trim() || "Gershon team", reason: r || null };
}

/** "18 Dec 2026" in New York time. */
export function endedDay(info: EndedInfo): string {
  const d = new Date(info.since);
  if (Number.isNaN(d.getTime())) return info.since.slice(0, 10);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", day: "numeric", month: "short", year: "numeric" }).format(d);
}

/** The sentence every refusal shows. */
export function endedMessage(name: string, info: EndedInfo): string {
  return `We stopped working with ${name} on ${endedDay(info)}, so Publish creates no new content for them. ` +
    `Open ${name}'s dashboard and press "Working with them again" to change that.`;
}

/** Prisma where-fragment that leaves the ended companies out (spread it next to the other conditions). */
export function notEndedWhere(ids: Iterable<string>): { NOT?: { id: { in: string[] } } } {
  const list = Array.from(new Set(ids));
  return list.length ? { NOT: { id: { in: list } } } : {};
}

/** Company names as the client registry / Publish write them, compared loosely ("Enzymicals AG" = "enzymicals"). */
const SUFFIXES = new Set(["ag", "inc", "llc", "ltd", "gmbh", "sa", "sas", "sarl", "srl", "spa", "bv", "nv", "plc", "corp", "co", "group", "the"]);
export function nameKey(name: string): string {
  return (name || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/).filter((w) => w && !SUFFIXES.has(w)).join(" ");
}

// ── Client registry (task project) → Publish companies ───────────────────────

const FREEMAIL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "yahoo.fr", "hotmail.com", "hotmail.fr", "outlook.com",
  "live.com", "msn.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.de", "orange.fr", "free.fr"]);

function hostOf(website: string | null | undefined): string | null {
  if (!website) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(website) ? website : `https://${website.trim()}`);
    return u.hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** Same rule as /api/matrix-stats: name equal (suffixes, accents, spaces ignored) or one name starts the other, or work-email domain = website. */
export function sameCompany(a: { company: string; emails?: string[] }, b: { name: string; website?: string | null }): boolean {
  const A = nameKey(a.company), B = nameKey(b.name);
  if (A && B) {
    if (A === B || A.replace(/ /g, "") === B.replace(/ /g, "")) return true;
    const [s, l] = A.length <= B.length ? [A, B] : [B, A];
    if (s.replace(/ /g, "").length >= 4 && (l + " ").startsWith(s + " ")) return true;
  }
  const host = hostOf(b.website);
  if (!host) return false;
  return (a.emails || []).some((e) => {
    const d = (e || "").trim().toLowerCase().split("@")[1] || "";
    return !!d && !FREEMAIL.has(d) && (d === host || d.endsWith("." + host) || host.endsWith("." + d));
  });
}

export type RegistryRow = { company: string; status: string; emails?: string[]; end_date?: string | null; client_no?: number | null };

/** Registry statuses that mean we no longer work with the company. */
export function registryEnded(status: string): boolean {
  return ["former", "ended", "churned", "lost", "inactive", "stopped"].includes((status || "").trim().toLowerCase());
}

export const REGISTRY_BY = "Client registry";
