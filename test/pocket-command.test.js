// caelo pocket: the release tools are not in this package. caelo.sh sends them to an account or a CI token with an
// active Caelo Pocket plan, and Caelo checks the signature before it runs anything. The tools here are stand-ins.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { POCKET_FILES } from "../lib/pocket-pack.js";
import { VERSION } from "../lib/version.js";

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TOKEN = "caelo_cli_" + "A".repeat(43), CI_TOKEN = "caelo_guard_" + "C".repeat(43);
const pair = generateKeyPairSync("ed25519"), other = generateKeyPairSync("ed25519");
const release = { enabled: true, kid: "test-runtime", spki: pair.publicKey.export({ type: "spki", format: "der" }).toString("base64url") };
const RUN = 'export async function runPocketReview(args, tools) { const s = await tools.scan(); console.log("TOOLS RAN " + args.join(" ") + " examined=" + s.examined + " attacks=" + s.attacks); return 1; }\n';
const source = (file) => (file === "lib/pocket-review.js" ? RUN : "export const stand = 1;\n");
function answer({ key = pair.privateKey, version = VERSION, audience = "caelo-pocket-pack", change = false } = {}) {
  const files = POCKET_FILES.map((p) => ({ path: p, source: source(p) }));
  const manifest = { v: 1, iss: "caelo.sh", aud: audience, kid: release.kid, version, files: files.map((f) => ({ path: f.path, sha256: createHash("sha256").update(f.source).digest("hex") })) };
  const body = Buffer.from(JSON.stringify(manifest)).toString("base64url");
  if (change) files[0].source += "globalThis.x = 1;\n";
  return { manifest: body + "." + sign(null, Buffer.from(body), key).toString("base64url"), files };
}
const REFUSED = [403, { error: "pocket_required", message: "The release tools come with an active Caelo Pocket subscription." }];

async function setup(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "caelo-pocket-command-")));
  const app = path.join(base, "app"), state = path.join(base, "state"), project = path.join(base, "project");
  for (const name of ["bin", "lib", "package.json"]) fs.cpSync(path.join(SRC, name), path.join(app, name), { recursive: true });
  fs.mkdirSync(project); fs.writeFileSync(path.join(project, "index.js"), "const value = 1;\n");
  const file = path.join(app, "lib", "fix", "release.js");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/export const FIX_RELEASE = .*/, `export const FIX_RELEASE = ${JSON.stringify(release)};`));
  const requests = [], routes = {};
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const route = req.url.replace("/api/fixes/", "");
    requests.push({ route, body: JSON.parse(body), auth: req.headers.authorization });
    const [status, data] = routes[route]?.() ?? [404, { error: "not_found", message: "Page not found." }];
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.close(); fs.rmSync(base, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(app, "lib", "account-release.js"), `export const ACCOUNT_ORIGIN = "http://127.0.0.1:${server.address().port}";\n`);
  const run = (args, env = {}) => new Promise((done) => {
    const clean = { ...process.env };
    for (const name of ["CAELO_GUARD_TOKEN", "GITHUB_REPOSITORY", "GITHUB_TOKEN", "GH_TOKEN"]) delete clean[name];
    const child = spawn(process.execPath, [path.join(app, "bin", "caelo.js"), ...args], { cwd: project, windowsHide: true, env: { ...clean, LOCALAPPDATA: state, XDG_STATE_HOME: state, XDG_CONFIG_HOME: state, ...env } });
    let out = "", err = "";
    child.stdout.on("data", (c) => { out += c; }); child.stderr.on("data", (c) => { err += c; });
    const timer = setTimeout(() => child.kill(), 40000);
    child.on("close", (code) => { clearTimeout(timer); done({ code, out, err, all: out + err }); });
    child.stdin.end();
  });
  const signIn = () => {
    const store = path.join(state, "caelo", "account");
    fs.mkdirSync(store, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(store, "session.json"), JSON.stringify({ token: TOKEN, username: "alice", expiresAt: Math.floor(Date.now() / 1000) + 86400 }), { mode: 0o600 });
  };
  return { run, signIn, requests, routes, project, kept: path.join(state, "caelo", "pocket-pack") };
}

test("the package has no Pocket tool in it", () => {
  const shipped = fs.readdirSync(path.join(SRC, "lib")).filter((f) => f.startsWith("pocket-")).sort();
  assert.deepEqual(shipped, ["pocket-cli.js", "pocket-pack.js"]);
  assert.deepEqual(fs.readdirSync(path.join(SRC, "docs")).filter((f) => f.startsWith("pocket-")), []);
  for (const f of POCKET_FILES) assert.ok(!fs.existsSync(path.join(SRC, f)), f);
});

