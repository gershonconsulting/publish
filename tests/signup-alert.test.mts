import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as mod from "../src/lib/signup-alert.ts";

// tsx may expose a CJS module under `default`.
const { buildSignupAlert, sendSignupAlert, signupCompany } = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod;

const user = { id: "u1", name: "Nia <New>", email: "nia@acme.io", country: "FR" };

test("alert goes to report@ with the standard subject", () => {
  const m = buildSignupAlert("Publish", "publish.gershon.ai", user);
  assert.deepEqual(m.to, ["report@gershonconsulting.com"]);
  assert.match(m.from, /@gershon\.ai>$/);
  assert.equal(m.subject, "Publish by Gershon.AI - acme.io - New registration - Nia <New>");
  assert.ok(m.html.includes("Nia &lt;New&gt;"));
  assert.equal(signupCompany("x@gmail.com"), "Unknown company");
});

test("sends once per account and never throws", async () => {
  const real = globalThis.fetch;
  try {
    const calls: RequestInit[] = [];
    globalThis.fetch = (async (_u: unknown, o: RequestInit) => (calls.push(o), new Response("{}"))) as typeof fetch;
    assert.equal(await sendSignupAlert("Publish", "publish.gershon.ai", user, "k"), true);
    assert.equal((calls[0].headers as Record<string, string>)["Idempotency-Key"], "signup-u1");
    assert.equal(await sendSignupAlert("Publish", "publish.gershon.ai", user, ""), false);
    assert.equal(calls.length, 1);
    globalThis.fetch = (async () => { throw new Error("down"); }) as typeof fetch;
    assert.equal(await sendSignupAlert("Publish", "publish.gershon.ai", user, "k"), false);
  } finally {
    globalThis.fetch = real;
  }
});

test("self-registration triggers the alert", () => {
  const flow = readFileSync(new URL("../src/lib/linkedin-login-flow.ts", import.meta.url), "utf8");
  assert.match(flow, /via: "linkedin-self-registration"[\s\S]*?await sendSignupAlert\("Publish"/);
});
