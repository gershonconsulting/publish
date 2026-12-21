// Run: npx tsx --test tests/client-ended.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/lib/client-ended-model.ts";
const { clientIdOfKey, endedKey, endedMessage, makeEnded, nameKey, notEndedWhere, parseEnded, registryEnded, sameCompany } = ((m as any).default ?? m) as typeof m;

test("key round trip", () => {
  assert.equal(clientIdOfKey(endedKey("abc")), "abc");
  assert.equal(clientIdOfKey("client_ended:"), null);
  assert.equal(clientIdOfKey("kb:abc"), null);
});

test("stored value parsed, junk refused", () => {
  const info = makeEnded("Olivier Attia", "  campaign ended ", new Date("2026-12-21T15:00:00Z"));
  const back = parseEnded(JSON.stringify(info));
  assert.deepEqual(back, { since: "2026-12-21T15:00:00.000Z", by: "Olivier Attia", reason: "campaign ended", unscheduled: undefined });
  assert.equal(parseEnded(null), null);
  assert.equal(parseEnded("not json"), null);
  assert.equal(parseEnded(JSON.stringify({ by: "x" })), null);
  assert.equal(parseEnded(JSON.stringify({ since: "2026-12-01T00:00:00Z" }))!.by, "Gershon team");
});

test("refusal names the company and the New York day", () => {
  const msg = endedMessage("Enzymicals AG", { since: "2026-12-02T03:00:00Z", by: "Client registry" });
  assert.match(msg, /We stopped working with Enzymicals AG on 1 Dec 2026/);
  assert.match(msg, /Working with them again/);
});

test("where fragment leaves ended ids out, empty when none", () => {
  assert.deepEqual(notEndedWhere([]), {});
  assert.deepEqual(notEndedWhere(["a", "b", "a"]), { NOT: { id: { in: ["a", "b"] } } });
});

test("registry statuses", () => {
  assert.equal(registryEnded("former"), true);
  assert.equal(registryEnded("Ended"), true);
  assert.equal(registryEnded("active"), false);
  assert.equal(registryEnded(""), false);
});

test("registry names match Publish companies", () => {
  assert.equal(nameKey("Enzymicals AG"), "enzymicals");
  assert.equal(sameCompany({ company: "Enzymicals AG" }, { name: "Enzymicals" }), true);
  assert.equal(sameCompany({ company: "Urban Factory" }, { name: "UrbanFactory" }), true);
  assert.equal(sameCompany({ company: "PhiTech Bioinformatics" }, { name: "PhiTech" }), true);
  assert.equal(sameCompany({ company: "Valos" }, { name: "Altavia" }), false);
  assert.equal(sameCompany({ company: "APM" }, { name: "APM Music" }), false); // too short to match on a prefix
  // work-email domain vs website; free mail never counts
  assert.equal(sameCompany({ company: "Old name", emails: ["david@enzymicals.com"] }, { name: "Enzy", website: "https://www.enzymicals.com" }), true);
  assert.equal(sameCompany({ company: "Old name", emails: ["someone@gmail.com"] }, { name: "Enzy", website: "gmail.com" }), false);
});
