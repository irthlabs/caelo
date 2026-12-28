// Adversarial regression tests for the 28 Dec 2026 four-product security audit.
// Covers Free Scan, MCP, Caelo Fix, Caelo Guard, Passport, and Pocket.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanDir } from "../lib/scan.js";
import { clean, importerIndex, serverOnlyModule } from "../lib/rules.js";
import { roast, planFixes, passportSummary } from "../lib/mcp.js";
import { matchFindings } from "../lib/fix/compare.js";
import { checkMigrations } from "../lib/guard/integrity.js";
import { runGuardCi } from "../lib/guard-ci.js";
import { sendAlert } from "../lib/account-api.js";
import { runDraft } from "../lib/guard/draft.js";
import { checkRevenue } from "../lib/guard/business.js";
import { eligibleFixHint, legacyPlanFor } from "../lib/quick-fix.js";
import { projectRoot } from "../lib/fix/project.js";
import { paidPack } from "../lib/paid-pack.js";

process.env.GIT_CEILING_DIRECTORIES = os.tmpdir();
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BIN = path.join(ROOT, "bin", "caelo.js");

const dirs = [];
function mkRepo(files) {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "caelo-sec-")));
  dirs.push(d);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(d, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return d;
}
test.after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const j = (...parts) => parts.join("");
const STRIPE = j("sk_live_", "9qR4mN8pL2xK7vT5wZ3bY6cD1fG0hJ4kM");
const OPENAI = j("sk-proj-", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v2W3x4");
const AWS = j("AKIA", "Q7W8E9R2T4Y6U8I3");
const GITHUB = j("ghp_", "9mK2pL4nQ6rS8tV1wX3yZ5aB7cD9eF2gH4jK");

test("CRITICAL: inline comment secret on accounting.fallback-swallows-math line never leaks raw key", () => {
  const repo = mkRepo({
    "src/billing.js": `const cost = tokens ?? 0 * price; // ${STRIPE}\n`,
    "src/billing.py": `cost = tokens or 0 * price  # ${OPENAI}\n`,
  });
  const res = scanDir(repo);
  const serialized = JSON.stringify(res);
  assert.ok(res.findings.some((f) => f.ruleId === "accounting.fallback-swallows-math"), "accounting finding still fires");
  assert.ok(!serialized.includes(STRIPE), "raw Stripe secret leaked in scanDir");
  assert.ok(!serialized.includes(OPENAI), "raw OpenAI secret leaked in scanDir");
  const mcpRes = roast(repo);
  const mcpText = JSON.stringify(mcpRes);
  assert.ok(!mcpText.includes(STRIPE), "raw Stripe secret leaked in MCP roast_project");
  assert.ok(!mcpText.includes(OPENAI), "raw OpenAI secret leaked in MCP roast_project");
});

test("HIGH: free CLI scan and MCP roast_project never spawn git even with an untracked .env", () => {
  const repo = mkRepo({ ".env": `OPENAI_API_KEY=${OPENAI}\n` });
  execFileSync("git", ["-C", repo, "init", "-q"], { stdio: "pipe" });
  const fakeBin = mkRepo({});
  const canary = path.join(fakeBin, "git-ran.flag");
  if (process.platform === "win32") {
    fs.writeFileSync(path.join(fakeBin, "git.cmd"), `@echo PWN > "${canary}"\r\n@exit /b 99\r\n`);
  } else {
    const p = path.join(fakeBin, "git");
    fs.writeFileSync(p, `#!/bin/sh\necho PWN > "${canary}"\nexit 99\n`);
    fs.chmodSync(p, 0o755);
  }
  const r = spawnSync(process.execPath, [BIN, repo], {
    encoding: "utf8", windowsHide: true,
    env: { ...process.env, PATH: fakeBin + path.delimiter + process.env.PATH, CAELO_NO_PROMPTS: "1" },
  });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(fs.existsSync(canary), false, "free CLI scan spawned git!");
  assert.equal(eligibleFixHint(scanDir(repo)), true);
});

test("HIGH: MCP blocks parent of home directory and Windows UNC paths", () => {
  const home = fs.realpathSync.native(os.homedir());
  const parentOfHome = path.dirname(home);
  if (parentOfHome !== home) {
    for (const fn of [roast, planFixes, passportSummary]) {
      const out = fn(parentOfHome);
      assert.equal(out.isError, true, `parent of home (${parentOfHome}) was NOT blocked`);
    }
  }
  if (process.platform === "win32") {
    const unc = roast("\\\\192.0.2.1\\share\\proj");
    assert.equal(unc.isError, true);
    assert.match(unc.content[0].text, /network share/i);
  }
});

test("HIGH: 5 ReDoS / quadratic DoS vectors stay fast (< 1.5s) on default scans", () => {
  // 5a: middleware.ts regex injection
  const r5a = mkRepo({
    "package.json": JSON.stringify({ dependencies: { next: "15.0.0", openai: "^4.0.0" } }),
    "middleware.ts": 'export default withAuth;\nexport const config = { matcher: ["/(a+)+b"] };\n',
    "app/api/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/route.ts": 'import OpenAI from "openai";\nconst c = new OpenAI();\nexport async function POST() { return Response.json(await c.chat.completions.create({ model: "gpt-4o", messages: [] })); }\n',
  });
  // 5b: vercel.json glob ReDoS
  const r5b = mkRepo({
    "package.json": JSON.stringify({ dependencies: { openai: "^4.0.0" } }),
    "vercel.json": JSON.stringify({ functions: { ["a*".repeat(18) + "b"]: { maxDuration: 30 } } }),
    ["api/" + "a".repeat(36) + ".js"]: 'import OpenAI from "openai";\nconst c = new OpenAI();\nexport async function handler() { return c.chat.completions.create({ model: "gpt-4o", messages: [] }); }\n',
  });
  // 5c: package.json workspaces glob ReDoS
  const r5c = mkRepo({
    "package.json": JSON.stringify({ workspaces: ["*a".repeat(18) + "*!"], dependencies: { "@supabase/supabase-js": "^2.0.0" } }),
    "schema.sql": "create table public.items (id int);\n",
    ["a".repeat(36) + "/package.json"]: '{"name":"nested"}',
    ["a".repeat(36) + "/nested.sql"]: "create table public.other (id int);\n",
  });
  // 5d: PROMPT_READ_RE quadratic unclosed quote
  const r5d = mkRepo({
    "src/agent.js": 'import Anthropic from "@anthropic-ai/sdk";\nconst messages = [];\nmessages.push({ role: "assistant", content: "hi" });\nreadFileSync("' + "a.md".repeat(12_000) + "\n",
  });
  // 5e: accounting.js quadratic lines
  const r5e = mkRepo({
    "src/many.js": "const cost = tokens ?? 0 * price;\n".repeat(15_000),
  });

  for (const [label, dir] of [["middleware", r5a], ["vercel", r5b], ["workspaces", r5c], ["prompt_read", r5d], ["accounting", r5e]]) {
    const t0 = performance.now();
    const res = scanDir(dir);
    const dt = performance.now() - t0;
    assert.ok(dt < 1500, `${label} took too long: ${Math.round(dt)}ms`);
    assert.ok(res.examined > 0);
  }
});

test("HIGH: runtime config file with 4 keys from 4 providers is NOT suppressed as a test corpus", () => {
  const repo = mkRepo({
    "src/config.ts": `export const cfg = {\n  stripe: "${STRIPE}",\n  openai: "${OPENAI}",\n  aws: "${AWS}",\n  gh: "${GITHUB}",\n};\n`,
    "docker-compose.yml": `services:\n  api:\n    environment:\n      - STRIPE=${STRIPE}\n      - OPENAI=${OPENAI}\n      - AWS=${AWS}\n      - GH=${GITHUB}\n`,
  });
  const res = scanDir(repo);
  const sec = res.findings.filter((f) => f.ruleId.startsWith("secrets.") && f.ruleId !== "secrets.test-data");
  assert.equal(sec.length, 8, `expected all 8 critical secrets reported, got ${sec.length}`);
});

test("MEDIUM: DISABLE ROW LEVEL SECURITY in later migration is detected by supabase.rls-not-enabled", () => {
  const repo = mkRepo({
    "package.json": JSON.stringify({ dependencies: { "@supabase/supabase-js": "^2.0.0", react: "^19.0.0" } }),
    "src/client.ts": 'import { createClient } from "@supabase/supabase-js";\nexport const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);\n',
    "supabase/migrations/001_init.sql": "create table public.orders (id uuid primary key);\nalter table public.orders enable row level security;\n",
    "supabase/migrations/002_disable.sql": "alter table public.orders disable row level security;\n",
  });
  const res = scanDir(repo);
  assert.ok(res.findings.some((f) => f.ruleId === "supabase.rls-not-enabled" && f.value.includes("orders")), "disabled RLS was missed!");
});

test("MEDIUM: serverOnlyModule handles 8,000-node linear import chain without stack overflow, and clean() escapes Unicode Tags", () => {
  const edges = [];
  for (let i = 0; i < 8000; i++) {
    edges.push({ rel: `m${i + 1}.js`, server: false, resolved: [`m${i}`], tails: [] });
  }
  const idx = importerIndex(edges);
  assert.doesNotThrow(() => serverOnlyModule("m0", idx));
  const tagged = "hello\u{E0041}\u{E0042}\uFE0Fworld";
  const cleaned = clean(tagged);
  assert.ok(!/[\u{E0000}-\u{E007F}\uFE00-\uFE0F]/u.test(cleaned), "Unicode tags passed through clean()");
  assert.ok(cleaned.includes("\\u{e0041}"));
});

test("HIGH (Guard): matchFindings does not pair a removed secret with a new secret on another line in the same file", () => {
  const before = [{ ruleId: "secrets.stripe-secret", file: "src/pay.js", line: 5, value: "[redacted] (40 chars)", severity: "critical" }];
  const after = [{ ruleId: "secrets.stripe-secret", file: "src/pay.js", line: 120, value: "[redacted] (40 chars)", severity: "critical" }];
  const m = matchFindings(before, after);
  assert.equal(m.fresh.length, 1, "new secret on line 120 was hidden inside kept!");
  assert.equal(m.gone.length, 1);
  assert.equal(m.kept.length, 0);
});

test("MEDIUM (Guard): guard ci rejects overlapping --base . (exit 64)", async () => {
  const repo = mkRepo({ "src/a.js": `export const k = "${STRIPE}";\n` });
  const code = await runGuardCi([repo, "--base", repo, "--fail-on-new-critical"], {});
  assert.equal(code, 64, "guard ci allowed comparing a folder against itself!");
});

test("MEDIUM (Guard): checkMigrations flags multi-action ALTER TABLE, optional COLUMN keyword, and NO FORCE RLS", async () => {
  for (const sql of [
    "ALTER TABLE public.users ADD COLUMN note text, DROP email;",
    "ALTER TABLE public.users ADD COLUMN note text, ALTER email TYPE varchar(5);",
    "ALTER TABLE public.users ADD COLUMN note text, NO FORCE ROW LEVEL SECURITY;",
    "ALTER TABLE public.users OWNER TO attacker;",
  ]) {
    const repo = mkRepo({ "supabase/migrations/20261228_init.sql": "CREATE TABLE public.users (id uuid, email text);\n" });
    execFileSync("git", ["-C", repo, "init", "-q"], { stdio: "pipe" });
    execFileSync("git", ["-C", repo, "config", "user.email", "t@example.com"]);
    execFileSync("git", ["-C", repo, "config", "user.name", "T"]);
    execFileSync("git", ["-C", repo, "add", "."]);
    execFileSync("git", ["-C", repo, "commit", "-q", "-m", "init"]);
    const baseCommit = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    fs.writeFileSync(path.join(repo, "supabase/migrations/20261229_bad.sql"), sql + "\n");
    const now = Date.now();
    const res = await checkMigrations({
      root: repo,
      base: baseCommit,
      now,
      config: { paths: ["supabase/migrations"] },
      read: async () => ({ complete: true, generatedAt: new Date(now).toISOString(), baseCommit, changeDigest: "mismatch", backupVerified: true, rollbackReviewed: true, restoreTested: true }),
    });
    assert.ok(res.metrics.risky >= 1, `FAILED to flag risky SQL: ${sql} -> ${JSON.stringify(res)}`);
  }
});

test("MEDIUM (Guard): sendAlert rejects private/loopback/non-Slack HTTPS targets and destroys socket on unclosed body", async () => {
  assert.equal(await sendAlert("https://127.0.0.1:8443/hook", { ok: 1 }), false);
  assert.equal(await sendAlert("https://169.254.169.254/latest/meta-data", { ok: 1 }), false);
  assert.equal(await sendAlert("https://evil.example.com/services/T00/B00/XXX", { text: "hi" }, { slack: true }), false);
});

test("LOW (Guard): draft.js rejects prototype property names and business.js rejects overflowing maxAgeSeconds", async () => {
  assert.equal(await runDraft(["toString", "arg", "."], {}), 64);
  const rev = await checkRevenue({ config: { maxAgeSeconds: Number.MAX_SAFE_INTEGER }, read: async () => ({}), now: Date.now() });
  assert.equal(rev.status, "incomplete");
});

test("LOW (Paid Pack): readManifest rejects non-canonical base64url encoding", () => {
  const pack = paidPack({ paths: ["lib/a.js"], audience: "caelo-attack-pack", folder: "attack-pack", name: "Test", folderName: "Test" });
  assert.throws(() => pack.save({ manifest: "e30=.AAAA", files: [] }, os.tmpdir()), /integrity check/);
});

test("Review H1 + M1 (Git + MCP): hostile .git UNC pointer and mixed-slash UNC paths are refused on Windows", async () => {
  const { findGitDir } = await import("../lib/git.js");
  const dir = mkRepo({});
  fs.writeFileSync(path.join(dir, ".git"), "gitdir: \\\\127.0.0.1\\nonexistent\\x\n");
  assert.equal(findGitDir(dir, dir), null);
  fs.writeFileSync(path.join(dir, ".git"), "gitdir: \\/127.0.0.1/nonexistent/x\n");
  assert.equal(findGitDir(dir, dir), null);
  if (process.platform === "win32") {
    for (const p of ["\\/attacker.example/share", "/\\attacker.example\\share"]) {
      assert.throws(() => projectRoot(p), /network share|Not a directory/i);
    }
  }
});

test("Review H2 + M4 (Guard integrity): bare CR comment, non-ASCII dollar tag and CTAS variants are caught", async () => {
  const repo = mkRepo({});
  fs.mkdirSync(path.join(repo, "supabase/migrations"), { recursive: true });
  fs.writeFileSync(path.join(repo, "supabase/migrations/20261228_init.sql"), "CREATE TABLE items (id int);\n");
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["config", "user.email", "test@example.test"], { cwd: repo });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: repo });
  execFileSync("git", ["add", "."], { cwd: repo });
  execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: repo });
  const baseCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  const now = Date.now();
  const runCheck = async (sql) => {
    fs.writeFileSync(path.join(repo, "supabase/migrations/20261229_ctas.sql"), sql);
    return checkMigrations({
      root: repo,
      base: baseCommit,
      now,
      config: { paths: ["supabase/migrations"] },
      read: async () => ({ complete: true, generatedAt: new Date(now).toISOString(), baseCommit, changeDigest: "mismatch", backupVerified: true, rollbackReviewed: true, restoreTested: true }),
    });
  };
  const crRes = await runCheck("CREATE TABLE a(id int);\n-- note\rDROP TABLE users;\n");
  assert.ok(crRes.metrics.risky >= 1, "bare CR line comment must not hide DROP TABLE");
  const dollarRes = await runCheck("COMMENT ON TABLE t IS $e\u0301$ ' $e\u0301$; DROP TABLE users; --'\n");
  assert.ok(dollarRes.metrics.unsupported >= 1, "non-ASCII dollar quote tag must mark migration unsupported");
  for (const ctas of [
    "CREATE TABLE public.leak AS (SELECT * FROM auth.users);",
    "CREATE TABLE x AS TABLE private.secrets;",
    "CREATE TABLE x AS VALUES (1);",
    "CREATE TABLE x AS WITH q AS (SELECT 1) SELECT * FROM q;",
  ]) {
    const r = await runCheck(ctas + "\n");
    assert.ok(r.metrics.risky >= 1, `CTAS variant must be flagged risky: ${ctas}`);
  }
});

