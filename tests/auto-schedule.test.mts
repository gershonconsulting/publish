// Run: npx tsx --test tests/auto-schedule.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/lib/auto-schedule.ts";
const { autoSchedules, shouldRelease } = ((m as any).default ?? m) as typeof m;

const now = Date.parse("2026-11-30T19:00:00Z");
const later = new Date(now + 24 * 3600000);

test("only INTERNAL companies are scheduled automatically", () => {
  assert.equal(autoSchedules("INTERNAL"), true);
  assert.equal(autoSchedules("CAMPAIGN"), false);
  assert.equal(autoSchedules(null), false);
});

test("a CAMPAIGN post the system scheduled is released", () => {
  assert.equal(shouldRelease({ clientType: "CAMPAIGN", status: "SCHEDULED", scheduledAt: later, scheduledByTeam: false, now }), true);
});

test("a post the team scheduled by hand stays scheduled", () => {
  assert.equal(shouldRelease({ clientType: "CAMPAIGN", status: "SCHEDULED", scheduledAt: later, scheduledByTeam: true, now }), false);
});

test("INTERNAL, not scheduled, or about to go out: untouched", () => {
  assert.equal(shouldRelease({ clientType: "INTERNAL", status: "SCHEDULED", scheduledAt: later, scheduledByTeam: false, now }), false);
  assert.equal(shouldRelease({ clientType: "CAMPAIGN", status: "APPROVED", scheduledAt: later, scheduledByTeam: false, now }), false);
  assert.equal(shouldRelease({ clientType: "CAMPAIGN", status: "SCHEDULED", scheduledAt: new Date(now + 5 * 60000), scheduledByTeam: false, now }), false);
});
