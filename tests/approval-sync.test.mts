// Run: node node_modules/tsx/dist/cli.mjs --test tests/approval-sync.test.mts
// v0.40.1 (Olivier 2026-12-23, Altavia): posts shared through Approvals but still in Draft.
// The real edit / review / Approvals routes and the real submit + approve code, on a small in-memory DB.
import { test } from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import * as model from "../src/lib/approval-links-model.ts";
const { sharedPostState, changedSince } = ((model as any).default ?? model) as typeof model;

test("only drafts the team did not take back by hand return to the client", () => {
  assert.equal(sharedPostState({ status: "DRAFT", lastMove: null }), "resubmit", "link older than v0.31.0");
  assert.equal(sharedPostState({ status: "DRAFT", lastMove: "submitted" }), "resubmit", "edited after sharing");
  assert.equal(sharedPostState({ status: "DRAFT", lastMove: "reopened" }), "held");
  for (const status of ["IN_REVIEW", "CHANGES_REQUESTED", "APPROVED", "SCHEDULED", "PUBLISHED", "PARTIAL", "FAILED"]) assert.equal(sharedPostState({ status }), "leave", status);
});

test("a version saved after the page was opened is detected", () => {
  assert.deepEqual(changedSince([{ id: "a", version: 2 }, { id: "b", version: 1 }], { a: 1, b: 1 }), ["a"]);
  assert.deepEqual(changedSince([{ id: "a", version: 2 }], null), [], "pages opened before the release keep working");
});

