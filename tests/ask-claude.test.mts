// Run: node node_modules/tsx/dist/cli.mjs --tsconfig tests/tsconfig.test.json --test tests/ask-claude.test.mts
// v0.43.0 — Ask Claude: the real routes and the real SDK, on an in-memory DB and a scripted Claude API.
import { test } from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import * as errs from "../src/lib/page-errors.ts";
const { describeCall } = ((errs as any).default ?? errs) as typeof errs;
const require = createRequire(import.meta.url);

type Block = { type: string; [k: string]: any };
/** One streamed answer of the Messages API. */
function sse(content: Block[], stop_reason: string): Response {
  const ev = (type: string, d: any = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`;
  let out = ev("message_start", { message: { id: "msg", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  content.forEach((b, index) => {
    const start = b.type === "text" ? { type: "text", text: "" } : b.type === "tool_use" ? { ...b, input: {} } : { type: "thinking", thinking: "", signature: "" };
    out += ev("content_block_start", { index, content_block: start });
    if (b.type === "text") out += ev("content_block_delta", { index, delta: { type: "text_delta", text: b.text } });
    if (b.type === "tool_use") out += ev("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
    if (b.type === "thinking") out += ev("content_block_delta", { index, delta: { type: "signature_delta", signature: b.signature } });
    out += ev("content_block_stop", { index });
  });
  out += ev("message_delta", { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } }) + ev("message_stop");
  return new Response(out, { headers: { "content-type": "text/event-stream" } });
}

function world() {
  const settings: any[] = [];
  const posts = [
    { id: "p1", organizationId: "org", clientId: "alt", title: "Retail", text: "Retail media", textX: null, platforms: "LINKEDIN", status: "FAILED", version: 2, scheduledAt: new Date(), submittedAt: null, approvedAt: null, updatedAt: new Date(), comments: [], _count: { media: 1 }, deliveries: [{ platform: "LINKEDIN", status: "FAILED", scheduledAt: new Date(), postedAt: null, postUrl: null, lastError: "token expired" }] },
    { id: "secret", organizationId: "other", clientId: "zzz", title: "Other workspace", text: "Other", deliveries: [], comments: [], _count: { media: 0 } },
  ];
  const writes: string[] = [];
  const only = (row: any, w: any) => !w?.organizationId || row.organizationId === w.organizationId;
  const key = (w: any) => w.organizationId_key;
  const db: any = {
    orgSetting: {
      findUnique: async ({ where }: any) => settings.find((s) => s.organizationId === key(where).organizationId && s.key === key(where).key) ?? null,
      findMany: async ({ where }: any) => settings.filter((s) => only(s, where) && s.key.startsWith(where.key?.startsWith ?? "")).reverse(),
      upsert: async ({ where, create, update }: any) => { writes.push(create.key); const s = settings.find((x) => x.key === key(where).key); if (s) Object.assign(s, update); else settings.push({ ...create }); },
      update: async ({ where, data }: any) => { writes.push(key(where).key); Object.assign(settings.find((x) => x.key === key(where).key), data); },
      deleteMany: async () => ({ count: 0 }),
    },
    client: { findMany: async ({ where }: any) => (where.organizationId === "org" ? [{ id: "alt", name: "Altavia", clientType: "CAMPAIGN" }] : []), findFirst: async () => ({ name: "Altavia" }) },
    contentItem: {
      count: async ({ where }: any) => posts.filter((p) => only(p, where)).length,
      findMany: async ({ where }: any) => posts.filter((p) => only(p, where) && where.clientId.in.includes(p.clientId)),
      findFirst: async ({ where }: any) => posts.find((p) => only(p, where) && p.id === where.id) ?? null,
    },
  };
  return { settings, writes, db };
}

const REPORT = { kind: "bug", title: "Content & review: post stays Failed", what_happens: "Retry does nothing", expected: "The post goes out", steps: ["Open the post", "Click Retry"], impact: "blocking", company: "Altavia", post_id: "p1", original_words: "Le bouton ne marche pas" };

async function run(script: Response[], fn: (x: any) => Promise<void>, opts: { key?: string; signedIn?: boolean } = {}) {
  const w = world();
  const asked: any[] = [];
  const emails: any[] = [];
  const realFetch = globalThis.fetch;
  const loader = (Module as any)._load;
  const env = { a: process.env.ANTHROPIC_API_KEY, r: process.env.RESEND_API_KEY };
  process.env.ANTHROPIC_API_KEY = opts.key ?? "sk-test-secret";
  process.env.RESEND_API_KEY = "re_test";
  globalThis.fetch = (async (u: any, init: any) => {
    const url = String(u?.url ?? u);
    if (url.includes("api.anthropic.com")) { asked.push(JSON.parse(init.body)); return script.shift() ?? new Response("{}", { status: 500 }); }
    if (url.includes("resend.com")) { emails.push(JSON.parse(init.body)); return new Response('{"id":"e"}', { status: 200 }); }
    throw new Error("unexpected call to " + url);
  }) as any;
  (Module as any)._load = function (id: string, ...args: any[]) {
    if (id === "@/lib/db-raw") return { __esModule: true, default: w.db };
    if (id === "@/lib/publishing-auth") return { publishingCaller: async () => (opts.signedIn === false ? require("next/server").NextResponse.json({ success: false }, { status: 401 }) : { orgId: "org", userId: "u1", name: "Olivier", canWrite: true }) };
    if (id === "@/lib/publish-dashboard") return { publishCompanies: async (_o: string, c: string) => (c === "alt" ? [{ id: "alt", name: "Altavia" }] : []), dashboard: async () => ({}) };
    return loader.call(this, id, ...args);
  };
  try {
    for (const k of Object.keys(require.cache)) if (/\/src\//.test(k)) delete require.cache[k];
    const chat = require("../src/app/api/ask-claude/route.ts");
    const reports = require("../src/app/api/ask-claude/reports/route.ts");
    const { NextRequest } = require("next/server");
    const req = (body?: any, method = "POST", q = "") => new NextRequest("https://publish.gershon.ai/x" + q, body ? { method, body: JSON.stringify(body) } : undefined);
    const say = async (body: any) => { const r = await chat.POST(req(body)); const text = await r.text(); return { status: r.status, text, events: r.status === 200 ? text.split("\n").filter(Boolean).map((l: string) => JSON.parse(l)) : [] }; };
    await fn({ ...w, asked, emails, chat, reports, req, say });
  } finally {
    (Module as any)._load = loader; globalThis.fetch = realFetch;
    if (env.a === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = env.a;
    if (env.r === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = env.r;
  }
}

test("Aina describes a bug → Claude checks the post → card → Send → one email, one report", async () => {
  const think = { type: "thinking", signature: "sig1" };
  await run([
    sse([think, { type: "tool_use", id: "t1", name: "find_posts", input: { company: "altavia" } }, { type: "tool_use", id: "t2", name: "get_post", input: { id: "secret" } }], "tool_use"),
    sse([{ type: "tool_use", id: "t3", name: "prepare_report", input: REPORT }], "tool_use"),
    sse([{ type: "text", text: "Le rapport est prêt." }], "end_turn"),
    sse([{ type: "text", text: "Bien reçu." }], "end_turn"),
  ], async ({ say, asked, emails, writes, settings, reports, req, chat }) => {
    const picture = { mime: "image/jpeg", data: "A".repeat(40) };
    const r = await say({ text: "Le bouton ne marche pas", client: "alt", reporter: "Aina", pictures: [picture], page: { page: "/publishing", postId: "p1", errors: ["HTTP 500 on /api/publishing/content/p1"] } });
    const done = r.events.at(-1);
    assert.equal(done.t, "done", r.text);
    assert.equal(done.message.text, "Le rapport est prêt.");
    assert.equal(done.drafts.length, 1);
    assert.doesNotMatch(r.text, /sk-test-secret/);

    // What Claude was given: where Aina is, the picture bytes, and only this workspace's data.
    const first = asked[0].messages[0].content;
    assert.match(first[0].text, /Person writing: Aina \(signed in as Olivier/);
    assert.match(first[0].text, /Altavia \(id alt\)[\s\S]*Post open on screen: p1[\s\S]*HTTP 500/);
    assert.equal(first[1].source.data, picture.data);
    const results = asked[1].messages[2].content;
    assert.match(results[0].content, /token expired/);
    assert.doesNotMatch(results[0].content + results[1].content, /Other workspace/);
    assert.match(results[1].content, /No post with this id/);

    // Preparing a report sends nothing and touches nothing but the conversation.
    assert.equal(emails.length, 0);
    assert.deepEqual([...new Set(writes.map((k: string) => k.split(":")[0]))], ["ask_claude"]);

    const send = (reporter: string) => reports.POST(req({ chatId: done.chatId, draftId: done.drafts[0].id, reporter }));
    assert.equal((await send("")).status, 400, "a name is needed: the sign-in is shared");
    assert.equal((await send("Aina")).status, 200);
    assert.equal((await send("Aina")).status, 200);
    assert.equal(emails.length, 1, "pressing Send twice sends one email");
    assert.match(emails[0].subject, /Altavia - Bug reported in Publish - ⚠ blocking · Content & review/);
    assert.match(emails[0].html, /Aina \(signed in as Olivier\)[\s\S]*Le bouton ne marche pas/);
    const stored = JSON.parse(settings.find((s: any) => s.key.startsWith("app_report:")).value);
    assert.deepEqual([stored.status, stored.reporter, stored.pictures.length, stored.turn.page], ["new", "Aina", 1, "/publishing"]);

    // Next question: everything before it is sent back unchanged, reasoning block included.
    await say({ chatId: done.chatId, text: "Merci", client: "alt", reporter: "Aina" });
    const before = asked[2].messages, after = asked[3].messages;
    assert.deepEqual(after.slice(0, before.length), before);
    assert.equal(after[1].content[0].signature, "sig1");
    assert.match(after.at(-1).content[0].text, /Reports already sent from this conversation: rep_/);

    // Status is a label.
    const moved = await reports.PATCH(req({ id: stored.id, status: "fixed" }, "PATCH"));
    assert.equal((await moved.json()).data.report.status, "fixed");
    assert.equal((await reports.PATCH(req({ id: stored.id, status: "deploy" }, "PATCH"))).status, 404);
    const again = (await (await chat.GET(req(undefined, "GET", "?chat=" + done.chatId))).json()).data;
    assert.deepEqual([again.ready, again.chat.shown.length, again.chat.sent.length], [true, 4, 1]);
  });
});

test("a corrected report replaces the first one, which can no longer be sent", async () => {
  await run([
    sse([{ type: "tool_use", id: "t1", name: "prepare_report", input: { ...REPORT, impact: "huge" } }], "tool_use"),
    sse([{ type: "tool_use", id: "t2", name: "prepare_report", input: REPORT }], "tool_use"),
    sse([{ type: "text", text: "Ready." }], "end_turn"),
  ], async ({ say, asked, reports, req, settings }) => {
    const a = (await say({ text: "It fails" })).events.at(-1);
    assert.equal(asked[1].messages.at(-1).content[0].is_error, true, "invalid input is refused, Claude tries again");
    const row = settings.find((s: any) => s.key.startsWith("ask_claude:"));
    const c = JSON.parse(row.value);
    c.drafts[0].superseded = true;
    row.value = JSON.stringify(c);
    assert.equal((await reports.POST(req({ chatId: a.chatId, draftId: a.drafts[0].id, reporter: "Aina" }))).status, 409);
  });
});

test("after a release that changes the prompt, the conversation goes on without old reasoning blocks", async () => {
  await run([
    sse([{ type: "thinking", signature: "old" }, { type: "text", text: "Hello." }], "end_turn"),
    sse([{ type: "text", text: "Yes." }], "end_turn"),
  ], async ({ say, asked, settings }) => {
    const a = (await say({ text: "Hi" })).events.at(-1);
    const row = settings.find((s: any) => s.key.startsWith("ask_claude:"));
    row.value = JSON.stringify({ ...JSON.parse(row.value), promptHash: "older" });
    await say({ chatId: a.chatId, text: "Still there?" });
    assert.doesNotMatch(JSON.stringify(asked[1].messages), /thinking/);
    assert.deepEqual(asked[1].messages.map((m: any) => m.role), ["user", "assistant", "user"]);
  });
});

test("refusals and API failures are said in plain words and nothing is saved", async () => {
  await run([sse([{ type: "text", text: "Hm" }], "refusal"), new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "bad key sk-test-secret" } }), { status: 401 })], async ({ say, settings }) => {
    assert.match((await say({ text: "x" })).events.at(-1).error, /declined/);
    const e = (await say({ text: "x" })).events.at(-1).error;
    assert.match(e, /key was refused/);
    assert.doesNotMatch(e, /sk-test/);
    assert.equal(settings.length, 0);
  });
});

test("no key → says so; not signed in → nothing", async () => {
  await run([], async ({ say, asked }) => { assert.equal((await say({ text: "x" })).status, 503); assert.equal(asked.length, 0); }, { key: "" });
  await run([], async ({ say, reports, req, asked }) => {
    assert.equal((await say({ text: "x" })).status, 401);
    assert.equal((await reports.GET(req(undefined, "GET"))).status, 401);
    assert.equal(asked.length, 0);
  }, { signedIn: false });
});

test("Claude can only read and prepare a report; never a Fable model", async () => {
  const m = require("../src/lib/ask-claude-model.ts");
  assert.deepEqual(m.TOOLS.map((t: any) => t.name), ["find_posts", "get_post", "get_company", "where_we_stand", "list_reports", "prepare_report"]);
  assert.doesNotMatch(JSON.stringify([m.ASK_MODEL, m.ASK_FALLBACKS]), /fable|mythos/i);
});

test("browser errors: Publish API failures only, without tokens", () => {
  const o = "https://publish.gershon.ai";
  assert.equal(describeCall(o + "/api/publishing/content/cm1?x=secret", 500, o), "HTTP 500 on /api/publishing/content/cm1");
  assert.equal(describeCall(o + "/api/review/ga_" + "a".repeat(48), 404, o), "HTTP 404 on /api/review/…");
  assert.equal(describeCall(o + "/api/clients", 200, o), null);
  assert.equal(describeCall("https://elsewhere.com/api/x", 500, o), null);
});
