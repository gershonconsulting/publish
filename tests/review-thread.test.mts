// Run: npx tsx --test tests/review-thread.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/lib/review-thread.ts";
const { clientVisibleEvents, CLIENT_MESSAGE, audienceOf, kindFor, canSwitchAudience } = ((m as any).default ?? m) as typeof m;

let t = 0;
const ev = (kind: string, authorRole: string, body: string | null, authorName: string | null = "X") =>
  ({ id: String(++t), authorName, authorRole, kind, body, version: 1, createdAt: new Date(Date.UTC(2026, 10, 10, 0, t)).toISOString() });

test("internal exchange (team comments + revisions from them) is hidden", () => {
  const out = clientVisibleEvents([
    ev("comment", "team", "An actual photograph of Alexandre", "Olivier Attia"),
    ev("revised", "team", "New version 2 written from Olivier Attia's comment", "Intelligence"),
    ev("comment", "team", "You can put the old visual back.", "Olivier Attia"),
    ev("revised", "team", "New version 4 written from Olivier Attia's comment", "Intelligence"),
    ev("edited", "team", "x"),
  ]);
  assert.deepEqual(out, []);
});

test("external exchange with the client stays visible", () => {
  const out = clientVisibleEvents([
    ev("submitted", "team", "batch:Altavia — Nov", "Olivier"),
    ev("comment", "team", "internal note", "Olivier"),
    ev("comment", "client", "Please change the picture", "Alexandre"),
    ev("revised", "team", "New version 2 written from Alexandre's comment", "Intelligence"),
    ev("comment", "team", "internal again", "Olivier"),
    ev("revised", "team", "New version 3 written from Olivier's comment", "Intelligence"),
    ev("approved", "client", null, "Alexandre"),
  ]);
  assert.deepEqual(out.map((e) => e.kind), ["submitted", "comment", "revised", "approved"]);
  assert.equal(out[0].body, "batch:Altavia — Nov");
  assert.equal(out[1].body, "Please change the picture");
  assert.match(out[2].body!, /Alexandre/);
});

test("a team message to the client is shown in order; notes around it are not", () => {
  const out = clientVisibleEvents([
    ev("comment", "team", "internal note", "Olivier"),
    ev(CLIENT_MESSAGE, "team", "Is this photo OK for you?", "Olivier Attia"),
    ev("comment", "client", "Yes, thank you", "Alexandre"),
    ev(CLIENT_MESSAGE, "team", "Great, we keep it", "Olivier Attia"),
    ev("comment", "team", "internal again", "Aina"),
  ]);
  assert.deepEqual(out.map((e) => e.body), ["Is this photo OK for you?", "Yes, thank you", "Great, we keep it"]);
  assert.equal(out[0].authorName, "Olivier Attia");
});

test("only an explicit choice makes a comment visible to the client", () => {
  for (const x of [undefined, null, "", "CLIENT", true, "internal"]) assert.equal(kindFor(audienceOf(x)), "comment");
  assert.equal(kindFor(audienceOf("client")), CLIENT_MESSAGE);
});

test("team comments can be shared or hidden; client comments and system notes cannot", () => {
  const c = (kind: string, authorRole: string, authorName: string | null) => canSwitchAudience({ kind, authorRole, authorName });
  assert.equal(c("comment", "team", "Olivier Attia"), true);
  assert.equal(c(CLIENT_MESSAGE, "team", "Olivier Attia"), true);
  assert.equal(c("comment", "client", "Alexandre"), false);
  assert.equal(c("comment", "team", "Publishing"), false);
  assert.equal(c("previous_version", "team", "Olivier Attia"), false);
});