test("help explains Pocket for free, without a request", async (t) => {
  const s = await setup(t);
  for (const args of [["pocket"], ["pocket", "--help"]]) {
    const r = await s.run(args);
    assert.equal(r.code, 0, r.all);
    assert.match(r.out, /caelo pocket release/); assert.match(r.out, /US\$999\/month/); assert.match(r.out, /https:\/\/caelo\.sh\/pocket/);
  }
  assert.equal(s.requests.length, 0);
});

test("without a sign-in nothing runs and nothing is requested", async (t) => {
  const s = await setup(t);
  for (const args of [["pocket", "release"], ["pocket", "template", "--revision", "a".repeat(40)], ["pocket", "import", "semgrep"]]) {
    const r = await s.run(args);
    assert.equal(r.code, 2, r.all); assert.equal(r.out, "");
    assert.match(r.err, /caelo login/); assert.match(r.err, /Caelo Pocket/);
  }
  assert.equal(s.requests.length, 0); assert.ok(!fs.existsSync(s.kept));
});

test("an account without Pocket is told what it is and where to read about it, and gets no code", async (t) => {
  const s = await setup(t); s.signIn(); s.routes["cli/pocket-pack"] = () => REFUSED;
  const r = await s.run(["pocket", "release"]);
  assert.equal(r.code, 2); assert.equal(r.out, "");
  assert.match(r.err, /come with Caelo Pocket/); assert.match(r.err, /https:\/\/caelo\.sh\/pocket/);
  assert.match(r.err, /Local scans stay free/);
  assert.ok(!fs.existsSync(s.kept));
});

test("a Pocket account runs the tools, and the plan is asked again on every run", async (t) => {
  const s = await setup(t); s.signIn(); s.routes["cli/pocket-pack"] = () => [200, answer()];
  const r = await s.run(["pocket", "release", "--json"]);
  assert.equal(r.code, 1, r.all); assert.match(r.out, /TOOLS RAN release --json examined=1 attacks=false/);
  assert.equal(s.requests[0].auth, "Bearer " + TOKEN); assert.deepEqual(s.requests[0].body, {});
  s.routes["cli/pocket-pack"] = () => REFUSED;
  const after = await s.run(["pocket", "release"]);
  assert.equal(after.code, 2); assert.doesNotMatch(after.all, /TOOLS RAN/, "a copy from an earlier run is not used once the plan ended");
});

test("an altered, wrongly signed or other pack is never run", async (t) => {
  const s = await setup(t); s.signIn();
  for (const options of [{ change: true }, { key: other.privateKey }, { audience: "caelo-attack-pack" }, { version: "9.9.9" }]) {
    s.routes["cli/pocket-pack"] = () => [200, answer(options)];
    const r = await s.run(["pocket", "release"]);
    assert.equal(r.code, 2, JSON.stringify(options)); assert.doesNotMatch(r.all, /TOOLS RAN/);
    if (options.version) assert.match(r.err, /npx --yes caelo@9\.9\.9/);
  }
  assert.ok(!fs.existsSync(path.join(s.kept, VERSION, "manifest")));
});

test("in CI the Guard token of a Pocket repository is enough, and is never printed", async (t) => {
  const s = await setup(t); s.routes["guard/pocket-pack"] = () => [200, answer()];
  const env = { CAELO_GUARD_TOKEN: CI_TOKEN, GITHUB_REPOSITORY: "acme/app" };
  const r = await s.run(["pocket", "release"], env);
  assert.equal(r.code, 1, r.all); assert.match(r.out, /TOOLS RAN/);
  assert.deepEqual(s.requests[0], { route: "guard/pocket-pack", body: { repository: "acme/app" }, auth: "Bearer " + CI_TOKEN });
  s.routes["guard/pocket-pack"] = () => REFUSED;
  const refused = await s.run(["pocket", "release"], env);
  assert.equal(refused.code, 2); assert.match(refused.err, /come with Caelo Pocket/);
  assert.ok(!(r.all + refused.all).includes(CI_TOKEN));
  const bad = await s.run(["pocket", "release"], { ...env, CAELO_GUARD_TOKEN: "nope" });
  assert.equal(bad.code, 2); assert.match(bad.err, /CAELO_GUARD_TOKEN/);
});

test("a project folder called pocket is still scanned", async (t) => {
  const s = await setup(t);
  fs.mkdirSync(path.join(s.project, "pocket")); fs.writeFileSync(path.join(s.project, "pocket", "example.js"), "const value = 1;\n");
  const r = await s.run(["pocket", "--json"]);
  assert.equal(r.code, 0, r.all); assert.equal(JSON.parse(r.out).examined, 1);
});
