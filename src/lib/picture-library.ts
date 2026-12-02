/**
 * v0.35.0 — DB side of each client's picture library (rules: picture-library-model.ts).
 *
 * Stored in org_settings, no schema change:
 *   pic_lib:<scope>            → LibraryPicture[] JSON (no bytes)
 *   pic_lib_img:<scope>:<id>   → { mime, dataB64, thumbB64 } JSON (the picture ≤ 2048 px JPEG,
 *                                 and a ≤ 480 px JPEG thumbnail for grids and option cards)
 * scope = the client id, or "ws" for the workspace's own posts.
 *
 * Who adds pictures: the Gershon team (Publish → Picture library) and the client's
 * reviewers, signed in with LinkedIn on their review link (/review/<token>/library).
 */
import prisma from "@/lib/db-raw";
import { MEDIA_SELECT, addEvent, markChanged } from "@/lib/publishing";
import {
  addPicture, editPicture, markUsed, nameFromFile, parseLibrary, readDescription, removePicture, tagsFromDescription, normTags,
  type LibraryPicture,
} from "@/lib/picture-library-model";

export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
const MAX_THUMB_BYTES = 400 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif"];

const indexKey = (scope: string) => `pic_lib:${scope}`;
const imageKey = (scope: string, id: string) => `pic_lib_img:${scope}:${id}`;

async function read(orgId: string, key: string): Promise<string | null> {
  const r = await prisma.orgSetting.findUnique({ where: { organizationId_key: { organizationId: orgId, key } } });
  return r?.value ?? null;
}
async function write(orgId: string, key: string, value: string): Promise<void> {
  await prisma.orgSetting.upsert({ where: { organizationId_key: { organizationId: orgId, key } }, create: { organizationId: orgId, key, value }, update: { value } });
}

export async function getLibrary(orgId: string, scope: string): Promise<LibraryPicture[]> {
  return parseLibrary(await read(orgId, indexKey(scope)));
}
async function saveLibrary(orgId: string, scope: string, list: LibraryPicture[]): Promise<void> {
  await write(orgId, indexKey(scope), JSON.stringify(list));
}

/** Picture counts per scope (for the menu / company list). */
export async function libraryCounts(orgId: string): Promise<Record<string, number>> {
  const rows = await prisma.orgSetting.findMany({ where: { organizationId: orgId, key: { startsWith: "pic_lib:" } }, select: { key: true, value: true } });
  const out: Record<string, number> = {};
  for (const r of rows) out[r.key.slice("pic_lib:".length)] = parseLibrary(r.value).length;
  return out;
}

export type PictureBytes = { mime: string; dataB64: string; thumbB64?: string | null };

export async function getPictureBytes(orgId: string, scope: string, id: string): Promise<PictureBytes | null> {
  const raw = await read(orgId, imageKey(scope, id));
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as PictureBytes;
    return v && typeof v.dataB64 === "string" && typeof v.mime === "string" ? v : null;
  } catch {
    return null;
  }
}

