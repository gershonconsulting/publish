/**
 * v0.35.0 — each client's own picture library (Olivier 2026-12-02: "for them to store
 * their own library of pictures so we can use their pictures rather than ours. And then
 * we pick and choose from the content which one is the most appropriate").
 *
 * Pure rules only (no DB, no network) so they can be tested:
 *   - the library list (add / edit / remove, limits);
 *   - rankLibrary(): which of the client's pictures fits a post best (post words vs the
 *     picture's tags, description and name), spreading use so the same photo is not on
 *     every post.
 *
 * The client's pictures come BEFORE any stock photo or AI picture when a post's picture
 * options are prepared (lib/picture-options-db.ts).
 */
import { keywordsFor } from "./picture-options";

export const MAX_LIBRARY = 300;
export const MAX_TAGS = 15;

export type LibraryPicture = {
  id: string;
  name: string;
  description: string;
  tags: string[];
  mime: string;
  width: number | null;
  height: number | null;
  sizeBytes: number;
  /** Who added it: a team member's name, or the client's LinkedIn name. */
  by: string;
  byClient: boolean;
  at: string;
  /** How many posts used it, and when last — to spread pictures across posts. */
  uses: number;
  lastUsedAt: string | null;
  /** The description was written by Workers AI from the picture (team or client can edit it). */
  autoDescribed?: boolean;
};

/** Library scope: the client id, or "ws" for the workspace's own posts. */
export function libraryScope(clientId: string | null | undefined): string {
  return clientId || "ws";
}

/** Option id of a library picture in the picture options: lib:<scope>:<picture id>. */
export function libraryOptionId(scope: string, id: string): string {
  return `lib:${scope}:${id}`;
}
export function parseLibraryOptionId(optionId: string): { scope: string; id: string } | null {
  const m = /^lib:([^:]+):([a-f0-9]{8,32})$/.exec(optionId || "");
  return m ? { scope: m[1], id: m[2] } : null;
}

export function parseLibrary(raw: string | null | undefined): LibraryPicture[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string" && typeof x.mime === "string") : [];
  } catch {
    return [];
  }
}

/** "Retail, store front ; Paris" → ["retail", "store front", "paris"] (lower case, no duplicates, ≤ 15). */
export function normTags(input: string | string[] | null | undefined): string[] {
  const parts = Array.isArray(input) ? input : String(input || "").split(/[,;\n#]+/);
  const out: string[] = [];
  for (const p of parts) {
    const t = String(p || "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 40);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

/** "IMG_2041 Altavia-team_offsite.jpg" → "Altavia team offsite". */
export function nameFromFile(file: string): string {
  return String(file || "")
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/\b(img|dsc|dscn|pxl|photo|image)[-_ ]?\d+\b/gi, " ")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function addPicture(list: LibraryPicture[], p: LibraryPicture): { list: LibraryPicture[]; error?: string } {
  if (list.length >= MAX_LIBRARY) return { list, error: `The library is full (${MAX_LIBRARY} pictures) — remove some first.` };
  return { list: [p, ...list.filter((x) => x.id !== p.id)] };
}

export function editPicture(list: LibraryPicture[], id: string, patch: { name?: string; description?: string; tags?: string | string[] }): { list: LibraryPicture[]; error?: string } {
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return { list, error: "This picture is not in the library any more." };
  const cur = list[i];
  const next: LibraryPicture = {
    ...cur,
    ...(patch.name !== undefined ? { name: String(patch.name).trim().slice(0, 120) } : {}),
    ...(patch.description !== undefined ? { description: String(patch.description).trim().slice(0, 500), autoDescribed: false } : {}),
    ...(patch.tags !== undefined ? { tags: normTags(patch.tags) } : {}),
  };
  const out = list.slice();
  out[i] = next;
  return { list: out };
}

export function removePicture(list: LibraryPicture[], id: string): LibraryPicture[] {
  return list.filter((x) => x.id !== id);
}

export function markUsed(list: LibraryPicture[], id: string, at: string): LibraryPicture[] {
  return list.map((x) => (x.id === id ? { ...x, uses: (x.uses || 0) + 1, lastUsedAt: at } : x));
}

/** Simple English/French stem: lower case, no accents, no plural s/x. */
function stem(w: string): string {
  const s = w.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return s.length > 4 && /[sx]$/.test(s) ? s.slice(0, -1) : s;
}
function words(text: string): string[] {
  return keywordsFor(text, 40).split(/\s+/).filter(Boolean).map(stem);
}
function same(a: string, b: string): boolean {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 5 && l.startsWith(s);
}

/** How well a picture fits a post: each post word found in tags counts 3, description 2, name 1. */
export function fitScore(p: LibraryPicture, idea: string): number {
  const want = Array.from(new Set(words(idea))).slice(0, 15);
  if (!want.length) return 0;
  const fields: [string[], number][] = [
    [words(p.tags.join(" ")), 3],
    [words(p.description || ""), 2],
    [words(p.name || ""), 1],
  ];
  let score = 0;
  for (const w of want) {
    let best = 0;
    for (const [ws, weight] of fields) if (weight > best && ws.some((x) => same(x, w))) best = weight;
    score += best;
  }
  return score;
}

/**
 * The client's pictures, best fit for the post first. Pictures that match nothing still
 * come after the matching ones (the client's own photo beats a stock photo); among equal
 * fits the least used, then the longest unused, comes first.
 */
export function rankLibrary(list: LibraryPicture[], idea: string, exclude: string[] = []): { p: LibraryPicture; score: number }[] {
  const skip = new Set(exclude);
  return list
    .filter((p) => !skip.has(p.id))
    .map((p, i) => ({ p, score: fitScore(p, idea), i }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.p.uses || 0) - (b.p.uses || 0) ||
        (a.p.lastUsedAt || "").localeCompare(b.p.lastUsedAt || "") ||
        a.i - b.i,
    )
    .map(({ p, score }) => ({ p, score }));
}

/** Tags from a description written by Workers AI: its main words. */
export function tagsFromDescription(description: string): string[] {
  return normTags(keywordsFor(description, 8).split(/\s+/));
}

/** A Workers AI vision answer → a short description (or ""). */
export function readDescription(out: unknown): string {
  const d = out && typeof out === "object" ? (out as { description?: unknown; response?: unknown }).description ?? (out as { response?: unknown }).response : out;
  return typeof d === "string" ? d.replace(/\s+/g, " ").trim().slice(0, 500) : "";
}
