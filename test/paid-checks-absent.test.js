// The attack checks are part of the paid plans. Their files are not in the public repository or the npm package,
// and the free tool must work the same without them.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PRIVATE = ["lib/attack-rules-a.js", "lib/attack-rules-b.js", "lib/fix/fixers-attack-a.js", "lib/fix/fixers-attack-b.js"];

test("the paid check files are kept out of the repository and the npm package", () => {
  const files = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).files;
  const ignored = readFileSync(path.join(ROOT, ".gitignore"), "utf8").split(/\r?\n/);
  for (const f of PRIVATE) {
    assert.ok(files.includes(`!${f}`), `${f} in package.json`);
    assert.ok(ignored.includes(f), `${f} in .gitignore`);
  }
});

test("without them a scan finishes, and reports the same as a free scan", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "caelo-absent-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // A copy of the shipped program with the private files taken out, so this also holds on a machine that has them.
  const app = path.join(dir, "caelo"), repo = path.join(dir, "repo");
  cpSync(path.join(ROOT, "lib"), path.join(app, "lib"), { recursive: true, filter: (f) => !/attack-(?:rules-)?[ab]\.js$/.test(f) });
  cpSync(path.join(ROOT, "package.json"), path.join(app, "package.json"));
  const { scanDir } = await import(pathToFileURL(path.join(app, "lib", "scan.js")));
  mkdirSync(path.join(repo, "src"), { recursive: true });
  writeFileSync(path.join(repo, "src", "hook.js"), 'export function validHook(req) {\n  if (req.headers["x-signature"] !== process.env.WEBHOOK_SECRET) return false;\n  return true;\n}\n');
  const free = scanDir(repo), asked = scanDir(repo, { attacks: true });
  assert.equal(asked.status, "completed");
  assert.deepEqual(asked.findings, free.findings);
  assert.ok(!asked.findings.some((f) => f.paid));
});

test("no file of the npm package names a paid check", () => {
  const shipped = ["README.md", ...["bin", "lib"].flatMap((d) => readdirSync(path.join(ROOT, d), { recursive: true }).map((f) => `${d}/${String(f).replace(/\\/g, "/")}`))]
    .filter((f) => /\.(?:js|mjs|json|md)$/.test(f) && !PRIVATE.includes(f));
  assert.ok(shipped.length > 10);
  for (const f of shipped) assert.doesNotMatch(readFileSync(path.join(ROOT, f), "utf8"), /\battack\.[a-z]+-[a-z-]+/, f);
});
