// Run: npx tsx --test tests/sweep-digest.test.mts   (or node --experimental-strip-types --test)
import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/lib/sweep-digest.ts";
import * as dd from "../src/lib/alert-dedupe.ts";
const d = ((m as any).default ?? m) as typeof m;
const a = ((dd as any).default ?? dd) as typeof dd;

function mem(): dd.AlertStore & { m: Map<string, string> } {
  const map = new Map<string, string>();
  return { m: map, get: async (k) => map.get(k) ?? null, set: async (k, v) => void map.set(k, v) };
}
const DAY = 86400000, T0 = Date.UTC(2026, 9, 23, 15, 30);
const COMPANIES = ["PuenteLatin", "LINALYSIS", "Gershon Consulting", "AmericanAbroad"];
const xMissed = (n: number): m.DigestEntry[] => COMPANIES.map((c) => ({
  kind: "missed", company: c, network: "X", reason: "The publishing Chrome is signed in to X as @oattia, not this company's account.",
  link: `https://publish.gershon.ai/publishing/calendar?client=${c}&item=i${n}`, when: "scheduled Oct 23, 2026, 11:30 AM (New York)", excerpt: `Post ${n}`,
}));
const liOut = (pending: number): m.DigestEntry => ({
  kind: "signed_out", company: "Gershon Consulting, LINALYSIS", network: "LinkedIn", reason: "LinkedIn signed the publishing browser out.",
  link: "https://publish.gershon.ai/publishing/calendar", when: "since Oct 27, 2026", pending,
});

/** What sweep() does: ledger-filter the posts, then ONE email for posts + sign-outs. */
async function sweep(store: dd.AlertStore, posts: dd.FailedPost[], entries: m.DigestEntry[], outs: m.DigestEntry[], now: number, sent: string[]) {
  const fresh = new Set((await a.newFailures(store, posts, now)).map((p) => p.id));
  const rows = [...entries.filter((_, i) => fresh.has(posts[i].id)), ...outs];
  if (!rows.length) return;
  sent.push(d.digestSubject(rows, now));
  await a.markAlerted(store, posts.filter((p) => fresh.has(p.id)), now);
}
const failed = (n: number): dd.FailedPost[] => COMPANIES.map((c) => ({ id: `d${n}-${c}`, contentId: `${c}-${n}`, platform: "TWITTER", target: null, scheduledAtMs: T0 + n * DAY }));

test("audit day 10-27: 4 X misses + LinkedIn signed out -> ONE email, one subject", async () => {
  const s = mem(); const sent: string[] = [];
  await sweep(s, failed(4), xMissed(4), [liOut(3)], T0 + 4 * DAY, sent);
  assert.equal(sent.length, 1);
  assert.equal(sent[0], "Publish by Gershon.AI - All clients - Posts not published Oct 27 - ⚠ 4 posts · LinkedIn signed out");
});

test("5 days of the same 4-company failure -> 5 emails (one a day, new posts), never 4 a day", async () => {
  const s = mem(); const sent: string[] = [];
  for (let n = 0; n < 5; n++) {
    await sweep(s, failed(n), xMissed(n), [], T0 + n * DAY, sent);
    await sweep(s, failed(n), xMissed(n), [], T0 + n * DAY + 900000, sent); // the next 15-min sweep: nothing new
  }
  assert.equal(sent.length, 5);
  assert.ok(sent.every((x) => /^Publish by Gershon\.AI - All clients - Posts not published Oct 2[3-7] - ⚠ 4 posts$/.test(x)), sent.join("\n"));
});

