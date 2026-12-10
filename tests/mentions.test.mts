// Run: npx tsx --test tests/mentions.test.mts
// v0.33.0 — "@" page mentions in the post editor (LinkedIn first).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/lib/mentions-model.ts";
import * as t from "../src/lib/company-tag.ts";
const {
  activeQuery, cleanMentions, mentionReport, rankCandidates, usedMentions, vanityGuesses, vanityFromUrl, pageIdFromUrl, isPageUrl,
} = ((m as any).default ?? m) as typeof m;
const { liCommentary, liSegments } = ((t as any).default ?? t) as typeof t;

const ALT = { name: "Altavia", urn: "urn:li:organization:111", network: "LINKEDIN" as const };
const ALTNA = { name: "Altavia North America", urn: "urn:li:organization:222", network: "LINKEDIN" as const };

test("the query being typed after @ (spaces allowed, e-mails ignored)", () => {
  assert.deepEqual(activeQuery("Hello @Alt", 10), { start: 6, query: "Alt" });
  assert.deepEqual(activeQuery("Hello @Altavia No", 17), { start: 6, query: "Altavia No" });
  assert.deepEqual(activeQuery("@", 1), { start: 0, query: "" });
  assert.equal(activeQuery("mail me at a@b.com", 18), null);
  assert.equal(activeQuery("Hi @Alt\nnext", 12), null);
  assert.equal(activeQuery("no tag here", 5), null);
});

test("cleanMentions keeps valid LinkedIn pages, one per name", () => {
  const c = cleanMentions([ALT, { name: "x", urn: "bad" }, { name: "", urn: "urn:li:organization:5" }, { ...ALT, urn: "333" }, null]);
  assert.deepEqual(c, [{ name: "Altavia", urn: "urn:li:organization:333", network: "LINKEDIN", vanity: null, logo: null }]);
  assert.deepEqual(cleanMentions("nope"), []);
});

test("only mentions still written in the text are kept", () => {
  assert.deepEqual(usedMentions("Thanks @Altavia!", [ALT, ALTNA]).map((x) => x.name), ["Altavia"]);
  assert.deepEqual(usedMentions("Thanks @AltaviaGroup", [ALT]), []);
});

test("report: picked pages are real tags, typed names without a pick are plain text", () => {
  const r = mentionReport("With @Altavia North America and @Acme team. Mail a@b.com", [ALT, ALTNA]);
  assert.deepEqual(r.linked.map((x) => x.name), ["Altavia North America"]);
  assert.deepEqual(r.plain, ["Acme"]);
  // The company's own tag counts as real when its page id is known.
  assert.deepEqual(mentionReport("Hi @Altavia", [], [ALT]).plain, []);
  assert.deepEqual(mentionReport("Hi @Altavia", []).plain, ["Altavia"]);
});

test("ranking: exact and prefix first, one entry per page, page address search", () => {
  const list = [
    { ...ALTNA, source: "linkedin" as const, vanity: "altavia-na" },
    { ...ALT, source: "client" as const, vanity: "altavia" },
    { ...ALT, source: "learned" as const, vanity: null },
    { name: "Groupe Altavia", urn: "urn:li:organization:9", network: "LINKEDIN" as const, source: "used" as const },
    { name: "Acme", urn: "urn:li:organization:8", network: "LINKEDIN" as const, source: "used" as const },
  ];
  const r = rankCandidates("altavia", list);
  assert.deepEqual(r.map((x) => x.urn), ["urn:li:organization:111", "urn:li:organization:222", "urn:li:organization:9"]);
  assert.deepEqual(rankCandidates("linkedin.com/company/altavia-na", list).map((x) => x.name), ["Altavia North America"]);
});

test("vanity guesses for the LinkedIn lookup", () => {
  assert.deepEqual(vanityGuesses("Altavia North"), ["altavia-north", "altavianorth", "altavia"]);
  assert.deepEqual(vanityGuesses("https://www.linkedin.com/company/wallix/about"), ["wallix"]);
  assert.equal(vanityFromUrl("linkedin.com/company/123456"), null);
  assert.deepEqual(vanityGuesses("a"), []);
});

test("publishing: the longest picked name becomes the LinkedIn mention", () => {
  const out = liCommentary("Hi @Altavia North America!", [ALT, ALTNA]);
  assert.equal(out, "Hi @[Altavia North America](urn:li:organization:222)!");
  assert.deepEqual(liSegments("Hi @Altavia North America!", ["Altavia", "Altavia North America"]), [
    { text: "Hi " }, { mention: "Altavia North America" }, { text: "!" },
  ]);
});

test("v0.36.1 — pasted page addresses: by name or by page id", () => {
  assert.deepEqual(vanityGuesses("Altavia"), ["altavia"]);
  assert.deepEqual(vanityGuesses("https://www.linkedin.com/company/altavia/"), ["altavia"]);
  assert.deepEqual(vanityGuesses("linkedin.com/showcase/altavia-retail"), ["altavia-retail"]);
  assert.equal(pageIdFromUrl("https://www.linkedin.com/company/1234567/"), "1234567");
  assert.equal(pageIdFromUrl("linkedin.com/company/altavia"), null);
  assert.deepEqual(vanityGuesses("linkedin.com/company/1234567"), []);
  assert.equal(isPageUrl("linkedin.com/company/1234567"), true);
  assert.equal(isPageUrl("Altavia"), false);
  // The page found by id is the one offered for a pasted numeric address.
  const found = rankCandidates("linkedin.com/company/111", [
    { ...ALT, vanity: "altavia", source: "linkedin" },
    { ...ALTNA, source: "linkedin" },
  ]);
  assert.deepEqual(found.map((c) => c.name), ["Altavia"]);
  // A pasted vanity address offers the page LinkedIn returned for it.
  const byName = rankCandidates("https://www.linkedin.com/company/altavia/", [{ ...ALT, vanity: "altavia", source: "linkedin" }]);
  assert.equal(byName[0]?.urn, "urn:li:organization:111");
});
