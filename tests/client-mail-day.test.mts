// Run: npx tsx --test tests/client-mail-day.test.mts
// v0.36.2 (HELD) — one client mail per recipient + company + month + kind per New York day.
// Replays Resend 2026-12-01 / 12-02, Altavia (arouleau@altavia.co): the same subject
// "... December 2026 posts for review - Alexandre" 3x on 12-01 (13:23, 13:37, 13:57 UTC), and
// 12-02 19:41:01 + 19:41:37 (one "· New reply").
import { test } from "node:test";
import assert from "node:assert/strict";
import * as mm from "../src/lib/monthly-once.ts";
import * as cd from "../src/lib/client-mail-day.ts";
const mo = ((mm as any).default ?? mm) as typeof mm;
const m = { ...((cd as any).default ?? cd), memoryStore: mo.memoryStore } as typeof cd & { memoryStore: typeof mo.memoryStore };

const ALT = "cm_altavia";
const TO = "arouleau@altavia.co";
function resend(fail = 0) {
  const sent: string[] = [];
  let f = fail;
  return { sent, send: async (k: string) => { if (f > 0) { f--; return false; } sent.push(k); return true; } };
}
const P = (kind: "review" | "version" | "reply" = "review", recipient = TO, monthKey = "2026-12") => ({ kind, clientId: ALT, recipient, monthKey });

test("REPRODUCES the bug: no guard = three identical review mails on 12-01", async () => {
  const r = resend();
  for (const _ of [1, 2, 3]) await r.send("random-" + Math.random());
  assert.equal(r.sent.length, 3);
});

test("fix: 12-01 13:23, 13:37, 13:57 UTC -> one mail", async () => {
  const store = m.memoryStore();
  const r = resend();
  const out = [];
  for (const t of ["2026-12-01T13:23:59Z", "2026-12-01T13:37:31Z", "2026-12-01T13:57:14Z"]) out.push(await m.sendOncePerDayKind(store, P(), r.send, Date.parse(t)));
  assert.deepEqual(out, ["sent", "already_sent", "already_sent"]);
  assert.equal(r.sent.length, 1);
});

test("a new day = a new mail; kinds, recipients, months are independent", async () => {
  const store = m.memoryStore();
  const r = resend();
  const t1 = Date.parse("2026-12-01T15:00:00Z"), t2 = Date.parse("2026-12-02T15:00:00Z");
  assert.equal(await m.sendOncePerDayKind(store, P(), r.send, t1), "sent");
  assert.equal(await m.sendOncePerDayKind(store, P(), r.send, t2), "sent");
  assert.equal(await m.sendOncePerDayKind(store, P("reply"), r.send, t2), "sent");
  assert.equal(await m.sendOncePerDayKind(store, P("reply"), r.send, t2 + 36000), "already_sent");
  assert.equal(await m.sendOncePerDayKind(store, P("review", "other@altavia.co"), r.send, t2), "sent");
  assert.equal(await m.sendOncePerDayKind(store, P("review", TO, "2027-01"), r.send, t2), "sent");
  assert.equal(r.sent.length, 5);
});

test("New York day boundaries", async () => {
  const store = m.memoryStore();
  const r = resend();
  assert.equal(await m.sendOncePerDayKind(store, P(), r.send, Date.parse("2026-12-02T01:00:00Z")), "sent"); // Dec 1 20:00 ET
  assert.equal(await m.sendOncePerDayKind(store, P(), r.send, Date.parse("2026-12-02T03:00:00Z")), "already_sent"); // Dec 1 22:00 ET
  assert.equal(await m.sendOncePerDayKind(store, P(), r.send, Date.parse("2026-12-02T05:30:00Z")), "sent"); // Dec 2 00:30 ET
});

test("a failed send releases the claim; success keeps it", async () => {
  const store = m.memoryStore();
  const r = resend(1);
  const t = Date.parse("2026-12-02T15:00:00Z");
  assert.equal(await m.sendOncePerDayKind(store, P(), r.send, t), "failed");
  assert.equal(await m.sendOncePerDayKind(store, P(), r.send, t + 1000), "sent");
  assert.equal(await m.sendOncePerDayKind(store, P(), r.send, t + 2000), "already_sent");
});

test("deterministic Idempotency-Key; recipient case ignored", async () => {
  const a = m.dayMailIdempotencyKey("review", "2026-12-02", "2026-12", ALT, "ArOuLeAu@altavia.co");
  assert.equal(a, m.dayMailIdempotencyKey("review", "2026-12-02", "2026-12", ALT, TO));
  assert.notEqual(a, m.dayMailIdempotencyKey("reply", "2026-12-02", "2026-12", ALT, TO));
  assert.notEqual(a, m.dayMailIdempotencyKey("review", "2026-12-03", "2026-12", ALT, TO));
  const store = m.memoryStore();
  const r = resend();
  await m.sendOncePerDayKind(store, P("review", "ArOuLeAu@altavia.co"), r.send, Date.parse("2026-12-02T15:00:00Z"));
  assert.equal(r.sent[0], a);
  assert.equal(await m.sendOncePerDayKind(store, P(), r.send, Date.parse("2026-12-02T16:00:00Z")), "already_sent");
});

test("nyMonthKey is the New York month of the posts' date", () => {
  assert.equal(m.nyMonthKey(new Date("2026-12-01T03:00:00Z")), "2026-11");
  assert.equal(m.nyMonthKey(new Date("2026-12-15T15:00:00Z")), "2026-12");
  assert.equal(m.nyMonthKey(null, Date.parse("2026-12-02T15:00:00Z")), "2026-12");
});

test("bad input throws instead of sending unguarded", async () => {
  await assert.rejects(() => m.sendOncePerDayKind(m.memoryStore(), { kind: "review", clientId: "", recipient: TO, monthKey: "2026-12" }, async () => true));
  await assert.rejects(() => m.sendOncePerDayKind(m.memoryStore(), P("review", TO, "Dec"), async () => true));
});