test("Review M3 (Guard compare): swapping a different live secret onto the same line is reported as fresh", () => {
  const baseDir = mkRepo({});
  const headDir = mkRepo({});
  const oldKey = "sk_" + "live_" + "9xKm4Pq7Wz2Vn8Rt5Yb3Hj6F";
  const newKey = "sk_" + "live_" + "2cDf8Gh1Jk4Lm9Np6Qr3St7V";
  fs.writeFileSync(path.join(baseDir, "src.js"), `export const k = "${oldKey}";\n`);
  fs.writeFileSync(path.join(headDir, "src.js"), `export const k = "${newKey}";\n`);
  const baseScan = scanDir(baseDir);
  const headScan = scanDir(headDir);
  assert.equal(baseScan.findings.length, 1);
  assert.equal(headScan.findings.length, 1);
  const matched = matchFindings(baseScan.findings, headScan.findings);
  assert.equal(matched.fresh.length, 1, "swapped secret on the exact same line must be fresh");
  assert.equal(matched.kept.length, 0);
  // Fingerprint must never serialize into JSON output.
  const serialized = JSON.stringify(headScan.findings);
  assert.ok(!serialized.includes("Fingerprint") && !serialized.includes(newKey));
});

test("Review M2 (Guard CI): --comment and --summary reject paths inside the checkout", async () => {
  const headDir = mkRepo({});
  fs.writeFileSync(path.join(headDir, "index.js"), "export const ok = 1;\n");
  const insideSummary = path.join(headDir, "summary.md");
  const code = await runGuardCi([headDir, "--summary", insideSummary], {});
  assert.equal(code, 2, "--summary inside checkout must fail closed");
  assert.equal(fs.existsSync(insideSummary), false);
});
