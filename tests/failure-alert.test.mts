// Run: node node_modules/tsx/dist/cli.mjs --test tests/failure-alert.test.mts
// v0.42.0 (Olivier 2026-12-23): social@ is emailed as soon as a post fails.
import { test } from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import * as mod from "../src/lib/failure-alert.ts";
const f = ((mod as any).default ?? mod) as typeof mod;
const MIN = 60000;

const entry = (more: Partial<mod.FailureEntry> = {}): mod.FailureEntry => ({ kind: "failed", company: "Altavia", network: "LinkedIn", reason: "LinkedIn refused the picture.", link: "https://publish.gershon.ai/publishing/calendar?client=alt&item=i1", when: "scheduled Dec 23", excerpt: "Hello", ...more });

test("subject: one post / several posts / several companies", () => {
  assert.equal(f.failureSubject([entry()]), "Publish by Gershon.AI - Altavia - Post failed to publish - ⚠ LinkedIn");
  assert.equal(f.failureSubject([entry(), entry({ network: "X" })]), "Publish by Gershon.AI - Altavia - Posts failed to publish - ⚠ 2 posts · LinkedIn + X");
  assert.match(f.failureSubject([entry(), entry({ company: "WALLIX" })]), /^Publish by Gershon\.AI - All clients - /);
});

test("body: reason, link, escaping; a post that may be live is never 'just retry'", () => {
  const html = f.failureHtml([entry({ company: "A<b>" })]);
  assert.ok(html.includes("A&lt;b&gt;") && html.includes("client=alt&amp;item=i1") && html.includes("refused the picture"));
  assert.ok(f.isUnclear("stuck", ""));
  assert.ok(f.isUnclear("failed", "Timeout — check the network before retrying, it may have gone out."));
  assert.ok(!f.isUnclear("failed", "Token expired"));
  assert.match(f.whatToDo(entry({ unclear: true })), /^Look on LinkedIn first/);
});

test("recipients: always social@, plus a different workspace alert address", () => {
  assert.deepEqual(f.failureRecipients(null), ["social@gershonconsulting.com"]);
  assert.deepEqual(f.failureRecipients("Social@gershonconsulting.com"), ["social@gershonconsulting.com"]);
  assert.deepEqual(f.failureRecipients("ops@x.com"), ["social@gershonconsulting.com", "ops@x.com"]);
});

