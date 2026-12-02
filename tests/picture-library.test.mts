// Run: npx tsx --test tests/picture-library.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import * as lm from "../src/lib/picture-library-model.ts";
import * as po from "../src/lib/picture-options.ts";
import * as ra from "../src/lib/review-access-model.ts";
const L = ((lm as any).default ?? lm) as typeof lm;
const P = ((po as any).default ?? po) as typeof po;
const R = ((ra as any).default ?? ra) as typeof ra;

const pic = (id: string, extra: Partial<lm.LibraryPicture> = {}): lm.LibraryPicture => ({
  id, name: "", description: "", tags: [], mime: "image/jpeg", width: 2048, height: 1365, sizeBytes: 300000,
  by: "Team", byClient: false, at: "2026-12-02T12:00:00Z", uses: 0, lastUsedAt: null, ...extra,
});

test("tags: lower case, split on commas / semicolons / new lines, no duplicates, at most 15", () => {
  assert.deepEqual(L.normTags("Retail, Store front ; Paris\nretail"), ["retail", "store front", "paris"]);
  assert.deepEqual(L.normTags(["A", " a ", "B"]), ["a", "b"]);
  assert.equal(L.normTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, L.MAX_TAGS);
  assert.deepEqual(L.normTags(null), []);
});

test("name from the file: no extension, no camera numbers, no dashes", () => {
  assert.equal(L.nameFromFile("Altavia-team_offsite.jpg"), "Altavia team offsite");
  assert.equal(L.nameFromFile("IMG_2041.JPG"), "");
  assert.equal(L.nameFromFile("IMG_2041 shop window.png"), "shop window");
});

test("library list: newest first, full library refused, edit and remove", () => {
  let list: lm.LibraryPicture[] = [];
  list = L.addPicture(list, pic("aaaaaaaaaaaaaaaa")).list;
  list = L.addPicture(list, pic("bbbbbbbbbbbbbbbb")).list;
  assert.deepEqual(list.map((x) => x.id), ["bbbbbbbbbbbbbbbb", "aaaaaaaaaaaaaaaa"]);
  const full = Array.from({ length: L.MAX_LIBRARY }, (_, i) => pic(i.toString(16).padStart(16, "0")));
  assert.match(L.addPicture(full, pic("cccccccccccccccc")).error || "", /full/);
  const e = L.editPicture(list, "aaaaaaaaaaaaaaaa", { name: " Shop ", description: "A shop", tags: "Retail, shop" });
  assert.equal(e.list.find((x) => x.id === "aaaaaaaaaaaaaaaa")?.name, "Shop");
  assert.deepEqual(e.list.find((x) => x.id === "aaaaaaaaaaaaaaaa")?.tags, ["retail", "shop"]);
  assert.match(L.editPicture(list, "nope", { name: "x" }).error || "", /not in the library/);
  assert.deepEqual(L.removePicture(list, "aaaaaaaaaaaaaaaa").map((x) => x.id), ["bbbbbbbbbbbbbbbb"]);
});

test("editing the description clears the 'described automatically' mark", () => {
  const list = [pic("aaaaaaaaaaaaaaaa", { description: "x", autoDescribed: true })];
  assert.equal(L.editPicture(list, "aaaaaaaaaaaaaaaa", { description: "Our Paris store" }).list[0].autoDescribed, false);
  assert.equal(L.editPicture(list, "aaaaaaaaaaaaaaaa", { name: "n" }).list[0].autoDescribed, true);
});

test("best fit for the post first: tags beat description beat name", () => {
  const list = [
    pic("1111111111111111", { name: "office", description: "people in a meeting room" }),
    pic("2222222222222222", { tags: ["retail", "store shelves"], description: "a supermarket aisle" }),
    pic("3333333333333333", { description: "retail media screens in a store" }),
  ];
  const r = L.rankLibrary(list, "Retail media: why store shelves are the new ad space");
  assert.deepEqual(r.map((x) => x.p.id), ["2222222222222222", "3333333333333333", "1111111111111111"]);
  assert.ok(r[0].score > r[1].score && r[1].score > 0);
  assert.equal(r[2].score, 0); // no match: still listed — the client's photo beats stock
});

