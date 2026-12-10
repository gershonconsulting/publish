/**
 * v0.26.0 — 3 picture options per post, real photos first (Olivier 2026-11-25:
 * "We are not satisfied with the pictures … offer the user 3 options of as
 * less as possible AI generated pictures … the user will select one of the
 * three options before submitting for validation.")
 *
 * Pure logic only (no DB, no network) so it can be tested:
 *   - keywordsFor(): turns a picture idea / post title into a short photo search;
 *   - fromOpenverse() / fromPexels(): read a stock-photo API answer;
 *   - pickThree(): the 3 options shown — real photos first, AI only to fill a gap.
 */

export type PictureSource = "library" | "unsplash" | "pixabay" | "pexels" | "stocksnap" | "rawpixel" | "flickr" | "wikimedia" | "openverse" | "ai";
export type PictureOption = {
  id: string;
  source: PictureSource;
  /** Shown on the card (thumbnail); for AI options a data: URL. */
  thumb: string;
  /** What is downloaded when chosen (≤ ~2000 px). Empty for AI (bytes in dataB64). */
  url: string;
  width: number | null;
  height: number | null;
  title: string;
  credit: string;
  license: string;
  /** Page of the photo, for the credit. */
  page: string;
  /** Unsplash only: the download_location to call when the photo is used (API guidelines). */
  track?: string;
  /** v0.37.0: library pictures only — true when the CLIENT added it (their own library), false when the Gershon team did. */
  own?: boolean;
  /** AI options only. */
  dataB64?: string;
  mime?: string;
};

/** Best looking free stock first; AI always last. */
/** v0.35.0: the client's own pictures come before any stock photo. */
export const SOURCE_RANK: Record<PictureSource, number> = { library: -1, unsplash: 0, pexels: 0, pixabay: 1, stocksnap: 2, rawpixel: 3, wikimedia: 4, flickr: 5, openverse: 6, ai: 9 };

export const SOURCE_LABEL: Record<PictureSource, string> = {
  library: "Client's own picture",
  unsplash: "Real photo · Unsplash",
  pixabay: "Real photo · Pixabay",
  pexels: "Real photo · Pexels",
  stocksnap: "Real photo · StockSnap",
  rawpixel: "Real photo · rawpixel",
  flickr: "Real photo · Flickr",
  wikimedia: "Real photo · Wikimedia",
  openverse: "Real photo · Openverse",
  ai: "AI-generated",
};

const STOP = new Set(
  (
    "a an the and or of to in on at for with by from as is are be this that these those it its into over under about " +
    "professional editorial photograph photo picture image shot realistic natural light lighting high quality business context " +
    "no text words letters logos logo showing shows featuring depicting close up closeup wide angle modern clean bright " +
    "background foreground style concept scene setting view their our your his her who which while some several group " +
    "diverse people person young two three four man woman men women looking working using together around near very new"
  ).split(/\s+/),
);

/** "Professional photo of a retail store manager checking shelves, natural light" → "retail store manager shelves". */
export function keywordsFor(idea: string, max = 4): string {
  const words = String(idea || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9à-ÿ\s-]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ""))
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
  const out: string[] = [];
  for (const w of words) if (!out.includes(w)) out.push(w);
  return out.slice(0, max).join(" ");
}

/** The shorter searches tried when the first one finds too little. */
export function fallbackQueries(q: string): string[] {
  const w = q.split(/\s+/).filter(Boolean);
  const out = [q];
  if (w.length > 2) out.push(w.slice(0, 2).join(" "));
  if (w.length > 1) out.push(w[0]);
  return Array.from(new Set(out)).filter(Boolean);
}

/** Stock libraries also hold logos, stickers and vectors — not photos for a post. */
const NOT_A_PHOTO = /\b(logo|png|sticker|vector|icon|illustration|mockup|clipart|template|psd|transparent)\b/i;

type OvResult = {
  id?: string; title?: string; url?: string; thumbnail?: string; creator?: string; license?: string; license_version?: string;
  source?: string; provider?: string; foreign_landing_url?: string; width?: number | null; height?: number | null; category?: string | null;
  mature?: boolean;
};

function ovSource(s: string | undefined): PictureSource {
  const v = String(s || "").toLowerCase();
  if (v === "stocksnap" || v === "rawpixel" || v === "flickr") return v;
  if (v.includes("wikimedia")) return "wikimedia";
  return "openverse";
}

