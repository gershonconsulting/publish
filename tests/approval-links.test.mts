// Run: node node_modules/tsx/dist/cli.mjs --test tests/approval-links.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import * as model from "../src/lib/approval-links-model.ts";
const { approvalInput, approvalRecord, approvalScope, approvalActionIds, approvalProgress, progressLabel } = ((model as any).default ?? model) as typeof model;

test("three mixed-status posts stay selected through approval, publication and a new submission batch", () => {
  const posts = [
    { id: "todo", status: "DRAFT" },
    { id: "waiting", status: "IN_REVIEW" },
    { id: "approved", status: "APPROVED" },
    { id: "other", status: "IN_REVIEW" },
  ];
  const original = structuredClone(posts);
  const request = approvalRecord.parse({ name: "Amphasys – Publications de décembre", clientId: "amphasys", ids: ["todo", "waiting", "approved"], scopeName: "Amphasys", createdAt: "2026-11-27T12:00:00.000Z", createdBy: "Team" });
  const persisted = JSON.stringify(request);
  assert.deepEqual(approvalScope(posts, request.ids).map((p) => p.id), request.ids);
  assert.deepEqual(posts, original, "creating and reading the link never changes statuses");
  posts[1].status = "APPROVED";
  assert.deepEqual(approvalScope(posts, request.ids).map((p) => p.id), request.ids);
  posts[1].status = "PUBLISHED";
  const reloaded = approvalRecord.parse(JSON.parse(persisted));
  assert.deepEqual(approvalScope(posts, reloaded.ids).map((p) => p.id), request.ids);
});

test("approved count follows the posts' current status, both ways (3/8 -> 4/8 -> 3/8)", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const posts = [
    { id: "a", status: "APPROVED" }, { id: "b", status: "SCHEDULED" }, { id: "c", status: "PUBLISHED" },
    { id: "d", status: "IN_REVIEW" }, { id: "e", status: "IN_REVIEW" }, { id: "f", status: "DRAFT" },
    { id: "g", status: "CHANGES_REQUESTED" }, { id: "h", status: "IN_REVIEW" },
    { id: "not-in-link", status: "APPROVED" },
  ];
  assert.deepEqual(approvalProgress(posts, ids), { approved: 3, total: 8 });
  assert.equal(progressLabel(approvalProgress(posts, ids)), "3/8 posts approved");
  posts[3].status = "APPROVED";
  assert.equal(progressLabel(approvalProgress(posts, ids)), "4/8 posts approved");
  posts[3].status = "IN_REVIEW";
  assert.equal(progressLabel(approvalProgress(posts, ids)), "3/8 posts approved");
  assert.deepEqual(approvalProgress(posts.filter((p) => p.id !== "h"), ids), { approved: 3, total: 7 }, "a deleted post leaves the total");
  assert.equal(progressLabel(approvalProgress([{ id: "a", status: "APPROVED" }], ["a"])), "1/1 post approved");
});

test("missing or deleted selected posts never fall back to other content", () => {
  assert.deepEqual(approvalScope([{ id: "unselected" }], ["deleted"]), []);
  assert.deepEqual(approvalScope([{ id: "a" }, { id: "b" }], ["b", "a"]), [{ id: "b" }, { id: "a" }]);
});

test("bulk action cannot widen access using arbitrary or omitted IDs", () => {
  assert.deepEqual(approvalActionIds(["a", "b"], ["b", "other"]), ["b"]);
  assert.deepEqual(approvalActionIds(["a", "b"], null), ["a", "b"]);
  assert.deepEqual(approvalActionIds(["a", "b"], []), []);
});

test("request validation rejects empty and malformed selections and deduplicates IDs", () => {
  assert.equal(approvalInput.safeParse({ name: "  ", clientId: "c", ids: ["a"] }).success, false);
  assert.equal(approvalInput.safeParse({ name: "December", clientId: "c", ids: [] }).success, false);
  assert.equal(approvalInput.safeParse({ name: "December", clientId: "c", ids: [42] }).success, false);
  assert.deepEqual(approvalInput.parse({ name: " December ", clientId: null, ids: ["a", "a", "b"] }), { name: "December", clientId: null, ids: ["a", "b"] });
});

