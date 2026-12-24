// Runs every test file that needs no database and no browser. Used by `npm test`,
// by CI and (through `prebuild`) by the production deploy: a failing test stops the build.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Skipped on purpose:
const SKIP = [
  /^remote-collect.*\.test\.mts$/, // need a Postgres database
  /^real-chromium.*/, //              needs a real browser
];
const all = readdirSync(join(root, "tests")).filter((f) => /\.test\.m(ts|js)$/.test(f)).sort();
const run = all.filter((f) => !SKIP.some((re) => re.test(f)));
const skipped = all.filter((f) => !run.includes(f));
if (!run.length) { console.error("No test file found"); process.exit(1); }
if (skipped.length) console.log(`Skipped (database or browser needed): ${skipped.join(", ")}`);
const tsx = join(root, "node_modules", "tsx", "dist", "cli.mjs");
// The tests decide their own environment: a build's NODE_ENV=production must not change them.
const env = { ...process.env, NODE_ENV: "test" };
const r = spawnSync(process.execPath, [tsx, "--tsconfig", "tests/tsconfig.test.json", "--test", ...run.map((f) => `tests/${f}`)], { cwd: root, stdio: "inherit", env });
process.exit(r.status ?? 1);