test("subject: one post / only sign-outs", () => {
  // v0.34.1 subject standard (Olivier "OK all" 2026-12-01): one company → its name, else "All clients"; problems start with ⚠.
  assert.equal(d.digestSubject(xMissed(0).slice(0, 1), T0), "Publish by Gershon.AI - PuenteLatin - Posts not published Oct 23 - ⚠ 1 post");
  assert.equal(d.digestSubject([liOut(1)], T0), "Publish by Gershon.AI - All clients - Network signed out Oct 23 - ⚠ LinkedIn signed out · 1 scheduled post on hold");
  assert.equal(d.digestSubject([liOut(2), { ...liOut(3), network: "X" }], T0), "Publish by Gershon.AI - All clients - Network signed out Oct 23 - ⚠ LinkedIn + X signed out · 5 scheduled posts on hold");
  assert.ok(!/\[PUB-/.test(d.digestSubject(xMissed(0), T0)));
});

test("body: company, network, reason and direct link for every row; posts before sign-outs; HTML escaped", () => {
  const html = d.digestHtml([liOut(3), ...xMissed(1), { ...xMissed(1)[0], company: "A<b>", reason: "x & y" }]);
  for (const c of COMPANIES) {
    assert.ok(html.includes(`<b>${c}</b>`), c);
    assert.ok(html.includes(`href="https://publish.gershon.ai/publishing/calendar?client=${c}&amp;item=i1"`), `link ${c}`);
  }
  assert.ok(html.includes("signed in to X as @oattia"));
  assert.ok(html.includes("3 scheduled posts waiting"));
  assert.ok(html.includes("A&lt;b&gt;") && html.includes("x &amp; y"));
  assert.ok(html.indexOf("AmericanAbroad") < html.indexOf("Signed out — posts on hold"), "posts first");
  assert.equal((html.match(/<tr>/g) || []).length, 1 + 6); // header + 6 rows
});

test("PUB-201 inventory: sent only when the state changed vs the last one SENT", async () => {
  const s = mem();
  const eight = Array.from({ length: 8 }, (_, i) => ({ clientId: `c${i}`, level: "critical" }));
  const sig = d.inventorySig(eight);
  assert.equal(await d.inventoryChanged(s, "team", sig), true); // day 1: send
  await d.saveInventorySig(s, "team", sig);
  for (let day = 2; day <= 7; day++) assert.equal(await d.inventoryChanged(s, "team", d.inventorySig([...eight].reverse())), false); // days 2-7: same 8 -> no email
  assert.equal(await d.inventoryChanged(s, "team", d.inventorySig(eight.slice(0, 7))), true); // count changed
  assert.equal(await d.inventoryChanged(s, "team", d.inventorySig([...eight.slice(0, 7), { clientId: "c7", level: "low" }])), true); // status changed
  assert.equal(await d.inventoryChanged(s, "team", d.inventorySig([...eight.slice(0, 7), { clientId: "c7", level: "critical", overdueReviews: 2 }])), true); // new overdue review
  assert.equal(await d.inventoryChanged(s, "ops", sig), true); // the Content Ready report keeps its own state
});

test("PUB-201: a failed send is not remembered; an unreadable store sends", async () => {
  const s = mem();
  const sig = d.inventorySig([{ clientId: "c1", level: "critical" }]);
  assert.equal(await d.inventoryChanged(s, "team", sig), true); // email failed -> saveInventorySig not called
  assert.equal(await d.inventoryChanged(s, "team", sig), true);
  const broken: dd.AlertStore = { get: async () => { throw new Error("db down"); }, set: async () => { throw new Error("db down"); } };
  assert.equal(await d.inventoryChanged(broken, "team", sig), true);
  await d.saveInventorySig(broken, "team", sig); // does not throw
});

test("PUB-205 offline cap: one digest per UTC day; later misses wait for tomorrow", async () => {
  const s = mem();
  const rows = xMissed(1);
  const t1 = T0, t2 = T0 + 3600000, t3 = T0 + DAY;
  let r = d.applyOfflineDailyCap(rows, await d.lastOfflineDigestDay(s), t1);
  assert.equal(r.send.length, 4);
  await d.saveOfflineDigestDay(s, t1);
  r = d.applyOfflineDailyCap(xMissed(2), await d.lastOfflineDigestDay(s), t2); // same day: held
  assert.equal(r.send.length, 0);
  assert.equal(r.held.length, 4);
  const mixed = [...xMissed(3), liOut(2)];
  r = d.applyOfflineDailyCap(mixed, await d.lastOfflineDigestDay(s), t2); // sign-outs are not held
  assert.deepEqual(r.send.map((e) => e.kind), ["signed_out"]);
  r = d.applyOfflineDailyCap(xMissed(2), await d.lastOfflineDigestDay(s), t3); // next day: sent
  assert.equal(r.send.length, 4);
  const broken: dd.AlertStore = { get: async () => { throw new Error("x"); }, set: async () => { throw new Error("x"); } };
  assert.equal(await d.lastOfflineDigestDay(broken), null);
  await d.saveOfflineDigestDay(broken, t1); // does not throw
});

test("PUB-212 once a day (v0.11.3): audit 11-03 — sweeps at 14:31Z, 14:32Z, 16:30Z and 00:00Z -> ONE email", async () => {
  const s = mem(); const sent: string[] = []; const org = "org1";
  // What sweep() does now: rows not marked until a digest goes out; at most one per NY day.
  async function sweepDaily(posts: dd.FailedPost[], entries: m.DigestEntry[], now: number) {
    const fresh = new Set((await a.newFailures(s, posts, now)).map((p) => p.id));
    const rows = entries.filter((_, i) => fresh.has(posts[i].id));
    if (!rows.length || !d.digestDue(await d.lastDigestDay(s), now)) return;
    sent.push(`${d.digestIdempotencyKey(org, "social@gershonconsulting.com", now)} ${d.digestSubject(rows, now)}`);
    await d.saveDigestDay(s, now);
    await a.markAlerted(s, posts.filter((p) => fresh.has(p.id)), now);
  }
  const day = (n: number) => COMPANIES.slice(0, 1).map((c) => ({ id: `n${n}-${c}`, contentId: `${c}-n${n}`, platform: "LINKEDIN", target: null, scheduledAtMs: Date.UTC(2026, 10, 3, 14, 30) + n }));
  const e = (n: number) => xMissed(0).slice(0, 1).map((x) => ({ ...x, excerpt: `p${n}` }));
  const at = (h: number, mi: number, dd_ = 3) => Date.UTC(2026, 10, dd_, h, mi);
  await sweepDaily(day(1), e(1), at(14, 31));       // 9:31 ET: before the send hour -> held
  await sweepDaily(day(1), e(1), at(14, 32));       // held
  await sweepDaily([...day(1), ...day(2)], [...e(1), ...e(2)], at(15, 0)); // 10:00 ET -> the day's one email (2 posts)
  await sweepDaily([...day(1), ...day(2), ...day(3)], [...e(1), ...e(2), ...e(3)], at(16, 30)); // new failure: held
  await sweepDaily(day(3), e(3), at(0, 0, 4));      // 19:00 ET same NY day: held (the old UTC-midnight email)
  assert.equal(sent.length, 1);
  assert.equal(sent[0], "pub212-2026-11-03-org1-social@gershonconsulting.com Publish by Gershon.AI - PuenteLatin - Posts not published Nov 3 - ⚠ 2 posts");
  await sweepDaily(day(3), e(3), at(15, 5, 4));     // next NY day after 10:00: the held one goes out
  assert.equal(sent.length, 2);
  assert.ok(sent[1].startsWith("pub212-2026-11-04-org1-") && sent[1].endsWith("Posts not published Nov 4 - ⚠ 1 post"));
});

test("PUB-212 daily guard helpers: NY day/hour across DST, due rule, key, broken store", async () => {
  assert.equal(d.nyDay(Date.UTC(2026, 10, 6, 0, 0)), "2026-11-05");  // 19:00 EST on Nov 5
  assert.equal(d.nyHour(Date.UTC(2026, 10, 6, 0, 0)), 19);
  assert.equal(d.nyHour(Date.UTC(2026, 9, 30, 14, 0)), 10);         // EDT: 14Z = 10:00
  assert.equal(d.nyHour(Date.UTC(2026, 10, 3, 14, 0)), 9);          // EST: 14Z = 09:00
  assert.equal(d.nyHour(Date.UTC(2026, 10, 3, 5, 0)), 0);           // midnight is 0, not 24
  const t = Date.UTC(2026, 10, 3, 15, 0);
  assert.equal(d.digestDue(null, t), true);
  assert.equal(d.digestDue("2026-11-02", t), true);
  assert.equal(d.digestDue("2026-11-03", t), false);
  assert.equal(d.digestDue(null, Date.UTC(2026, 10, 3, 14, 59)), false); // 9:59 ET
  assert.equal(d.digestIdempotencyKey("o", "Social@X.com", t), "pub212-2026-11-03-o-social@x.com");
  assert.equal(d.digestIdempotencyKey("o", null, t), "pub212-2026-11-03-o-team");
  const broken: dd.AlertStore = { get: async () => { throw new Error("x"); }, set: async () => { throw new Error("x"); } };
  assert.equal(await d.lastDigestDay(broken), null);
  await d.saveDigestDay(broken, t); // does not throw
});
