// Run: npx tsx --test tests/review-access.test.mts
// v0.34.0 — review links: LinkedIn sign-in, access check, log.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/lib/review-access-model.ts";
import * as s from "../src/lib/reviewer-session.ts";
const M = ((m as any).default ?? m) as typeof m;
const S = ((s as any).default ?? s) as typeof s;

const alex = { sub: "li-alex", email: "ARouleau@Altavia.co", name: "Alexandre Rouleau", picture: null };
const rules = M.rulesFrom(["arouleau@altavia.co"]);

test("not signed in → sign in; team → preview on a client link, full use on an internal link", () => {
  assert.deepEqual(M.decide(null, null, "client", rules), { kind: "sign_in" });
  assert.deepEqual(M.decide(null, { name: "Olivier Attia" }, "client", rules), { kind: "team", name: "Olivier Attia", canAct: false });
  assert.deepEqual(M.decide(alex, { name: "Olivier Attia" }, "internal", rules), { kind: "team", name: "Olivier Attia", canAct: true });
  assert.equal(M.decide(alex, null, "internal", rules).kind, "denied");
});

test("the reviewer email and its company domain open the client link; gmail does not", () => {
  assert.deepEqual(M.decide(alex, null, "client", rules), { kind: "client", name: "Alexandre Rouleau", canAct: true, matched: "email" });
  const colleague = { sub: "x", email: "jane@altavia.co", name: "Jane", picture: null };
  assert.equal((M.decide(colleague, null, "client", rules) as any).matched, "domain");
  const stranger = { sub: "y", email: "someone@gmail.com", name: "Some One", picture: null };
  assert.deepEqual(M.decide(stranger, null, "client", rules), { kind: "denied", refused: false });
  // A gmail reviewer does not open the door to every gmail account.
  const g = M.rulesFrom(["boss@gmail.com"]);
  assert.deepEqual(g.domains, []);
  assert.equal(M.decide(stranger, null, "client", g).kind, "denied");
  // No email from LinkedIn → only a hand-allowed person gets in.
  assert.equal(M.decide({ ...alex, email: null }, null, "client", rules).kind, "denied");
});

test("allowed / refused by hand", () => {
  const stranger = { sub: "y", email: "someone@gmail.com", name: "Some One", picture: null };
  let st: m.AccessState = { ...M.EMPTY_RULES, requests: [] };
  const r1 = M.addRequest(st, { sub: "y", name: "Some One", email: "someone@gmail.com", picture: null, at: "2026-12-01T00:00:00Z", link: "Posts review", path: "/review/x" });
  assert.equal(r1.isNew, true);
  assert.equal(M.addRequest(r1.state, { ...r1.state.requests[0] }).isNew, false); // the team is told once
  st = M.grant(r1.state, "y");
  assert.deepEqual(st.requests, []);
  assert.equal((M.decide(stranger, null, "client", M.rulesFrom([], st)) as any).matched, "person");
  st = M.refuse(st, "y");
  assert.deepEqual(M.decide(stranger, null, "client", M.rulesFrom([], st)), { kind: "denied", refused: true });
  assert.equal(M.addRequest(st, r1.state.requests[0]).isNew, false);
  st = M.removePerson(st, "y");
  assert.equal(M.decide(stranger, null, "client", M.rulesFrom([], st)).kind, "denied");
});

test("log: newest first, capped, openings not repeated within 30 minutes", () => {
  const who = { name: "A", email: "a@x.co", sub: "a", via: "linkedin" as const };
  let log: m.LogEntry[] = [];
  log = M.appendLog(log, { at: "2026-12-01T10:00:00Z", event: "opened", link: "Posts review", who });
  log = M.appendLog(log, { at: "2026-12-01T10:10:00Z", event: "opened", link: "Posts review", who });
  assert.equal(log.length, 1);
  log = M.appendLog(log, { at: "2026-12-01T10:11:00Z", event: "approved", link: "Posts review", who, ids: ["p1"] });
  log = M.appendLog(log, { at: "2026-12-01T10:12:00Z", event: "approved", link: "Posts review", who, ids: ["p2"] });
  log = M.appendLog(log, { at: "2026-12-01T10:45:00Z", event: "opened", link: "Posts review", who });
  assert.deepEqual(log.map((e) => e.event), ["opened", "approved", "approved", "opened"]);
  assert.equal(M.appendLog(log, { at: "2026-12-01T11:00:00Z", event: "commented", link: "x", who }, 3).length, 3);
  const v = M.verifiedApprovals([...log, { at: "x", event: "approved", link: "x", who: { ...who, via: "team" }, ids: ["p9"] }]);
  assert.equal(v.has("p1") && v.has("p2"), true);
  assert.equal(v.has("p9"), false);
  assert.deepEqual(M.parseLog("not json"), []);
});

test("sign-in may only return to a review page", () => {
  assert.equal(M.safeNext("/review/906bb06425c134135b5d9338657a5d1d7664?batch=Altavia%20Dec"), "/review/906bb06425c134135b5d9338657a5d1d7664?batch=Altavia%20Dec");
  assert.equal(M.safeNext("/kb-review/kc_239c59eb5c00cc8a2cd04112f83afe61c3f1"), "/kb-review/kc_239c59eb5c00cc8a2cd04112f83afe61c3f1");
  assert.equal(M.safeNext("https://evil.com/review/x"), null);
  assert.equal(M.safeNext("//evil.com/review/x"), null);
  assert.equal(M.safeNext("/dashboard"), null);
  assert.equal(M.normDomain("https://www.Altavia.co/"), "altavia.co");
  assert.equal(M.normDomain("gmail.com"), null);
});

test("reviewer cookie: signed, tamper-proof, expires", async () => {
  const c = await S.signReviewer(alex, "secret", 1000);
  const r = await S.readReviewer(c, "secret", 2000);
  assert.equal(r?.sub, "li-alex");
  assert.equal(r?.name, "Alexandre Rouleau");
  assert.equal(await S.readReviewer(c, "other-secret", 2000), null);
  const [body, sig] = c.split(".");
  const forged = btoa(JSON.stringify({ sub: "li-olivier", exp: 9e15 })).replace(/=+$/, "") + "." + sig;
  assert.equal(await S.readReviewer(forged, "secret", 2000), null);
  assert.equal(await S.readReviewer(`${body}.${sig}`, "secret", 1000 + S.REVIEWER_MAX_AGE * 1000 + 1), null);
  assert.equal(await S.readReviewer(undefined, "secret"), null);
});

test("review API gate: 401 sign in, 403 request sent / refused, team preview block", async () => {
  const g = await import("../src/lib/review-gate.ts");
  const G = ((g as any).default ?? g) as typeof g;
  const brand = { client: "Altavia", logoUrl: null, agency: "Gershon Consulting" };
  const r1 = G.gateResponse({ decision: { kind: "sign_in" }, who: null, scope: "c" }, brand)!;
  assert.equal(r1.status, 401);
  assert.equal((await r1.json()).needSignIn, true);
  const r2 = G.gateResponse({ decision: { kind: "denied", refused: false }, who: alex, scope: "c" }, brand)!;
  assert.equal(r2.status, 403);
  const j2 = await r2.json();
  assert.equal(j2.denied, true);
  assert.equal(j2.data.items, undefined, "nothing of the content leaks to a refused viewer");
  const team = { decision: { kind: "team" as const, name: "Olivier Attia", canAct: false }, who: null, scope: "c" };
  assert.equal(G.gateResponse(team, brand), null);
  assert.deepEqual(G.viewerBlock(team), { role: "team", name: "Olivier Attia", email: null, picture: null, canAct: false });
});