test("plural, accents and longer forms still match (retailers / retail, médias / media)", () => {
  assert.ok(L.fitScore(pic("1111111111111111", { tags: ["retail"] }), "What retailers expect in 2027") > 0);
  assert.ok(L.fitScore(pic("1111111111111111", { tags: ["médias"] }), "retail media") > 0);
  assert.equal(L.fitScore(pic("1111111111111111", { tags: ["car"] }), "career advice"), 0); // short words never match a longer one
});

test("equal fit: the least used picture comes first, then the longest unused", () => {
  const list = [
    pic("1111111111111111", { tags: ["team"], uses: 3, lastUsedAt: "2026-11-30T00:00:00Z" }),
    pic("2222222222222222", { tags: ["team"], uses: 1, lastUsedAt: "2026-11-29T00:00:00Z" }),
    pic("3333333333333333", { tags: ["team"], uses: 1, lastUsedAt: "2026-11-01T00:00:00Z" }),
  ];
  assert.deepEqual(L.rankLibrary(list, "our team").map((x) => x.p.id), ["3333333333333333", "2222222222222222", "1111111111111111"]);
  const used = L.markUsed(list, "3333333333333333", "2026-12-02T00:00:00Z");
  assert.equal(used.find((x) => x.id === "3333333333333333")?.uses, 2);
});

test("pictures already shown or already on the post are skipped", () => {
  const list = [pic("1111111111111111"), pic("2222222222222222")];
  assert.deepEqual(L.rankLibrary(list, "x", ["1111111111111111"]).map((x) => x.p.id), ["2222222222222222"]);
});

test("option ids: lib:<scope>:<id> round trip, anything else refused", () => {
  const id = L.libraryOptionId("cl_123", "abcdef0123456789");
  assert.deepEqual(L.parseLibraryOptionId(id), { scope: "cl_123", id: "abcdef0123456789" });
  assert.equal(L.parseLibraryOptionId("unsplash:123"), null);
  assert.equal(L.parseLibraryOptionId("lib:x:../../etc"), null);
  assert.equal(L.libraryScope(null), "ws");
  assert.equal(L.libraryScope("c1"), "c1");
});

test("Workers AI description is read from either answer shape; tags come from its words", () => {
  assert.equal(L.readDescription({ description: "  A team  in an office. " }), "A team in an office.");
  assert.equal(L.readDescription({ response: "A store" }), "A store");
  assert.equal(L.readDescription(null), "");
  assert.deepEqual(L.tagsFromDescription("A retail store manager checking shelves"), ["retail", "store", "manager", "checking", "shelves"]);
});

test("parse: bad JSON or bad rows give an empty / filtered library", () => {
  assert.deepEqual(L.parseLibrary("not json"), []);
  assert.equal(L.parseLibrary(JSON.stringify([pic("1111111111111111"), { id: 3 }])).length, 1);
});

test("picture options: the client's picture ranks first and is labelled", () => {
  assert.ok(P.SOURCE_RANK.library < P.SOURCE_RANK.unsplash);
  assert.equal(P.SOURCE_LABEL.library, "Client's own picture");
  const o = { id: "lib:c1:abcdef0123456789", source: "library" as const, thumb: "", url: "", width: 1, height: 1, title: "Paris store", credit: "", license: "", page: "" };
  assert.equal(P.choiceNote(o, "Aina"), "Aina chose the client's own picture from the picture library: Paris store.");
});

test("sign-in can come back to the library page, nothing else new", () => {
  assert.equal(R.safeNext("/review/906bb06425c134135b5d9338657a5d1d7664/library"), "/review/906bb06425c134135b5d9338657a5d1d7664/library");
  assert.equal(R.safeNext("/review/906bb06425c134135b5d9338657a5d1d7664/other"), null);
  assert.equal(R.safeNext("//evil.com/review/x/library"), null);
});