/** Openverse (api.openverse.org/v1/images) answer → options. Skips illustrations, mature and tiny pictures. */
export function fromOpenverse(json: unknown): PictureOption[] {
  const rows = (json && typeof json === "object" && Array.isArray((json as { results?: unknown }).results) ? (json as { results: OvResult[] }).results : []) as OvResult[];
  const out: PictureOption[] = [];
  for (const r of rows) {
    if (!r || !r.url || !/^https:\/\//.test(r.url)) continue;
    if (r.mature) continue;
    if (r.category && r.category !== "photograph") continue;
    if (r.width && r.width < 600) continue;
    if (!/\.(jpe?g|png)(\?|$)/i.test(r.url) && !/rawpixel|stocksnap/.test(r.url)) continue;
    if (NOT_A_PHOTO.test(String(r.title || ""))) continue;
    const lic = `${String(r.license || "").toUpperCase()}${r.license_version ? " " + r.license_version : ""}`.trim();
    out.push({
      id: `ov:${r.id || r.url}`,
      source: ovSource(r.source || r.provider),
      thumb: r.thumbnail || r.url,
      url: r.url,
      width: r.width ?? null,
      height: r.height ?? null,
      title: String(r.title || "").slice(0, 140),
      credit: String(r.creator || "").slice(0, 100),
      license: lic === "CC0 1.0" || lic === "CC0" ? "CC0" : lic,
      page: r.foreign_landing_url || r.url,
    });
  }
  return out;
}

type PxPhoto = { id?: number; width?: number; height?: number; url?: string; photographer?: string; alt?: string; src?: { large2x?: string; large?: string; medium?: string } };

/** Pexels (api.pexels.com/v1/search) answer → options. */
export function fromPexels(json: unknown): PictureOption[] {
  const rows = (json && typeof json === "object" && Array.isArray((json as { photos?: unknown }).photos) ? (json as { photos: PxPhoto[] }).photos : []) as PxPhoto[];
  return rows
    .filter((p) => p && p.src && (p.src.large2x || p.src.large))
    .map((p) => ({
      id: `px:${p.id}`,
      source: "pexels" as const,
      thumb: p.src!.medium || p.src!.large || p.src!.large2x!,
      url: p.src!.large2x || p.src!.large!,
      width: p.width ?? null,
      height: p.height ?? null,
      title: String(p.alt || "").slice(0, 140),
      credit: String(p.photographer || "").slice(0, 100),
      license: "Pexels licence",
      page: p.url || "https://www.pexels.com",
    }));
}

type UsPhoto = {
  id?: string; width?: number; height?: number; alt_description?: string | null; description?: string | null;
  urls?: { regular?: string; small?: string; full?: string }; links?: { html?: string; download_location?: string };
  user?: { name?: string; links?: { html?: string } };
};

/** Unsplash (api.unsplash.com/search/photos) answer → options. Credit = photographer on Unsplash. */
export function fromUnsplash(json: unknown): PictureOption[] {
  const rows = (json && typeof json === "object" && Array.isArray((json as { results?: unknown }).results) ? (json as { results: UsPhoto[] }).results : []) as UsPhoto[];
  return rows
    .filter((p) => p && p.urls && p.urls.regular)
    .map((p) => ({
      id: `us:${p.id}`,
      source: "unsplash" as const,
      thumb: p.urls!.small || p.urls!.regular!,
      url: p.urls!.regular!,
      width: p.width ?? null,
      height: p.height ?? null,
      title: String(p.alt_description || p.description || "").slice(0, 140),
      credit: String(p.user?.name || "").slice(0, 100),
      license: "Unsplash licence",
      page: p.links?.html || "https://unsplash.com",
      track: p.links?.download_location,
    }));
}

type PbHit = { id?: number; pageURL?: string; type?: string; tags?: string; webformatURL?: string; largeImageURL?: string; imageWidth?: number; imageHeight?: number; user?: string };

/** Pixabay (pixabay.com/api) answer → options. Photos only. */
export function fromPixabay(json: unknown): PictureOption[] {
  const rows = (json && typeof json === "object" && Array.isArray((json as { hits?: unknown }).hits) ? (json as { hits: PbHit[] }).hits : []) as PbHit[];
  return rows
    .filter((h) => h && (h.largeImageURL || h.webformatURL) && (!h.type || h.type === "photo"))
    .map((h) => ({
      id: `pb:${h.id}`,
      source: "pixabay" as const,
      thumb: h.webformatURL || h.largeImageURL!,
      url: h.largeImageURL || h.webformatURL!,
      width: h.imageWidth ?? null,
      height: h.imageHeight ?? null,
      title: String(h.tags || "").slice(0, 140),
      credit: String(h.user || "").slice(0, 100),
      license: "Pixabay licence",
      page: h.pageURL || "https://pixabay.com",
    }));
}

function landscape(o: PictureOption): number {
  if (!o.width || !o.height) return 1;
  const r = o.width / o.height;
  return r >= 1.2 && r <= 2 ? 0 : r >= 1 ? 1 : 2;
}

/**
 * The 3 options: real photos first (best source, landscape, one per photographer
 * when possible), skipping ones already shown. AI fills only what is missing.
 */
export function pickThree(candidates: PictureOption[], exclude: string[] = [], n = 3): PictureOption[] {
  const seen = new Set(exclude);
  const real = candidates
    .filter((c) => c.source !== "ai" && !seen.has(c.id) && !seen.has(c.url))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => SOURCE_RANK[a.c.source] - SOURCE_RANK[b.c.source] || landscape(a.c) - landscape(b.c) || a.i - b.i)
    .map((x) => x.c);
  const out: PictureOption[] = [];
  const credits = new Set<string>();
  const urls = new Set<string>();
  for (const pass of [0, 1]) {
    for (const c of real) {
      if (out.length >= n) break;
      if (out.includes(c) || urls.has(c.url)) continue;
      if (pass === 0 && c.credit && credits.has(c.credit)) continue;
      out.push(c);
      urls.add(c.url);
      if (c.credit) credits.add(c.credit);
    }
  }
  for (const c of candidates) {
    if (out.length >= n) break;
    if (c.source === "ai" && !seen.has(c.id)) out.push(c);
  }
  return out;
}