test("API creation, history and token access keep an exact tenant-scoped selection", async () => {
  const require = createRequire(import.meta.url);
  const { NextRequest, NextResponse } = require("next/server");
  const rows: any[] = [];
  const posts = [
    { id: "todo", organizationId: "org", clientId: "c", status: "DRAFT", comments: [] },
    { id: "waiting", organizationId: "org", clientId: "c", status: "IN_REVIEW", comments: [] },
    { id: "approved", organizationId: "org", clientId: "c", status: "APPROVED", comments: [] },
    { id: "other", organizationId: "org", clientId: "c", status: "IN_REVIEW", comments: [] },
    { id: "foreign", organizationId: "otherOrg", clientId: "otherClient", status: "IN_REVIEW", comments: [] },
    { id: "workspace", organizationId: "org", clientId: null, status: "IN_REVIEW", comments: [] },
  ];
  const calls: any[] = [];
  const submits: any[] = [];
  const matches = (row: any, where: any) => Object.entries(where).every(([key, value]: any) =>
    value && typeof value === "object" ? (value.in ? value.in.includes(row[key]) : row[key].startsWith(value.startsWith)) : row[key] === value);
  const db = {
    contentItem: { findMany: async ({ where }: any) => posts.filter((p) => matches(p, where)) },
    client: { findMany: async () => [{ id: "c", name: "Amphasys" }], findFirst: async ({ where }: any) => where.id === "c" && where.organizationId === "org" ? { name: "Amphasys" } : null },
    organization: { findUnique: async () => ({ name: "Workspace" }) },
    orgSetting: {
      create: async ({ data }: any) => { rows.push({ id: data.key, ...structuredClone(data) }); return data; },
      findFirst: async ({ where }: any) => rows.find((r) => matches(r, where)) || null,
      findMany: async ({ where }: any) => rows.filter((r) => matches(r, where)),
      update: async ({ where, data }: any) => { const r = rows.find((x) => x.key === where.id); Object.assign(r, data); return r; },
    },
  };
  let readOnly = false;
  let resolve: any;
  const loader = (Module as any)._load;
  (Module as any)._load = function (id: string, ...args: any[]) {
    if (id === "@/lib/db-raw") return { __esModule: true, default: db };
    if (id === "@/lib/publishing-auth") return { publishingCaller: async (write: boolean) => write && readOnly ? NextResponse.json({ success: false }, { status: 403 }) : { orgId: "org", name: "Team", canWrite: !readOnly } };
    if (id === "@/lib/publishing") return { getSettings: async () => ({ requireImage: true }), xMax: () => 280, LINKEDIN_MAX: 3000, MAX_IMAGES: 4, reviewUrl: (t: string) => `https://publish.gershon.ai/review/${t}`, resolveReviewToken: (t: string) => resolve(t) };
    if (id === "@/lib/publishing-review") return {
      clientAction: async (...args: any[]) => { calls.push(args); return null; },
      submitForReview: async (_o: string, itemId: string, _by: string, opts: any) => {
        submits.push([itemId, opts]);
        const p = posts.find((x) => x.id === itemId)!;
        if (p.id === "nopic") return "Add a picture first.";
        p.status = "IN_REVIEW"; return null;
      },
    };
    // v0.34.0: the reviewer signed in with LinkedIn and is one of the company's reviewers.
    if (id === "@/lib/review-access") return {
      viewerOf: async () => ({ decision: { kind: "client", name: "Reviewer", canAct: true, matched: "email" }, who: { sub: "s", email: "r@c.co", name: "Reviewer", picture: null }, scope: "c" }),
      logAction: async () => undefined, getLog: async () => [],
    };
    if (id === "@/lib/picture-choices") return { choicesFor: async () => ({}), getChoices: async () => [] };
    return loader.call(this, id, ...args);
  };
  try {
    resolve = require("../src/lib/approval-links.ts").resolveApprovalLink;
    const management = require("../src/app/api/publishing/approvals/route.ts");
    const review = require("../src/app/api/review/[token]/route.ts");
    const picture = require("../src/app/api/review/[token]/picture/[itemId]/[choiceId]/route.ts");
    const request = (path: string, body?: any) => new NextRequest(`https://publish.gershon.ai${path}`, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const input = { name: "December", clientId: "c", ids: ["todo", "waiting", "approved"] };
    const response = await management.POST(request("/api/publishing/approvals", input));
    assert.equal(response.status, 201);
    const { data: created } = await response.json();
    // v0.31.0: the To-do post goes to Waiting for approval, silently (no email), named after the request.
    assert.equal(created.submitted, 1);
    assert.deepEqual(submits, [["todo", { notify: false, batch: "December" }]]);
    assert.deepEqual(posts.map((p) => p.status).slice(0, 3), ["IN_REVIEW", "IN_REVIEW", "APPROVED"]);
    assert.equal(rows.length, 1);
    const ctx = { params: Promise.resolve({ token: created.token }) };
    const getItems = async () => (await (await review.GET(request(`/api/review/${created.token}?post=other&batch=other`), ctx)).json()).data.items.map((p: any) => p.id);
    assert.deepEqual(await getItems(), input.ids, "query parameters cannot widen or alter a saved selection");
    posts[1].status = "APPROVED";
    posts[2].status = "PUBLISHED";
    assert.deepEqual(await getItems(), input.ids, "no status or age-based disappearance");
    const history = await (await management.GET(request("/api/publishing/approvals"))).json();
    assert.equal(history.data.links[0].url, created.url);
    assert.equal(history.data.links[0].count, 3);
    assert.equal(history.data.links[0].scopeName, "Amphasys");
    const selector = await (await management.GET(request("/api/publishing/approvals?select=1&clientId=c"))).json();
    assert.equal(selector.data.items.length, 4, "selector includes every status");
    assert.equal((await management.POST(request("/api/publishing/approvals", { ...input, ids: ["foreign"] }))).status, 400);
    // v0.31.0: edit — same token/URL, new name and selection; not-ready posts are reported.
    posts.push({ id: "nopic", organizationId: "org", clientId: "c", status: "DRAFT", title: "No picture", text: "t", comments: [] } as any);
    const put = (body: any) => new NextRequest("https://publish.gershon.ai/api/publishing/approvals", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const edited = await (await management.PUT(put({ token: created.token, name: "December v2", ids: ["todo", "waiting", "approved", "nopic"] }))).json();
    assert.equal(edited.data.url, created.url);
    assert.equal(edited.data.submitted, 0);
    assert.deepEqual(edited.data.skipped.map((k: any) => k.id), ["nopic"]);
    const rec = (await (await management.GET(request(`/api/publishing/approvals?token=${created.token}`))).json()).data;
    assert.deepEqual([rec.name, rec.ids], ["December v2", ["todo", "waiting", "approved", "nopic"]]);
    assert.equal((await management.PUT(put({ token: created.token, name: "x", ids: ["foreign"] }))).status, 400, "edit cannot leave the link's scope");
    assert.equal((await management.PUT(put({ token: "ga_" + "1".repeat(48), name: "x", ids: ["todo"] }))).status, 404);
    await management.PUT(put({ token: created.token, name: "December", ids: input.ids }));
    posts.pop();
    assert.equal((await review.POST(request("/api/review/x", { action: "approve", contentId: "other" }), ctx)).status, 404);
    posts[1].status = "IN_REVIEW";
    await review.POST(request("/api/review/x", { action: "approve_all", ids: ["waiting", "other", "foreign"] }), ctx);
    assert.deepEqual(calls.at(-1)[7], ["waiting"], "bulk action is bounded by stored membership");
    await review.POST(request("/api/review/x", { action: "approve_all" }), ctx);
    assert.deepEqual(calls.at(-1)[7], ["todo", "waiting"], "omitting IDs also remains bounded (todo was submitted by the link)");
    assert.equal((await picture.GET(request("/x"), { params: Promise.resolve({ token: created.token, itemId: "other", choiceId: "x" }) })).status, 404);
    assert.equal(await resolve("ga_" + "0".repeat(48)), null);
    readOnly = true;
    assert.equal((await management.POST(request("/api/publishing/approvals", input))).status, 403);
    readOnly = false;
    const workspaceResponse = await management.POST(request("/api/publishing/approvals", { ...input, clientId: null, ids: ["waiting", "workspace"] }));
    const workspace = (await workspaceResponse.json()).data;
    await review.POST(request("/api/review/x", { action: "approve_all" }), { params: Promise.resolve({ token: workspace.token }) });
    assert.deepEqual(calls.slice(-2).map((c) => [c[1], c[7]]), [["c", ["waiting"]], [null, ["workspace"]]]);
    posts.splice(0, 3);
    assert.deepEqual(await getItems(), [], "deleted selection never exposes other posts");
  } finally { (Module as any)._load = loader; }
});

test("v0.31.0: only posts the team still holds go to Waiting for approval", async () => {
  const { idsToSubmit, approvalUpdate } = ((model as any).default ?? model) as typeof model;
  const posts = [
    { id: "todo", status: "DRAFT" }, { id: "fix", status: "CHANGES_REQUESTED" }, { id: "wait", status: "IN_REVIEW" },
    { id: "ok", status: "APPROVED" }, { id: "out", status: "PUBLISHED" }, { id: "other", status: "DRAFT" },
  ];
  assert.deepEqual(idsToSubmit(posts, ["out", "fix", "ok", "todo", "wait", "gone"]), ["fix", "todo"]);
  const tok = "ga_" + "a".repeat(48);
  assert.deepEqual(approvalUpdate.parse({ token: tok, name: " Dec ", ids: ["a", "a", "b"] }), { token: tok, name: "Dec", ids: ["a", "b"] });
  assert.equal(approvalUpdate.safeParse({ token: "ga_x", name: "n", ids: ["a"] }).success, false);
  assert.equal(approvalUpdate.safeParse({ token: tok, name: "n", ids: [] }).success, false);
});
