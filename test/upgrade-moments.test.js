// When Caelo mentions a paid plan: after it gave something useful, once, in plain words, and never as a hint about
// what a paid check would find in this project. caelo prompts off and CAELO_NO_PROMPTS hide every one of them.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterRepair, pocketNote } from "../lib/after-scan.js";
import { formatReport } from "../lib/report.js";

const result = (findings = [], change = {}) => ({ target: "app", examined: 3, skipped: 0, truncated: false, status: "completed", coverage: { gaps: {} }, findings, notes: [], ...change });
const finding = (severity) => ({ severity, title: "A finding", file: "a.js", line: 1, ruleId: "x.y", why: "Why.", fix: "Fix." });
const text = (r, options = {}) => formatReport(r, { footer: true, offers: true, guardOffer: true, ...options });
const GUARD = /Caelo Guard \(US\$249\/month\)/g;
const count = (s) => (s.match(GUARD) ?? []).length;

test("a clean, complete scan says once what Guard adds, in the terminal and in an AI assistant", () => {
  for (const client of ["cli", "mcp"]) {
    const out = text(result(), { client });
    assert.equal(count(out), 1, client);
    assert.match(out, /https:\/\/caelo\.sh\/features#guard/);
    assert.match(out, /caelo prompts off/, "it says how to hide the note");
    assert.ok(out.indexOf("grade: Solid") < out.search(/Caelo Guard/), "the result comes first");
  }
  assert.equal(count(text(result([finding("low")]))), 1, "a low finding is not a reason to hold it back");
});

test("nothing is offered while there is something to repair, a gap in the scan, or no wish to hear it", () => {
  for (const [r, options] of [[result([finding("critical")]), {}], [result([finding("high")]), {}], [result([finding("medium")]), { fixable: 1 }], [result(), { quickFix: true }],
    [result([], { status: "partial" }), {}], [result([], { truncated: true }), {}], [result([], { examined: 0 }), {}], [result(), { offers: false }], [result(), { guardOffer: false }], [result(), { footer: false }]])
    assert.equal(count(text(r, options)), 0, JSON.stringify([r.findings.length, r.status, options]));
});

test("the note is the same for every project, so it never hints at a paid finding", () => {
  const line = (r) => text(r).split("\n").find((l) => l.includes("Caelo Guard"));
  assert.equal(line(result()), line(result([finding("low")], { target: "other", examined: 900 })));
  assert.doesNotMatch(line(result()), /\b(we found|found \d|\d+ (more|hidden|paid|other) )/i);
});

test("after a repair, one note says why the next change matters", () => {
  assert.equal(count(afterRepair({ applied: true }, { offers: true, guardOffer: true }) ?? ""), 1);
  assert.match(afterRepair({ applied: true }, { offers: true, guardOffer: true }), /later change/);
  for (const [r, options] of [[{ applied: false }, { offers: true, guardOffer: true }], [{ applied: true }, { offers: false, guardOffer: true }], [{ applied: true }, { offers: true, guardOffer: false }]])
    assert.equal(afterRepair(r, options), null);
});

test("Pocket is mentioned to a Guard customer only while it is on sale and their plan covers one repository", () => {
  const guard = { state: "active", maxRepos: 1 }, pocket = { state: "none", available: true };
  assert.match(pocketNote({ tier: "guard", guard, pocket }), /Caelo Pocket \(US\$999\/month\)[\s\S]*five GitHub repositories[\s\S]*https:\/\/caelo\.sh\/pocket/);
  for (const account of [{ tier: "guard", guard, pocket: { ...pocket, available: false } }, { tier: "guard", guard }, { tier: "free", guard: { state: "none" }, pocket }, { tier: "pocket", guard, pocket }, { tier: "guard", guard: { ...guard, maxRepos: 5 }, pocket }])
    assert.equal(pocketNote(account), null);
});

test("an AI assistant's scan follows the saved choice to hide offers", async (t) => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "caelo-upgrade-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, "project"); fs.mkdirSync(project); fs.writeFileSync(path.join(project, "index.js"), "export const a = 1;\n");
  const before = { ...process.env };
  t.after(() => { for (const k of ["LOCALAPPDATA", "XDG_CONFIG_HOME", "CAELO_NO_PROMPTS"]) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } });
  Object.assign(process.env, { LOCALAPPDATA: dir, XDG_CONFIG_HOME: dir }); delete process.env.CAELO_NO_PROMPTS;
  const { roast } = await import("../lib/mcp.js");
  assert.equal(count(roast(project).content[1].text), 1);
  process.env.CAELO_NO_PROMPTS = "1";
  assert.equal(count(roast(project).content[1].text), 0);
});
