/**
 * v0.33.0 — "@" page mentions: storage and suggestions (see mentions-model.ts).
 *
 * Storage (no schema change, org_settings):
 *   post_mentions:<contentId>  → PageMention[] picked in the editor for that post
 *   li_mention_lib             → every page ever picked in the workspace (suggested first next time)
 *
 * Suggestions, cheapest first: pages already used, the workspace's companies
 * (their @tag page), pages of every LinkedIn connection, page names learned
 * earlier, then LinkedIn itself (organization lookup by page address, with the
 * workspace's own LinkedIn connection — LinkedIn has no public name search).
 */
import prisma from "@/lib/db-raw";
import { PUBLISHING_CLIENT_WHERE, resolveTag } from "@/lib/publishing";
import { getLinked, getOrgNames, liFetch, linkedinToken, saveLinked, saveOrgNames, type LiConn, type OrgName } from "@/lib/linked-accounts";
import {
  cleanMentions, pageIdFromUrl, rankCandidates, usedMentions, vanityFromUrl, vanityGuesses, type MentionCandidate, type PageMention,
} from "@/lib/mentions-model";

const POST_KEY = (contentId: string) => `post_mentions:${contentId}`;
const LIB_KEY = "li_mention_lib";

async function readList(orgId: string, key: string): Promise<PageMention[]> {
  const row = await prisma.orgSetting.findUnique({ where: { organizationId_key: { organizationId: orgId, key } } }).catch(() => null);
  if (!row?.value) return [];
  try { return cleanMentions(JSON.parse(row.value)); } catch { return []; }
}
async function writeList(orgId: string, key: string, list: unknown[]): Promise<void> {
  const value = JSON.stringify(list);
  await prisma.orgSetting.upsert({
    where: { organizationId_key: { organizationId: orgId, key } },
    create: { organizationId: orgId, key, value },
    update: { value },
  });
}

export async function getPostMentions(orgId: string, contentId: string): Promise<PageMention[]> {
  return readList(orgId, POST_KEY(contentId));
}

/**
 * Save the pages picked for a post. Only those still written in the text (main
 * or X version) are kept; `incoming` undefined = keep what was saved, pruned to the text.
 */
export async function savePostMentions(orgId: string, contentId: string, texts: string[], incoming?: unknown): Promise<PageMention[]> {
  const prev = await getPostMentions(orgId, contentId);
  const merged = incoming === undefined ? prev : cleanMentions([...prev, ...cleanMentions(incoming)]);
  const all = texts.join("\n");
  const keep = usedMentions(all, merged);
  if (!keep.length && !prev.length) return [];
  await writeList(orgId, POST_KEY(contentId), keep);
  if (keep.length) {
    const lib = await readList(orgId, LIB_KEY);
    await writeList(orgId, LIB_KEY, cleanMentions([...lib, ...keep]).slice(-300));
  }
  return keep;
}

export async function deletePostMentions(orgId: string, contentId: string): Promise<void> {
  await prisma.orgSetting.deleteMany({ where: { organizationId: orgId, key: POST_KEY(contentId) } }).catch(() => null);
}

/** Mentions to turn into real tags for one delivery: the picked pages + the company's own @tag page. */
export async function mentionsForDelivery(orgId: string, contentId: string | null, clientId: string | null): Promise<PageMention[]> {
  const out: PageMention[] = contentId ? await getPostMentions(orgId, contentId).catch(() => []) : [];
  if (clientId) {
    const tag = await resolveTag(orgId, clientId).catch(() => null);
    if (tag && !tag.off && tag.name && tag.linkedinUrn && !out.some((m) => m.name.toLowerCase() === tag.name!.toLowerCase())) {
      out.push({ name: tag.name, urn: tag.linkedinUrn, network: "LINKEDIN", vanity: null });
    }
  }
  return out;
}

// ── Suggestions ──────────────────────────────────────────────────────────────

type LookupHit = { name: string; urn: string; vanity: string | null; logo: string | null };
/** One answer from LinkedIn: `answered` = LinkedIn replied 200 (a hit or a real "no such page"). */
type Lookup = { hit: LookupHit | null; answered: boolean; error: string | null };

function logoOf(e: Record<string, unknown>): string | null {
  try {
    const els = ((e.logoV2 as Record<string, unknown>)?.["original~"] as { elements?: { identifiers?: { identifier?: string }[] }[] })?.elements || [];
    const last = els[els.length - 1];
    const u = last?.identifiers?.[0]?.identifier;
    return u && /^https:\/\//.test(u) ? u : null;
  } catch { return null; }
}

