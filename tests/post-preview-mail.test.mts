// Run: npx tsx --test tests/post-preview-mail.test.mts
// v0.33.0 — client review emails show the post as it will look, picture included (Olivier 2026-12-01).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/lib/post-preview-mail.ts";
const { postPreviewHtml, postsPreviewHtml, previewAuthor, mediaUrl } = ((m as any).default ?? m) as typeof m;

const O = { origin: "https://publish.gershon.ai", author: "Alexandre Rouleau", authorSub: "Altavia", reviewToken: "tok123" };
const long = "In 2027, putting more screens in stores won't be enough.\n\n" + "x".repeat(1400) + "\n\nWhat would make your in-store media worth it?";

test("picture is in the email as an absolute image", () => {
  const h = postPreviewHtml({ id: "p1", text: "Hello", media: [{ id: "m1", key: "a".repeat(32) }] }, 0, O);
  assert.ok(h.includes(`<img src="https://publish.gershon.ai/api/media/m1?k=${"a".repeat(32)}"`));
  assert.equal(mediaUrl(O.origin, { id: "m1", key: "k" }), "https://publish.gershon.ai/api/media/m1?k=k");
});

test("full text, no cut at 1200 characters (Altavia v7 ended 'What would make your i')", () => {
  const h = postPreviewHtml({ id: "p1", text: long, media: [] }, 0, O);
  assert.ok(h.includes("worth it?"));
});

test("author line: person for a personal profile, company otherwise", () => {
  assert.deepEqual(previewAuthor("Altavia", "Alexandre Rouleau", "https://www.linkedin.com/in/alexandre-rouleau-7141544"), { author: "Alexandre Rouleau", authorSub: "Altavia" });
  assert.deepEqual(previewAuthor("WALLIX", "Jean-Noël", "https://www.linkedin.com/company/wallix"), { author: "WALLIX", authorSub: null });
  assert.ok(postPreviewHtml({ id: "p", text: "t" }, 0, O).includes("Alexandre Rouleau"));
});

test("pictures to choose: the 3 options are shown through the review token", () => {
  const h = postPreviewHtml({ id: "p9", text: "t", choices: [{ id: "c1" }, { id: "c2" }, { id: "c3" }] }, 0, O);
  assert.ok(h.includes("Choose the picture"));
  assert.ok(h.includes("https://publish.gershon.ai/api/review/tok123/picture/p9/c3"));
});

test("text is escaped; X version shown only when different", () => {
  const h = postPreviewHtml({ id: "p", text: "<b>hi</b>", textX: "short X", platforms: "LINKEDIN,TWITTER" }, 0, O);
  assert.ok(h.includes("&lt;b&gt;hi&lt;/b&gt;"));
  assert.ok(h.includes("X version"));
  assert.ok(!postPreviewHtml({ id: "p", text: "same", textX: "same", platforms: "LINKEDIN,TWITTER" }, 0, O).includes("X version"));
});

test("numbered day in New York, one card per post", () => {
  const h = postsPreviewHtml([
    { id: "a", text: "one", scheduledAt: new Date("2026-12-02T14:00:00Z") },
    { id: "b", text: "two", scheduledAt: new Date("2026-12-03T14:00:00Z") },
  ], O);
  assert.ok(h.includes("1. Wednesday, December 2") && h.includes("2. Thursday, December 3"));
});