test("the real sweep(): alert at once, once per failure, grouped, retried when Resend is down", async () => {
  const require = createRequire(import.meta.url);
  const realNow = Date.now, realFetch = globalThis.fetch, realKey = process.env.RESEND_API_KEY, loader = (Module as any)._load;
  // Tuesday 2026-12-22 06:00 New York: before 10:00, when the daily digest would still be silent.
  let now = Date.UTC(2026, 11, 22, 11, 0);
  const settings = new Map<string, string>();
  const post = (id: string, more: any = {}) => ({ id, organizationId: "org", clientId: "alt", contentId: "c-" + id, platform: "LINKEDIN", target: "altavia", text: `Post ${id}`, status: "SCHEDULED", scheduledAt: new Date(now - 5 * MIN), claimedAt: null, postedAt: null, verifiedAt: null, alertedAt: null, lastError: null, attempts: 0, ...more });
  const posts: any[] = [];
  const items: any[] = [];
  const add = (p: any) => { posts.push(p); items.push({ id: p.contentId, organizationId: "org", version: 1, status: "SCHEDULED", scheduledAt: p.scheduledAt }); return p; };
  const ok = (row: any, where: any = {}): boolean => Object.entries(where).every(([k, v]: any) => {
    if (k === "OR") return v.some((w: any) => ok(row, w));
    if (v === null || typeof v !== "object" || v instanceof Date) return v === undefined || row[k] === v;
    const c = (x: any) => (x == null ? NaN : +x);
    return (!v.in || v.in.includes(row[k])) && (!v.notIn || !v.notIn.includes(row[k])) && (!("lt" in v) || c(row[k]) < +v.lt) && (!("lte" in v) || c(row[k]) <= +v.lte) && (!("gt" in v) || c(row[k]) > +v.gt) && (!("gte" in v) || c(row[k]) >= +v.gte);
  });
  const table = (rows: () => any[], shape = (x: any) => x) => ({
    findMany: async (q: any = {}) => rows().filter((r) => ok(r, q.where)).map((r) => shape({ ...r })),
    findUnique: async (q: any = {}) => { const r = rows().find((x) => ok(x, q.where)); return r ? shape({ ...r }) : null; },
    findFirst: async (q: any = {}) => { const r = rows().find((x) => ok(x, q.where)); return r ? shape({ ...r }) : null; },
    update: async ({ where, data }: any) => Object.assign(rows().find((r) => ok(r, where)), data),
    create: async ({ data }: any) => data,
  });
  const db = {
    scheduledPost: table(() => posts), contentItem: table(() => items, (i) => ({ ...i, deliveries: posts.filter((p) => p.contentId === i.id) })),
    client: table(() => [{ id: "alt", organizationId: "org", name: "Altavia" }]), socialPost: table(() => []), contentComment: table(() => []),
    orgSetting: {
      findUnique: async ({ where }: any) => { const k = where.organizationId_key.key; return settings.has(k) ? { key: k, value: settings.get(k) } : null; },
      findMany: async () => [],
      upsert: async ({ where, create }: any) => { settings.set(where.organizationId_key.key, create.value); },
    },
  };
  let down = false;
  const sent: any[] = [];
  (Module as any)._load = function (id: string, ...args: any[]) {
    if (id === "@/lib/db-raw") return { __esModule: true, default: db };
    if (id === "@/lib/linked-publish") return { apiPublishDue: async () => ({ posted: 0, failed: 0 }) };
    return loader.call(this, id, ...args);
  };
  Date.now = () => now;
  process.env.RESEND_API_KEY = "test";
  globalThis.fetch = (async (_u: any, init: any) => {
    if (down) return new Response('{"message":"bad"}', { status: 422 });
    sent.push({ ...JSON.parse(init.body), key: init.headers["Idempotency-Key"] });
    return new Response('{"id":"e"}', { status: 200 });
  }) as any;
  try {
    const { sweep } = require("../src/lib/publishing.ts");
    const fail = (p: any, why: string) => Object.assign(p, { status: "FAILED", alertedAt: new Date(now), lastError: why });

    // Still scheduled, inside the grace period: nothing.
    const a = add(post("a"));
    await sweep("org");
    assert.equal(sent.length, 0);

    // It fails → one email to social@ on the very next sweep, then never again.
    fail(a, "Token expired");
    await sweep("org"); now += MIN; await sweep("org"); now += 5 * 60 * MIN; await sweep("org");
    assert.equal(sent.length, 1, "one email, and no digest repeating it after 10:00");
    assert.deepEqual(sent[0].to, ["social@gershonconsulting.com"]);
    assert.equal(sent[0].subject, "Publish by Gershon.AI - Altavia - Post failed to publish - ⚠ LinkedIn");
    assert.ok(sent[0].html.includes("Token expired") && sent[0].html.includes("item=c-a") && sent[0].html.includes("PUB-219"));

    // Retry that fails again → a new alert.
    a.scheduledAt = new Date(now); fail(a, "Token expired again");
    await sweep("org");
    assert.equal(sent.length, 2);

    // Two more within 10 minutes → held, then ONE email: a post missed (grace over) and one never reported back.
    now += 2 * MIN;
    const b = add(post("b", { scheduledAt: new Date(now - 121 * MIN) }));
    const c = add(post("c", { platform: "TWITTER", status: "POSTING", claimedAt: new Date(now - 21 * MIN) }));
    await sweep("org");
    assert.deepEqual([b.status, c.status, sent.length], ["MISSED", "FAILED", 2]);
    assert.equal(items.find((i) => i.id === "c-b").status, "FAILED", "the post shows Failed in Publish");
    now += 9 * MIN; await sweep("org");
    assert.equal(sent.length, 3);
    assert.match(sent[2].subject, /⚠ 2 posts · LinkedIn \+ X$/);
    assert.ok(sent[2].html.includes("Look on X first"));

    // Resend down: tried again by the next sweep, no digest in between.
    now += 60 * MIN; down = true;
    fail(add(post("d")), "Refused");
    await sweep("org"); assert.equal(sent.length, 3);
    down = false; now += MIN; await sweep("org");
    assert.equal(sent.length, 4);
    assert.ok(sent[3].html.includes("Refused") && sent[3].html.includes("PUB-219"));
  } finally {
    Date.now = realNow; globalThis.fetch = realFetch; (Module as any)._load = loader;
    if (realKey === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = realKey;
  }
});