async function liError(r: Response | null): Promise<string> {
  if (!r) return "LinkedIn could not be reached";
  const j = (await r.clone().json().catch(() => ({}))) as { message?: string };
  return `LinkedIn ${r.status}${j.message ? `: ${j.message}` : ""}`;
}

/**
 * LinkedIn organization lookup by page address (vanity name) — non-admin fields.
 * v0.36.1: plain call first (the v2 "original~" decoration is refused by the
 * versioned /rest API), and the real error is returned instead of "not found".
 */
async function lookupVanity(token: string, vanity: string): Promise<Lookup> {
  const r = await liFetch(token, `organizations?q=vanityName&vanityName=${encodeURIComponent(vanity)}`).catch(() => null);
  if (!r?.ok) return { hit: null, answered: false, error: await liError(r) };
  const j = (await r.json().catch(() => ({}))) as { elements?: Record<string, unknown>[] };
  const e = j.elements?.[0];
  if (!e?.id || !e.localizedName) return { hit: null, answered: true, error: null };
  return { hit: { name: String(e.localizedName), urn: `urn:li:organization:${e.id}`, vanity: (e.vanityName as string) || vanity, logo: logoOf(e) }, answered: true, error: null };
}

/** v0.36.1: a pasted numeric page address (linkedin.com/company/12345) — name looked up by id. */
async function lookupId(token: string, id: string): Promise<Lookup> {
  for (const path of [`organizationsLookup?ids=List(${id})`, `organizations?ids=List(${id})`]) {
    const r = await liFetch(token, path).catch(() => null);
    if (!r?.ok) { if (path.startsWith("organizations?")) return { hit: null, answered: false, error: await liError(r) }; continue; }
    const j = (await r.json().catch(() => ({}))) as { results?: Record<string, { localizedName?: string; vanityName?: string }> };
    const v = j.results?.[id] || Object.values(j.results || {})[0];
    if (v?.localizedName) return { hit: { name: v.localizedName, urn: `urn:li:organization:${id}`, vanity: v.vanityName || null, logo: null }, answered: true, error: null };
  }
  return { hit: null, answered: true, error: null };
}

/**
 * v0.36.1: no LinkedIn connection could answer — read the page's public HTML
 * (name + organization id). Best effort: LinkedIn sometimes refuses servers.
 */