test("shared draft → waiting → approved by the client → counter; edit → waiting again", async () => {
  const require = createRequire(import.meta.url);
  const { NextRequest } = require("next/server");
  const TOKEN = "ga_" + "a".repeat(48);
  const post = (id: string, more: any = {}) => ({ id, organizationId: "org", clientId: "alt", title: id, text: `text ${id}`, textX: null, platforms: "LINKEDIN", status: "DRAFT", version: 1, scheduledAt: null, submittedAt: null, approvedAt: null, approvedBy: null, updatedAt: new Date(), createdAt: new Date(), ...more });
  const items: any[] = [post("old"), post("nopic"), post("asked", { status: "CHANGES_REQUESTED" }), post("held"), post("ok", { status: "APPROVED" }), post("outside"), post("ours", { clientId: "int" })];
  const media: any[] = items.filter((i) => i.id !== "nopic").map((i) => ({ id: "m" + i.id, contentId: i.id, key: "k", position: 0 }));
  let clock = 0;
  const events: any[] = [{ contentId: "held", kind: "submitted", createdAt: ++clock }, { contentId: "held", kind: "reopened", createdAt: ++clock }];
  const settings: any[] = [{ id: "s1", organizationId: "org", key: "approval_link:" + TOKEN, createdAt: new Date(), value: JSON.stringify({ name: "Altavia December", clientId: "alt", ids: ["old", "nopic", "asked", "held", "ok", "ours"], scopeName: "Altavia", createdAt: "2026-11-27T12:00:00.000Z", createdBy: "Team" }) }];
  const clients = [{ id: "alt", organizationId: "org", name: "Altavia", clientType: "CAMPAIGN" }, { id: "int", organizationId: "org", name: "Gershon", clientType: "INTERNAL" }];
  const ok = (row: any, where: any = {}): boolean => Object.entries(where).every(([k, v]: any) => {
    if (k === "organizationId_key") return ok(row, v);
    if (v === null || typeof v !== "object" || v instanceof Date) return v === undefined || row[k] === v;
    return (!v.in || v.in.includes(row[k])) && (!v.startsWith || String(row[k]).startsWith(v.startsWith)) && (!v.contains || String(row[k]).includes(v.contains)) && (!("not" in v) || row[k] !== v.not);
  });
  const full = (i: any, q: any = {}) => i && ({ ...i, deliveries: [], media: media.filter((m) => m.contentId === i.id),
    comments: events.filter((e) => e.contentId === i.id && ok(e, (q.include || q.select)?.comments?.where)).sort((a, b) => (q.select?.comments?.orderBy?.createdAt === "desc" ? b.createdAt - a.createdAt : a.createdAt - b.createdAt)).slice(0, q.select?.comments?.take ?? 99) });
  const table = (rows: () => any[], shape = (x: any, _q?: any) => x) => ({
    findMany: async (q: any = {}) => rows().filter((r) => ok(r, q.where)).map((r) => shape(r, q)),
    findFirst: async (q: any = {}) => shape(rows().find((r) => ok(r, q.where)), q) ?? null,
    findUnique: async (q: any = {}) => shape(rows().find((r) => ok(r, q.where)), q) ?? null,
    count: async (q: any = {}) => rows().filter((r) => ok(r, q.where)).length,
    update: async ({ where, data }: any) => Object.assign(rows().find((r) => ok(r, where)), data),
    updateMany: async () => ({ count: 0 }), deleteMany: async () => ({ count: 0 }),
    create: async ({ data }: any) => { rows().push({ id: "x" + ++clock, createdAt: ++clock, ...data }); return data; },
    upsert: async () => ({}),
  });
  const db = { contentItem: table(() => items, full), contentMedia: table(() => media), contentComment: table(() => events), orgSetting: table(() => settings), client: table(() => clients), scheduledPost: table(() => []), organization: { findUnique: async () => ({ name: "Workspace" }), findFirst: async () => null }, user: table(() => []) };
  const loader = (Module as any)._load;
  const realFetch = globalThis.fetch;
  const sent: string[] = [];
  globalThis.fetch = (async (u: any) => { sent.push(String(u)); return new Response("{}", { status: 500 }); }) as any;
  (Module as any)._load = function (id: string, ...args: any[]) {
    if (id === "@/lib/db-raw") return { __esModule: true, default: db };
    if (id === "@/lib/publishing-auth") return { publishingCaller: async () => ({ orgId: "org", name: "Team", canWrite: true }) };
    if (id === "@/lib/review-access") return { viewerOf: async () => ({ decision: { kind: "client", name: "Alexandre", canAct: true }, who: { email: "a@altavia.co", name: "Alexandre" }, scope: "alt" }), logAction: async () => undefined, getLog: async () => [] };
    return loader.call(this, id, ...args);
  };
  const status = (id: string) => items.find((i) => i.id === id).status;
  try {
    const approvals = require("../src/app/api/publishing/approvals/route.ts");
    const review = require("../src/app/api/review/[token]/route.ts");
    const content = require("../src/app/api/publishing/content/[id]/route.ts");
    const mediaRoute = require("../src/app/api/publishing/content/[id]/media/route.ts");
    const req = (body?: any, method = "POST", q = "") => new NextRequest("https://publish.gershon.ai/x" + q, body ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
    const ctx = { params: Promise.resolve({ token: TOKEN }) };
    const counter = async (q = "") => (await (await approvals.GET(req(undefined, "GET", q))).json()).data;

    assert.deepEqual([(await counter()).links[0].approved, status("old")], [1, "DRAFT"], "the one-minute refresh changes nothing");
    // The client opens the link they already received.
    const page = (await (await review.GET(req(), ctx)).json()).data;
    assert.equal(page.items.find((i: any) => i.id === "old").status, "IN_REVIEW", "Approve button is shown on the first load");
    assert.deepEqual(["nopic", "asked", "held", "ok", "outside", "ours"].map(status), ["DRAFT", "CHANGES_REQUESTED", "DRAFT", "APPROVED", "DRAFT", "DRAFT"]);
    // Approvals says why the others can't be approved.
    const nr = (await counter("?sync=1")).notReady[TOKEN];
    assert.deepEqual(nr.map((n: any) => n.id), ["nopic", "held"]);
    assert.match(nr[0].reason, /Add a picture/);
    // Client approves → Approved + counter.
    assert.equal((await review.POST(req({ action: "approve", contentId: "old", versions: { old: 1 } }), ctx)).status, 200);
    assert.deepEqual([status("old"), items[0].approvedBy, (await counter()).links[0].approved], ["APPROVED", "Alexandre", 2]);
    // The team edits it: new version, waiting for the client again; the counter goes down.
    assert.equal((await content.PATCH(req({ action: "edit", text: "new text" }, "PATCH"), { params: Promise.resolve({ id: "old" }) })).status, 200);
    assert.deepEqual([status("old"), items[0].version, items[0].approvedAt, (await counter()).links[0].approved], ["IN_REVIEW", 2, null, 1]);
    // The client still has version 1 on screen: neither button approves a text they have not seen.
    assert.equal((await review.POST(req({ action: "approve", contentId: "old", versions: { old: 1 } }), ctx)).status, 409);
    assert.equal((await review.POST(req({ action: "approve_all", ids: ["old"], versions: { old: 1 } }), ctx)).status, 409);
    assert.equal(status("old"), "IN_REVIEW");
    assert.equal((await review.POST(req({ action: "approve_all", ids: ["old"], versions: { old: 2 } }), ctx)).status, 200);
    assert.equal(status("old"), "APPROVED");
    // The missing picture is added → waiting at once.
    assert.equal((await mediaRoute.POST(req({ mime: "image/png", dataB64: "AAAA" }), { params: Promise.resolve({ id: "nopic" }) })).status, 200);
    assert.equal(status("nopic"), "IN_REVIEW");
    // "Back to draft" is respected; a post on no link stays a draft when edited.
    assert.equal((await content.PATCH(req({ action: "reopen" }, "PATCH"), { params: Promise.resolve({ id: "nopic" }) })).status, 200);
    await review.GET(req(), ctx);
    assert.equal(status("nopic"), "DRAFT");
    await content.PATCH(req({ action: "edit", text: "other" }, "PATCH"), { params: Promise.resolve({ id: "outside" }) });
    assert.equal(status("outside"), "DRAFT");
  } finally { (Module as any)._load = loader; globalThis.fetch = realFetch; }
});
