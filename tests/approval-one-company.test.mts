// One approval link never holds the posts of two companies.
import assert from "node:assert/strict";
import * as ns from "../src/lib/approval-links-model";
const { mixesCompanies } = ((ns as any).default ?? ns) as typeof import("../src/lib/approval-links-model");

assert.equal(mixesCompanies([{ clientId: "a" }, { clientId: "a" }]), false);
assert.equal(mixesCompanies([{ clientId: "a" }, { clientId: "b" }]), true);
assert.equal(mixesCompanies([{ clientId: "a" }, { clientId: null }]), false);
assert.equal(mixesCompanies([]), false);
console.log("ok: one approval link, one company");