async function lookupPublicPage(slug: string): Promise<LookupHit | null> {
  try {
    const r = await fetch(`https://www.linkedin.com/company/${encodeURIComponent(slug)}/`, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" },
      redirect: "follow",
    });
    if (!r.ok) return null;
    const html = (await r.text()).slice(0, 600000);
    const id = /^\d+$/.test(slug) ? slug
      : (html.match(/urn:li:(?:organization|company|fs_normalized_company|fsd_company):(\d{3,})/) || html.match(/"companyId"\s*:\s*"?(\d{3,})/) || html.match(/[?&]f_C=(\d{3,})/) || [])[1];
    const og = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1] || html.match(/<title>([^<]+)<\/title>/i)?.[1] || "";
    const name = og.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s*\|\s*LinkedIn.*$/i, "").replace(/^LinkedIn\s*[:|-]\s*/i, "").trim();
    if (!id || !name || /^(sign up|log in|linkedin)$/i.test(name)) return null;
    const vanity = /^\d+$/.test(slug) ? (html.match(/linkedin\.com\/company\/([a-z0-9][\w.-]*)\//i)?.[1] || null) : slug.toLowerCase();
    return { name, urn: `urn:li:organization:${id}`, vanity, logo: null };
  } catch { return null; }
}

export type SuggestResult = {
  suggestions: MentionCandidate[];
  linkedinSearch: "ok" | "no-connection" | "error" | "skipped";
  /** v0.36.1: what LinkedIn answered when no connection could look the page up. */
  linkedinError?: string | null;
};

type ConnRef = { clientId: string; li: LiConn; linked: Awaited<ReturnType<typeof getLinked>> };

/** Company-page (admin) connections first, still-valid ones first; personal profiles last. */
function connOrder(a: ConnRef, b: ConnRef): number {
  const dead = (c: ConnRef) => (new Date(c.li.expiresAt).getTime() < Date.now() && !c.li.refreshToken ? 1 : 0);
  return dead(a) - dead(b) || Number(!!a.li.personal) - Number(!!b.li.personal) || new Date(b.li.expiresAt).getTime() - new Date(a.li.expiresAt).getTime();
}

export async function suggestMentions(orgId: string, query: string): Promise<SuggestResult> {
  const cands: MentionCandidate[] = [];
  for (const m of await readList(orgId, LIB_KEY)) cands.push({ ...m, source: "used" });

  const clients = await prisma.client.findMany({
    where: { organizationId: orgId, archivedAt: null, status: { not: "ARCHIVED" }, ...PUBLISHING_CLIENT_WHERE },
    select: { id: true },
    take: 80,
  });
  const conns: ConnRef[] = [];
  await Promise.all(clients.map(async (cl) => {
    const tag = await resolveTag(orgId, cl.id).catch(() => null);
    if (tag?.name && tag.linkedinUrn) cands.push({ name: tag.name, urn: tag.linkedinUrn, network: "LINKEDIN", vanity: null, source: "client" });
    const linked = await getLinked(orgId, cl.id).catch(() => ({}) as Awaited<ReturnType<typeof getLinked>>);
    const li = linked.linkedin;
    if (!li?.accessToken) return;
    for (const a of li.authors || []) {
      if (a.kind === "organization" && !/^Page \d+$/.test(a.name)) cands.push({ name: a.name, urn: a.urn, network: "LINKEDIN", vanity: a.vanity, source: "connected" });
    }
    conns.push({ clientId: cl.id, li, linked });
  }));

  const learned: Record<string, OrgName> = await getOrgNames(orgId).catch(() => ({}));
  for (const [id, n] of Object.entries(learned)) if (n?.name) cands.push({ name: n.name, urn: `urn:li:organization:${id}`, network: "LINKEDIN", vanity: n.vanity, source: "learned" });

  let linkedinSearch: SuggestResult["linkedinSearch"] = "skipped";
  let linkedinError: string | null = null;
  const q = query.trim();
  const urlId = pageIdFromUrl(q);
  const guesses = urlId ? [] : vanityGuesses(q);
  if (q.length >= 3 && (urlId || guesses.length)) {
    const hits: LookupHit[] = [];
    const errors: string[] = [];
    let answered = false;
    // v0.36.0 used ONE connection and hid its errors ("No LinkedIn page found").
    // Now: every connection in turn (max 5) until LinkedIn actually answers.
    for (const c of conns.sort(connOrder).slice(0, 5)) {
      try {
        const { token, updated } = await linkedinToken(c.li);
        if (updated) await saveLinked(orgId, c.clientId, { ...c.linked, linkedin: updated }).catch(() => null);
        const res = urlId ? [await lookupId(token, urlId)] : await Promise.all(guesses.map((v) => lookupVanity(token, v)));
        for (const r of res) { if (r.hit) hits.push(r.hit); if (r.error) errors.push(r.error); }
        if (res.some((r) => r.answered)) { answered = true; break; }
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "LinkedIn connection failed");
      }
    }
    if (!answered) {
      // No connection could answer: the page's public address is the last resort.
      const slugs = urlId ? [urlId] : vanityFromUrl(q) ? [vanityFromUrl(q) as string] : guesses.slice(0, 2);
      for (const sl of slugs) { const h = await lookupPublicPage(sl); if (h) hits.push(h); }
    }
    const add: Record<string, OrgName> = {};
    for (const h of hits) {
      cands.push({ ...h, network: "LINKEDIN", source: "linkedin" });
      add[h.urn.split(":").pop() as string] = { name: h.name, vanity: h.vanity, at: new Date().toISOString(), source: "api" };
    }
    if (Object.keys(add).length) await saveOrgNames(orgId, add).catch(() => null);
    if (answered || hits.length) linkedinSearch = "ok";
    else if (!conns.length) linkedinSearch = "no-connection";
    else { linkedinSearch = "error"; linkedinError = Array.from(new Set(errors)).slice(0, 2).join(" · ") || "LinkedIn did not answer"; }
  }
  // Logos found on LinkedIn are carried onto the same page coming from another source.
  const logos = new Map(cands.filter((c) => c.logo).map((c) => [c.urn, c.logo as string]));
  const vanities = new Map(cands.filter((c) => c.vanity).map((c) => [c.urn, c.vanity as string]));
  const ranked = rankCandidates(q, cands).map((c) => ({ ...c, logo: c.logo || logos.get(c.urn) || null, vanity: c.vanity || vanities.get(c.urn) || null }));
  return { suggestions: ranked, linkedinSearch, linkedinError };
}
