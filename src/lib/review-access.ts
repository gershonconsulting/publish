/**
 * v0.34.0 — review links need a LinkedIn sign-in, an access check and a log.
 * Rules and log format: lib/review-access-model.ts (pure, tested).
 *
 * Stored in OrgSetting, no schema change:
 *   review_access:<clientId|ws> → AccessState JSON (people allowed / refused by the team,
 *                                 extra emails & domains, pending access requests)
 *   review_log:<clientId|ws>    → LogEntry[] JSON, newest first, capped at 1000
 * "ws" = an approval link made for the whole workspace (posts of several companies).
 */
import type { NextRequest } from "next/server";
import prisma from "@/lib/db-raw";
import { getSession } from "@/lib/auth";
import { readRequestContext } from "@/lib/linkedin-login-flow";
import { getTarget, alertTeam, esc } from "@/lib/publishing";
import { PUBLISH_MAILS, pubSubject, publishLink } from "@/lib/publishing-mail";
import { mailIdempotencyKey } from "@/lib/mail-dedupe";
import { REVIEWER_COOKIE, readReviewer } from "@/lib/reviewer-session";
import {
  addRequest, appendLog, decide, grant, parseAccess, parseLog, refuse, removePerson, rulesFrom, normEmail, normDomain,
  type AccessState, type Decision, type Identity, type LinkLevel, type LogEntry, type LogEvent, type Rules,
} from "@/lib/review-access-model";

export const accessKey = (scope: string) => `review_access:${scope}`;
export const logKey = (scope: string) => `review_log:${scope}`;
export const scopeOf = (clientIds: string[]) => (clientIds.length === 1 ? clientIds[0] : "ws");

async function readSetting(orgId: string, key: string): Promise<string | null> {
  const row = await prisma.orgSetting.findUnique({ where: { organizationId_key: { organizationId: orgId, key } } });
  return row?.value ?? null;
}
async function writeSetting(orgId: string, key: string, value: string) {
  await prisma.orgSetting.upsert({
    where: { organizationId_key: { organizationId: orgId, key } },
    create: { organizationId: orgId, key, value },
    update: { value },
  });
}

export async function getAccess(orgId: string, scope: string): Promise<AccessState> {
  return parseAccess(await readSetting(orgId, accessKey(scope)));
}
async function saveAccess(orgId: string, scope: string, s: AccessState) {
  await writeSetting(orgId, accessKey(scope), JSON.stringify(s));
}

export async function getLog(orgId: string, scope: string): Promise<LogEntry[]> {
  return parseLog(await readSetting(orgId, logKey(scope)));
}

/** Append one line to the company's review log. Never throws: the log must not block a review. */
export async function logReview(orgId: string, scope: string, e: Omit<LogEntry, "at"> & { at?: string }): Promise<void> {
  try {
    const log = await getLog(orgId, scope);
    const next = appendLog(log, { ...e, at: e.at || new Date().toISOString() });
    if (next !== log) await writeSetting(orgId, logKey(scope), JSON.stringify(next));
  } catch {
    /* logging is best-effort */
  }
}

/** Effective rules for a link: reviewer emails of each company + what the team allowed by hand. */
export async function rulesFor(orgId: string, clientIds: string[]): Promise<Rules> {
  const scopes = [...new Set([...clientIds, scopeOf(clientIds)])];
  const [targets, saved] = await Promise.all([
    Promise.all(clientIds.map((c) => getTarget(orgId, c).catch(() => null))),
    Promise.all(scopes.map((s) => getAccess(orgId, s))),
  ]);
  const merged: Partial<Rules> = {
    emails: saved.flatMap((s) => s.emails),
    domains: saved.flatMap((s) => s.domains),
    subs: saved.flatMap((s) => s.subs),
    refused: saved.flatMap((s) => s.refused),
  };
  return rulesFrom(targets.map((t) => t?.reviewerEmail ?? null), merged);
}

export type Viewer = { decision: Decision; who: Identity | null; scope: string };

/** The Gershon team member signed in to Publish, if they belong to this link's workspace. */
async function teamOf(orgId: string): Promise<{ name: string; email: string | null } | null> {
  try {
    const s = await getSession();
    if (!s?.user?.id || s.user.organizationId !== orgId) return null;
    return { name: s.user.name || s.user.email || "Gershon team", email: s.user.email || null };
  } catch {
    return null;
  }
}

