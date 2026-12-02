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
  cleanMentions, rankCandidates, usedMentions, vanityGuesses, type MentionCandidate, type PageMention,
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

function logoOf(e: Record<string, unknown>): string | null {
  try {
    const els = ((e.logoV2 as Record<string, unknown>)?.["original~"] as { elements?: { identifiers?: { identifier?: string }[] }[] })?.elements || [];
    const last = els[els.length - 1];
    const u = last?.identifiers?.[0]?.identifier;
    return u && /^https:\/\//.test(u) ? u : null;
  } catch { return null; }
}

/** LinkedIn organization lookup by page address (vanity name). */
async function lookupVanity(token: string, vanity: string): Promise<LookupHit | null> {
  const q = `organizations?q=vanityName&vanityName=${encodeURIComponent(vanity)}`;
  let r = await liFetch(token, `${q}&projection=(elements*(id,localizedName,vanityName,logoV2(original~:playableStreams)))`).catch(() => null);
  if (!r?.ok) r = await liFetch(token, q).catch(() => null);
  if (!r?.ok) return null;
  const j = (await r.json().catch(() => ({}))) as { elements?: Record<string, unknown>[] };
  const e = j.elements?.[0];
  if (!e?.id || !e.localizedName) return null;
  return { name: String(e.localizedName), urn: `urn:li:organization:${e.id}`, vanity: (e.vanityName as string) || vanity, logo: logoOf(e) };
}

export type SuggestResult = { suggestions: MentionCandidate[]; linkedinSearch: "ok" | "no-connection" | "skipped" };

export async function suggestMentions(orgId: string, query: string): Promise<SuggestResult> {
  const cands: MentionCandidate[] = [];
  for (const m of await readList(orgId, LIB_KEY)) cands.push({ ...m, source: "used" });

  const clients = await prisma.client.findMany({
    where: { organizationId: orgId, archivedAt: null, status: { not: "ARCHIVED" }, ...PUBLISHING_CLIENT_WHERE },
    select: { id: true },
    take: 80,
  });
  let conn: { clientId: string; li: LiConn; linked: Awaited<ReturnType<typeof getLinked>> } | null = null;
  await Promise.all(clients.map(async (cl) => {
    const tag = await resolveTag(orgId, cl.id).catch(() => null);
    if (tag?.name && tag.linkedinUrn) cands.push({ name: tag.name, urn: tag.linkedinUrn, network: "LINKEDIN", vanity: null, source: "client" });
    const linked = await getLinked(orgId, cl.id).catch(() => ({}) as Awaited<ReturnType<typeof getLinked>>);
    const li = linked.linkedin;
    if (!li) return;
    for (const a of li.authors || []) {
      if (a.kind === "organization" && !/^Page \d+$/.test(a.name)) cands.push({ name: a.name, urn: a.urn, network: "LINKEDIN", vanity: a.vanity, source: "connected" });
    }
    // Any working connection can look pages up; prefer a company-page (admin) one.
    if (!conn || (conn.li.personal && !li.personal)) conn = { clientId: cl.id, li, linked };
  }));

  const learned: Record<string, OrgName> = await getOrgNames(orgId).catch(() => ({}));
  for (const [id, n] of Object.entries(learned)) if (n?.name) cands.push({ name: n.name, urn: `urn:li:organization:${id}`, network: "LINKEDIN", vanity: n.vanity, source: "learned" });

  let linkedinSearch: SuggestResult["linkedinSearch"] = "skipped";
  const q = query.trim();
  if (q.length >= 3) {
    const c = conn as { clientId: string; li: LiConn; linked: Awaited<ReturnType<typeof getLinked>> } | null;
    if (!c) linkedinSearch = "no-connection";
    else {
      try {
        const { token, updated } = await linkedinToken(c.li);
        if (updated) await saveLinked(orgId, c.clientId, { ...c.linked, linkedin: updated });
        const hits = (await Promise.all(vanityGuesses(q).map((v) => lookupVanity(token, v).catch(() => null)))).filter(Boolean) as LookupHit[];
        const add: Record<string, OrgName> = {};
        for (const h of hits) {
          cands.push({ ...h, network: "LINKEDIN", source: "linkedin" });
          add[h.urn.split(":").pop() as string] = { name: h.name, vanity: h.vanity, at: new Date().toISOString(), source: "api" };
        }
        if (Object.keys(add).length) await saveOrgNames(orgId, add).catch(() => null);
        linkedinSearch = "ok";
      } catch {
        linkedinSearch = "no-connection";
      }
    }
  }
  // Logos found on LinkedIn are carried onto the same page coming from another source.
  const logos = new Map(cands.filter((c) => c.logo).map((c) => [c.urn, c.logo as string]));
  const vanities = new Map(cands.filter((c) => c.vanity).map((c) => [c.urn, c.vanity as string]));
  const ranked = rankCandidates(q, cands).map((c) => ({ ...c, logo: c.logo || logos.get(c.urn) || null, vanity: c.vanity || vanities.get(c.urn) || null }));
  return { suggestions: ranked, linkedinSearch };
}
