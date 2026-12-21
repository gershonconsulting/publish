import assert from "node:assert/strict";
import { test } from "node:test";
import Module, { createRequire } from "node:module";

test("client feedback records the exchange and alerts the team without rewriting content", async () => {
  const require = createRequire(import.meta.url);
  const item = { id: "post", organizationId: "org", clientId: "client", text: "Original LinkedIn text", textX: "Original X text", version: 3, status: "IN_REVIEW" };
  const events: any[] = [], alerts: any[] = [], writes: any[] = [];
  const loader = (Module as any)._load;
  (Module as any)._load = function (id: string, ...args: any[]) {
    if (id === "@/lib/db-raw") return { __esModule: true, default: {
      contentItem: { findFirst: async () => ({ ...item }), update: async ({ data }: any) => { writes.push(data); Object.assign(item, data); } },
      client: { findFirst: async () => ({ name: "Client company" }) },
    } };
    if (id === "@/lib/publishing") return {
      addEvent: async (...args: any[]) => events.push(args),
      alertTeamBurst: async (...args: any[]) => alerts.push(args),
      esc: (s: string) => s, quote: (s: string) => `<blockquote>${s}</blockquote>`,
    };
    if (id === "@/lib/publishing-mail") return { publishLink: () => "https://example.com/publishing" };
    if (id === "@/lib/picture-choices") return {};
    if (id.includes("publishing-revise") || id === "@/lib/autopilot") throw new Error("Feedback must never invoke AI revision");
    return loader.call(this, id, ...args);
  };
  try {
    const { clientAction } = require("../src/lib/publishing-review.ts");
    const original = { ...item };
    const out: any = {};
    assert.equal(await clientAction("org", "client", "post", "comment", "Reviewer", "Change the intro", out), null);
    assert.deepEqual(item, original);
    assert.deepEqual(writes, []);
    assert.equal(events[0][3], "comment");
    assert.equal(alerts[0][2], "CLIENT_COMMENTED");
    assert.equal(await clientAction("org", "client", "post", "request_changes", "Reviewer", "Replace the picture", out), null);
    assert.deepEqual(writes, [{ status: "CHANGES_REQUESTED" }]);
    assert.deepEqual(item, { ...original, status: "CHANGES_REQUESTED" });
    assert.equal(events[1][3], "changes_requested");
    assert.equal(alerts[1][2], "CLIENT_CHANGES");
    assert.equal(out.revised, undefined);
    assert.match(alerts[1][5], /make any changes manually/);
  } finally { (Module as any)._load = loader; }
});