/**
 * Who is looking at this review page and may they act. Logs the opening, a refusal or a
 * new access request (and tells the team about a new request, PUB-218).
 */
export async function viewerOf(
  req: NextRequest,
  link: { orgId: string; clientIds: string[]; level: LinkLevel; label: string; path: string; company: string },
  opts: { log?: boolean } = { log: true },
): Promise<Viewer> {
  const scope = scopeOf(link.clientIds);
  const [who, team, rules] = await Promise.all([
    readReviewer(req.cookies.get(REVIEWER_COOKIE)?.value, process.env.NEXTAUTH_SECRET || ""),
    teamOf(link.orgId),
    rulesFor(link.orgId, link.clientIds),
  ]);
  const decision = decide(who, team, link.level, rules);
  if (opts.log === false || decision.kind === "sign_in") return { decision, who, scope };

  const ctx = readRequestContext(req);
  const base = { link: link.label, ip: ctx.ip ?? null, country: ctx.country ?? null };
  // First load after "Sign in with LinkedIn" (the callback itself stays database-free).
  if (who && who.iat && Date.now() - who.iat < 10 * 60 * 1000) {
    await logReview(link.orgId, scope, { ...base, at: new Date(who.iat).toISOString(), event: "signed_in", who: idOf(who) });
  }
  if (decision.kind === "team") {
    await logReview(link.orgId, scope, { ...base, event: decision.canAct ? "opened" : "preview", who: { name: decision.name, email: team?.email ?? null, sub: null, via: "team" } });
  } else if (decision.kind === "client") {
    await logReview(link.orgId, scope, { ...base, event: "opened", who: idOf(who!), detail: `allowed by ${decision.matched === "person" ? "the team" : decision.matched === "email" ? "reviewer email" : "company email domain"}` });
  } else if (who) {
    if (!decision.refused && link.level === "client") {
      const st = await getAccess(link.orgId, scope);
      const r = addRequest(st, { sub: who.sub, name: who.name, email: who.email, picture: who.picture, at: new Date().toISOString(), link: link.label, path: link.path });
      if (r.isNew) {
        await saveAccess(link.orgId, scope, r.state);
        await logReview(link.orgId, scope, { ...base, event: "access_requested", who: idOf(who) });
        await tellTeam(link, who, scope).catch(() => false);
      } else {
        await logReview(link.orgId, scope, { ...base, event: "denied", who: idOf(who) });
      }
    } else {
      await logReview(link.orgId, scope, { ...base, event: "denied", who: idOf(who), detail: decision.refused ? "refused by the team" : "internal link" });
    }
  }
  return { decision, who, scope };
}

export function idOf(who: Identity): LogEntry["who"] {
  return { name: who.name, email: who.email, sub: who.sub, via: "linkedin" };
}

/** Log an action done on a review page by the person the viewer check let in. */
export async function logAction(req: NextRequest, orgId: string, scope: string, v: Viewer, label: string, event: LogEvent, ids: string[], detail?: string | null) {
  const ctx = readRequestContext(req);
  const who: LogEntry["who"] = v.decision.kind === "team" ? { name: v.decision.name, email: null, sub: null, via: "team" } : idOf(v.who!);
  await logReview(orgId, scope, { event, link: label, who, ids: ids.slice(0, 300), detail: detail ? detail.slice(0, 300) : null, ip: ctx.ip ?? null, country: ctx.country ?? null });
}

/** PUB-218 to the team inbox: someone signed in with LinkedIn and is not on the company's list. */
async function tellTeam(link: { orgId: string; clientIds: string[]; label: string; company: string }, who: Identity, scope: string) {
  const client = link.clientIds.length === 1 ? link.clientIds[0] : null;
  const href = publishLink("/review-access", { client });
  return alertTeam(
    link.orgId,
    pubSubject(link.company, "Review link access requested", [who.name || who.email || "Unknown person"]),
    `<p><b>${esc(who.name || "Unknown name")}</b>${who.email ? ` (${esc(who.email)})` : ""} signed in with LinkedIn on the <b>${esc(link.label)}</b> link of <b>${esc(link.company || "")}</b>, but is not one of the company's reviewers.</p>
     <p>They see “access requested” and cannot read or approve anything until you allow them. Allow or refuse in Publish → Review access.</p>`,
    "REVIEW_ACCESS",
    { href, label: "Allow or refuse" },
    { idempotencyKey: () => mailIdempotencyKey(PUBLISH_MAILS.REVIEW_ACCESS.no, Date.now(), [link.orgId, scope, who.sub]) },
  );
}

