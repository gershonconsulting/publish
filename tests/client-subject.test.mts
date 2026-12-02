// Run: npx tsx --test tests/client-subject.test.mts
// v0.16.1 — client validation email subject (Olivier, 2026-11-10).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/lib/publishing-mail.ts";
const { clientSubject, numberedSubject, internalSubject, pubSubject, warn, nyShort } = ((m as any).default ?? m) as typeof m;

// v0.34.1 — Gershon.AI subject standard (Olivier "OK all" 2026-12-01):
// "TOOL by Gershon.AI - CLIENT - What - el1 · el2"; CLIENT is a company, never a person.
test("Altavia example: company alone, first name moves to the elements", () => {
  assert.equal(clientSubject("Altavia", "Alexandre Rouleau", new Date("2026-11-16T14:00:00Z")), "Publish by Gershon.AI - Altavia - November 2026 posts for review - Alexandre");
});
test("month is the posting month in New York, not UTC", () => {
  assert.equal(clientSubject("WALLIX", null, new Date("2026-12-01T03:00:00Z")), "Publish by Gershon.AI - WALLIX - November 2026 posts for review");
});
test("ready-made month label (Autopilot) + post count", () => {
  assert.equal(clientSubject("Linalysis", "", "December 2026", ["20 posts"]), "Publish by Gershon.AI - Linalysis - December 2026 posts for review - 20 posts");
});
test("no company name falls back, never empty; a '(Person)' in the company is dropped", () => {
  assert.equal(clientSubject(null, null, new Date("2026-11-10T12:00:00Z")), "Publish by Gershon.AI - Your company - November 2026 posts for review");
  assert.equal(clientSubject("Altavia (Alexandre)", "Alexandre", "December 2026"), "Publish by Gershon.AI - Altavia - December 2026 posts for review - Alexandre");
});
test("internal emails: no [PUB-xxx] prefix any more, standard wrapper, idempotent", () => {
  assert.equal(numberedSubject("INVENTORY", "Content inventory"), "Publish by Gershon.AI - All clients - Content inventory");
  assert.equal(internalSubject("INVENTORY", "[PUB-201] Content inventory"), "Publish by Gershon.AI - All clients - Content inventory");
  const s = pubSubject("Altavia", "Ready for publishing", ["6 posts validated"]);
  assert.equal(internalSubject("READY_FOR_PUBLISHING", s), s);
  assert.equal(internalSubject("REVIEW_BATCH", "", "Altavia"), "Publish by Gershon.AI - Altavia - Batch of posts to review");
});

// v0.23.2 — Olivier 2026-11-23: new subject prefix + the posts' text in the email.
const { postsDigestHtml } = ((m as any).default ?? m) as typeof m;
test("Olivier's example (2026-12-02): today's Altavia mail in the standard", () => {
  assert.equal(clientSubject("Altavia", "Alexandre Rouleau", "December 2026", ["6 posts"]), "Publish by Gershon.AI - Altavia - December 2026 posts for review - Alexandre · 6 posts");
});
test("pubSubject: All clients by default, Gershon Consulting for own ops, ⚠ for problems", () => {
  assert.equal(pubSubject(null, `Posts not published ${nyShort(Date.UTC(2026, 11, 1, 18))}`, [warn("13 posts")]), "Publish by Gershon.AI - All clients - Posts not published Dec 1 - ⚠ 13 posts");
  assert.equal(pubSubject("Gershon Consulting", "Feature status Nov 23–29, 2026", ["🔴 1 started"]), "Publish by Gershon.AI - Gershon Consulting - Feature status Nov 23–29, 2026 - 🔴 1 started");
  assert.equal(warn("⚠ x"), "⚠ x");
  assert.equal(pubSubject("  ", "Ready for publishing", [null, "", "2 posts validated"]), "Publish by Gershon.AI - All clients - Ready for publishing - 2 posts validated");
});
test("no subject anywhere starts with a [PUB-] / TEST / Held prefix", () => {
  for (const s of [clientSubject("Altavia", "A", "December 2026"), internalSubject("SWEEP_DIGEST", "[PUB-212] 13 posts did not go out today")]) {
    assert.ok(s.startsWith("Publish by Gershon.AI - "), s);
    assert.ok(!/\[PUB-|\bTEST\b|\[Held/.test(s), s);
  }
});
test("PUB-102 body shows each post's full text and its day, not just the title", () => {
  const html = postsDigestHtml([
    { title: "10-12", text: "Retail media is moving in-store.\nHere is why <it> matters & what to do.", scheduledAt: new Date("2026-12-10T14:00:00Z") },
    { title: "11-12", text: "Second post", scheduledAt: new Date("2026-12-11T14:00:00Z") },
  ]);
  assert.match(html, /Retail media is moving in-store\.\nHere is why &lt;it&gt; matters &amp; what to do\./);
  assert.match(html, /1\. Thursday, December 10/);
  assert.match(html, /2\. Friday, December 11/);
  assert.match(html, /Second post/);
});
test("long posts are cut, no date falls back to title", () => {
  const html = postsDigestHtml([{ title: "Draft A", text: "x".repeat(2000), scheduledAt: null }], 100);
  assert.match(html, /1\. Draft A/);
  assert.ok(html.includes("x".repeat(100) + "…") && !html.includes("x".repeat(101)));
});

test("plain subjects from publishing.ts / autopilot.ts mapped to the standard", () => {
  assert.equal(internalSubject("READY_FOR_PUBLISHING", "Ready for publishing: 6 posts validated — Altavia"), "Publish by Gershon.AI - Altavia - Ready for publishing - 6 posts validated");
  assert.equal(internalSubject("READY_FOR_PUBLISHING", "Ready for publishing: 3 posts validated — Altavia, WALLIX"), "Publish by Gershon.AI - All clients - Ready for publishing - 3 posts validated · Altavia · WALLIX");
  assert.equal(internalSubject("AUTOPILOT_TEAM_CHECK", "Autopilot: Altavia — December 2026 to check before the client"), "Publish by Gershon.AI - Altavia - Autopilot December 2026 posts to check before the client");
  assert.equal(internalSubject("AUTOPILOT_REWROTE", "Autopilot rewrote 1 post from your comments"), "Publish by Gershon.AI - All clients - Autopilot rewrote posts from comments - 1 post");
  assert.equal(internalSubject("AUTOPILOT_SCHEDULE_FAILED", "Autopilot could not schedule some approved posts"), "Publish by Gershon.AI - All clients - Autopilot could not schedule approved posts - ⚠ action needed");
});
