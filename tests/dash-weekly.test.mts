// /api/weekly for the weekly board: who may read it, and the figures. No database.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as a from "../src/lib/dash-auth.ts";
import * as w from "../src/lib/dash/weekly.ts";
// @ts-expect-error plain JS helper
import { pass, refused, KEYS_URL, keysResponse } from "./dash-pass.mjs";
const auth = ((a as any).default ?? a) as typeof a, { stockWeekly } = ((w as any).default ?? w) as typeof w;
globalThis.fetch = (async (u: unknown) => { assert.equal(String(u), KEYS_URL); return keysResponse(); }) as typeof fetch;

test("only the board gets in", async () => {
  for (const x of await refused("publish")) assert.equal(await auth.dashAuthorized(x, "publish"), false, String(x));
  assert.equal(await auth.dashAuthorized(await pass("publish"), "publish"), true);
  assert.equal(auth.weekFrom("https://x/api/weekly?start=2026-12-22&end=2026-12-27"), null);
});
test("stock colour is Publish's own runway level, shortest stock first", () => {
  const d = stockWeekly([{ name: "Beta", days: 12, level: "ok", needed: 0, published: 3, failed: 0 }, { name: "Alpha", days: 1, level: "critical", needed: 4, published: 0, failed: 2 }]);
  assert.deepEqual(d.table.rows[0], ["Alpha", { v: 1, tone: "red" }, 4, 0, { v: 2, tone: "red" }]);
  assert.deepEqual(d.table.rows[1][1], { v: 12, tone: "green" });
  assert.deepEqual(d.metrics.map((m) => m.value), ["1 of 2", 3, 2]);
});