function newId(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

const cleanB64 = (s: string | null | undefined) => String(s || "").replace(/^data:[^,]+,/, "");
const sizeOf = (b64: string) => Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

export type NewPicture = {
  dataB64: string; mime: string; thumbB64?: string | null; name?: string; description?: string; tags?: string | string[];
  width?: number | null; height?: number | null; by: string; byClient: boolean;
};

/** Checks an upload; returns the error to show, or null. */
export function checkUpload(p: Partial<NewPicture> | null): string | null {
  const mime = String(p?.mime || "").toLowerCase();
  const data = cleanB64(p?.dataB64);
  if (!IMAGE_TYPES.includes(mime)) return "Use a JPEG, PNG or GIF picture.";
  if (!data || !/^[A-Za-z0-9+/=]+$/.test(data)) return "The picture is empty.";
  if (sizeOf(data) > MAX_PICTURE_BYTES) return "The picture is over 5 MB.";
  const thumb = cleanB64(p?.thumbB64);
  if (thumb && (!/^[A-Za-z0-9+/=]+$/.test(thumb) || sizeOf(thumb) > MAX_THUMB_BYTES)) return "The thumbnail is not valid.";
  return null;
}

/**
 * Workers AI looks at the thumbnail and writes one sentence about it, so the picture can be
 * matched to posts without anyone tagging it. Best-effort: "" when no model answers in time.
 */
export async function describePicture(thumbB64: string): Promise<string> {
  if (!thumbB64) return "";
  const { getAIBinding } = await import("@/lib/content/provider");
  const ai = getAIBinding();
  if (!ai) return "";
  const bin = atob(thumbB64);
  const image = new Array<number>(bin.length);
  for (let i = 0; i < bin.length; i++) image[i] = bin.charCodeAt(i);
  const prompt = "Describe this photo in one sentence for a picture library: who or what is in it, the place and the activity. No guesses about names.";
  for (const model of ["@cf/llava-hf/llava-1.5-7b-hf", "@cf/unum/uform-gen2-qwen-500m"]) {
    try {
      const out = await Promise.race([
        ai.run(model, { image, prompt, max_tokens: 120 }),
        new Promise((r) => setTimeout(() => r(null), 20000)),
      ]);
      const d = readDescription(out);
      if (d.length > 10) return d;
    } catch {
      /* next model */
    }
  }
  return "";
}

export async function addLibraryPicture(orgId: string, scope: string, p: NewPicture): Promise<{ picture?: LibraryPicture; error?: string }> {
  const err = checkUpload(p);
  if (err) return { error: err };
  const data = cleanB64(p.dataB64);
  const thumb = cleanB64(p.thumbB64) || null;
  const list = await getLibrary(orgId, scope);
  let description = String(p.description || "").trim().slice(0, 500);
  let tags = normTags(p.tags);
  let autoDescribed = false;
  if (!description) {
    description = await describePicture(thumb || "").catch(() => "");
    if (description) {
      autoDescribed = true;
      if (!tags.length) tags = tagsFromDescription(description);
    }
  }
  const pic: LibraryPicture = {
    id: newId(),
    name: String(p.name ? nameFromFile(p.name) : "").slice(0, 120),
    description, tags, autoDescribed,
    mime: p.mime.toLowerCase(),
    width: Number.isFinite(p.width) ? Math.round(p.width!) : null,
    height: Number.isFinite(p.height) ? Math.round(p.height!) : null,
    sizeBytes: sizeOf(data),
    by: String(p.by || "").slice(0, 120), byClient: !!p.byClient,
    at: new Date().toISOString(), uses: 0, lastUsedAt: null,
  };
  const r = addPicture(list, pic);
  if (r.error) return { error: r.error };
  // Bytes first: an index line never points at a picture that is not stored.
  await write(orgId, imageKey(scope, pic.id), JSON.stringify({ mime: pic.mime, dataB64: data, thumbB64: thumb }));
  await saveLibrary(orgId, scope, r.list);
  return { picture: pic };
}

export async function editLibraryPicture(orgId: string, scope: string, id: string, patch: { name?: string; description?: string; tags?: string | string[] }): Promise<{ picture?: LibraryPicture; error?: string }> {
  const r = editPicture(await getLibrary(orgId, scope), id, patch);
  if (r.error) return { error: r.error };
  await saveLibrary(orgId, scope, r.list);
  return { picture: r.list.find((x) => x.id === id) };
}

/** Removes it from the library. Posts that already use it keep their own copy. */
export async function deleteLibraryPicture(orgId: string, scope: string, id: string): Promise<LibraryPicture | null> {
  const list = await getLibrary(orgId, scope);
  const gone = list.find((x) => x.id === id) || null;
  if (!gone) return null;
  await saveLibrary(orgId, scope, removePicture(list, id));
  await prisma.orgSetting.deleteMany({ where: { organizationId: orgId, key: imageKey(scope, id) } });
  return gone;
}

export async function markLibraryUse(orgId: string, scope: string, id: string): Promise<void> {
  try {
    await saveLibrary(orgId, scope, markUsed(await getLibrary(orgId, scope), id, new Date().toISOString()));
  } catch {
    /* counting uses never blocks a post */
  }
}

/** Copy a library picture onto a post (it becomes the post's picture). */
export async function attachLibraryPicture(orgId: string, contentId: string, scope: string, id: string, by: string, opts: { note?: boolean; changed?: boolean } = {}): Promise<string | null> {
  const item = await prisma.contentItem.findFirst({ where: { id: contentId, organizationId: orgId }, include: { deliveries: true } });
  if (!item) return "Post not found.";
  if (item.deliveries.some((d) => d.status === "POSTED" || d.status === "POSTING")) return "Already published — the picture can't change now.";
  const pic = (await getLibrary(orgId, scope)).find((x) => x.id === id);
  const bytes = pic ? await getPictureBytes(orgId, scope, id) : null;
  if (!pic || !bytes) return "This picture is not in the library any more.";
  const k = new Uint8Array(16);
  crypto.getRandomValues(k);
  await prisma.contentMedia.deleteMany({ where: { contentId } });
  await prisma.contentMedia.create({
    data: {
      organizationId: orgId, contentId, key: Array.from(k, (x) => x.toString(16).padStart(2, "0")).join(""), position: 0, mime: bytes.mime,
      name: `library-${id}${bytes.mime === "image/png" ? ".png" : bytes.mime === "image/gif" ? ".gif" : ".jpg"}`,
      width: pic.width, height: pic.height, sizeBytes: sizeOf(bytes.dataB64), dataB64: bytes.dataB64,
    },
    select: MEDIA_SELECT,
  });
  await markLibraryUse(orgId, scope, id);
  if (opts.note !== false) await addEvent(orgId, contentId, item.version, "comment", "team", by, libraryNote(pic, by));
  if (opts.changed !== false && ["IN_REVIEW", "APPROVED", "SCHEDULED", "FAILED"].includes(item.status)) await markChanged(orgId, contentId, by, "Picture replaced");
  return null;
}

export function libraryNote(p: Pick<LibraryPicture, "name" | "description">, by: string): string {
  const what = p.name || p.description.slice(0, 80) || "a picture";
  return `${by} used the client's own picture from the picture library: ${what}.`;
}