/**
 * v0.37.0 (Olivier 2026-12-02: "We now suggest 3 pictures per post and the user selects one.
 * One from AI, one from library of real pictures (we need one per client), one from their own
 * library"): the 3 options are one of each kind, in that order —
 *   1. AI-generated;
 *   2. a real photo: the client's library pictures added by the Gershon team first, stock photos after;
 *   3. the client's own picture (added by the client on their review link).
 * A kind with nothing to offer is filled by the others (own → real → AI), never left empty.
 */
export function pickMix(p: { ai: PictureOption[]; real: PictureOption[]; own: PictureOption[] }, n = 3): PictureOption[] {
  const pools = [p.ai.slice(), p.real.slice(), p.own.slice()];
  const out: PictureOption[] = [];
  const take = (pool: PictureOption[]) => {
    while (pool.length) {
      const c = pool.shift()!;
      if (!out.some((x) => x.id === c.id || (c.url && x.url === c.url))) return c;
    }
    return null;
  };
  // One of each kind first.
  for (const pool of pools) {
    if (out.length >= n) break;
    const c = take(pool);
    if (c) out.push(c);
  }
  // Gaps: the client's own pictures, then real photos, then AI.
  for (const pool of [pools[2], pools[1], pools[0]]) {
    while (out.length < n) {
      const c = take(pool);
      if (!c) break;
      out.push(c);
    }
  }
  return out;
}

/** What the client (and the team) sees under each option. */
export function optionLabel(o: Pick<PictureOption, "source" | "own">): string {
  if (o.source === "ai") return "AI-generated";
  if (o.source === "library") return o.own ? "From your own library" : "Real photo · your company's library";
  return SOURCE_LABEL[o.source];
}

/** How many AI pictures to make so there are n options. */
export function aiNeeded(real: number, n = 3): number {
  return Math.max(0, n - real);
}

/** The line recorded on the post when an option is chosen. */
export function choiceNote(o: PictureOption, by: string): string {
  if (o.source === "ai") return `${by} chose the AI-generated picture (no real photo matched).`;
  if (o.source === "library") return `${by} chose the client's own picture from the picture library${o.title ? `: ${o.title}` : ""}.`;
  return `${by} chose a real photo — ${SOURCE_LABEL[o.source].replace("Real photo · ", "")}${o.credit ? `, by ${o.credit}` : ""}${o.license ? ` (${o.license})` : ""}: ${o.page}`;
}