// ── Team side (Publish → Review access) ─────────────────────────────────────────────

export type AccessOverview = {
  scope: string;
  company: string;
  reviewerEmail: string | null;
  rules: Rules;
  people: Array<{ sub: string; name: string | null; email: string | null }>;
  requests: AccessState["requests"];
  log: LogEntry[];
};

export async function accessOverview(orgId: string, clientId: string | null, limit = 300): Promise<AccessOverview[]> {
  const clients = await prisma.client.findMany({
    where: { organizationId: orgId, archivedAt: null, ...(clientId ? { id: clientId } : {}) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const scopes: Array<{ scope: string; company: string }> = clients.map((c) => ({ scope: c.id, company: c.name }));
  if (!clientId) scopes.push({ scope: "ws", company: "Workspace approval links" });
  const out: AccessOverview[] = [];
  for (const s of scopes) {
    const [st, log, target] = await Promise.all([
      getAccess(orgId, s.scope),
      getLog(orgId, s.scope),
      s.scope === "ws" ? null : getTarget(orgId, s.scope).catch(() => null),
    ]);
    if (!clientId && !log.length && !st.requests.length && !st.subs.length && !st.emails.length && !st.domains.length && !target?.reviewerEmail) continue;
    // Names of the people allowed by hand, from the log (the log keeps who they are).
    const known = new Map<string, { name: string | null; email: string | null }>();
    for (const e of log) if (e.who.sub && !known.has(e.who.sub)) known.set(e.who.sub, { name: e.who.name, email: e.who.email });
    out.push({
      scope: s.scope,
      company: s.company,
      reviewerEmail: target?.reviewerEmail ?? null,
      rules: rulesFrom([target?.reviewerEmail ?? null], st),
      people: [...st.subs, ...st.refused].map((sub) => ({ sub, ...(known.get(sub) || { name: null, email: null }) })),
      requests: st.requests,
      log: log.slice(0, limit),
    });
  }
  return out;
}

export type AccessChange =
  | { action: "grant" | "refuse" | "remove"; sub: string }
  | { action: "add_email" | "remove_email"; email: string }
  | { action: "add_domain" | "remove_domain"; domain: string };

export async function changeAccess(orgId: string, scope: string, ch: AccessChange, by: string): Promise<string | null> {
  let st = await getAccess(orgId, scope);
  const team: LogEntry["who"] = { name: by, email: null, sub: null, via: "team" };
  if (ch.action === "grant" || ch.action === "refuse" || ch.action === "remove") {
    const req = st.requests.find((r) => r.sub === ch.sub);
    st = ch.action === "grant" ? grant(st, ch.sub) : ch.action === "refuse" ? refuse(st, ch.sub) : removePerson(st, ch.sub);
    await saveAccess(orgId, scope, st);
    const event: LogEvent = ch.action === "grant" ? "access_granted" : ch.action === "refuse" ? "access_refused" : "access_removed";
    await logReview(orgId, scope, { event, link: "Review access", who: team, detail: `${req?.name || ""}${req?.email ? ` <${req.email}>` : ""} (LinkedIn ${ch.sub})`.trim() });
    return null;
  }
  if (ch.action === "add_email" || ch.action === "remove_email") {
    const e = normEmail(ch.email);
    if (!e) return "That email address is not valid.";
    st = { ...st, emails: ch.action === "add_email" ? [...new Set([...st.emails, e])] : st.emails.filter((x) => x !== e) };
    await saveAccess(orgId, scope, st);
    await logReview(orgId, scope, { event: ch.action === "add_email" ? "access_granted" : "access_removed", link: "Review access", who: team, detail: `email ${e}` });
    return null;
  }
  if (ch.action !== "add_domain" && ch.action !== "remove_domain") return "Bad request";
  const d = normDomain(ch.domain);
  if (!d) return "Give a company domain like altavia.co (not gmail.com and the like).";
  st = { ...st, domains: ch.action === "add_domain" ? [...new Set([...st.domains, d])] : st.domains.filter((x) => x !== d) };
  await saveAccess(orgId, scope, st);
  await logReview(orgId, scope, { event: ch.action === "add_domain" ? "access_granted" : "access_removed", link: "Review access", who: team, detail: `everyone @${d}` });
  return null;
}
