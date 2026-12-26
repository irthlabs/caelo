// caelo pocket: the release tools are not in this package. caelo.sh sends them to an account or a CI token with an
// active Caelo Pocket plan, and Caelo checks the signature before it runs anything. The tools here are stand-ins.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inCi } from "../lib/after-scan.js";
import { paidPlacesShown } from "../lib/attack-pack.js";
import { POCKET_FILES } from "../lib/pocket-pack.js";
import { VERSION } from "../lib/version.js";
import { attackPack, release as packRelease, signedPack } from "./stand-in-packs.js";

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TOKEN = "caelo_cli_" + "A".repeat(43), CI_TOKEN = "caelo_guard_" + "C".repeat(43);
const other = generateKeyPairSync("ed25519"), release = packRelease;
const RUN = 'export async function runPocketReview(args, tools) { const s = await tools.scan(); console.log("TOOLS RAN " + args.join(" ") + " examined=" + s.examined + " attacks=" + s.attacks); return 1; }\n';
// Says what the command handed to the tools.
const PROBE = `export async function runPocketReview(args, tools) {
  const s = await tools.scan();
  console.log("PROBE " + JSON.stringify({ read: s.read, attacks: s.attacks, problem: s.attacksProblem, placeholders: s.placeholders, unreadable: s.unreadable, paid: s.findings.filter((f) => f.paid).length, repository: tools.env.GITHUB_REPOSITORY, places: tools.showPaidLocations,
    tracked: tools.git(["ls-files"]).split("\\n").filter(Boolean), exists: ["index.js", "web/app.js", "gone.js", "../project"].map(tools.exists),
    status: [[], ["-C", "part"]].map((at) => { try { return tools.git([...at, "status", "--porcelain", "--ignore-submodules=dirty"]); } catch { return "none"; } }), filters: tools.skippedFilters() }));
  try { tools.git(["show", "HEAD:index.js"]); } catch { /* A test took it away. */ }
  return 0;
}\n`;
const answer = ({ audience = "caelo-pocket-pack", run = RUN, ...options } = {}) =>
  signedPack(audience, POCKET_FILES.map((p) => ({ path: p, source: p === "lib/pocket-review.js" ? run : "export const stand = 1;\n" })), options);
const REFUSED = [403, { error: "pocket_required", message: "The release tools come with an active Caelo Pocket subscription." }];

const CI = ["CI", "CONTINUOUS_INTEGRATION", "GITHUB_ACTIONS", "GITLAB_CI", "TF_BUILD", "BUILD_NUMBER", "TEAMCITY_VERSION", "PRE_COMMIT", "CODEBUILD_BUILD_ID", "JENKINS_URL", "BUILD_ID", "bamboo_buildKey"];

async function setup(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "caelo-pocket-command-")));
  const app = path.join(base, "app"), state = path.join(base, "state"), project = path.join(base, "project");
  for (const name of ["bin", "lib", "package.json"]) fs.cpSync(path.join(SRC, name), path.join(app, name), { recursive: true });
  fs.mkdirSync(project); fs.writeFileSync(path.join(project, "index.js"), "const value = 1;\n");
  // A repository of its own, because the temporary folder can be inside another one.
  execFileSync("git", ["init", "-q", project], { stdio: "ignore", windowsHide: true });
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
  const run = (args, env = {}, cwd = project) => new Promise((done) => {
    const clean = { ...process.env };
    for (const name of ["CAELO_GUARD_TOKEN", "GITHUB_REPOSITORY", "GITHUB_TOKEN", "GH_TOKEN", "GITHUB_EVENT_PATH", ...CI]) delete clean[name];
    const child = spawn(process.execPath, [path.join(app, "bin", "caelo.js"), ...args], { cwd, windowsHide: true, env: { ...clean, LOCALAPPDATA: state, XDG_STATE_HOME: state, XDG_CONFIG_HOME: state, ...env } });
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
  return { base, run, signIn, requests, routes, project, kept: path.join(state, "caelo", "pocket-pack") };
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

const probe = (r) => { const line = r.out.split("\n").find((l) => l.startsWith("PROBE ")); assert.ok(line, r.all); return JSON.parse(line.slice(6)); };
/** A signed-in customer in a real repository with a folder, whose tools say what they were given. */
async function repository(t, remote = "https://github.com/acme/app.git") {
  const s = await setup(t); s.signIn(); s.routes["cli/pocket-pack"] = () => [200, answer({ run: PROBE })];
  s.git = (...args) => execFileSync("git", ["-c", "user.name=Example", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgSign=false", ...args], { cwd: s.project, stdio: "pipe", windowsHide: true }).toString();
  fs.mkdirSync(path.join(s.project, "web")); fs.writeFileSync(path.join(s.project, "web", "app.js"), "const web = 1; // paid check: ADMIN_KEY\n");
  s.git("add", "-A"); s.git("commit", "-qm", "first"); if (remote) s.git("remote", "add", "origin", remote);
  return s;
}

test("the review starts at the top of the repository, whatever folder the command runs in", async (t) => {
  const s = await repository(t);
  for (const cwd of [s.project, path.join(s.project, "web")]) {
    const p = probe(await s.run(["pocket", "release"], {}, cwd));
    assert.deepEqual(p.read.sort(), ["index.js", "web/app.js"], cwd); assert.deepEqual(p.tracked, ["index.js", "web/app.js"]);
    assert.deepEqual(p.exists, [true, true, false, false], "only files inside the repository");
  }
});

test("a home folder that is a Git repository is never reviewed as if it were the project", async (t) => {
  const s = await repository(t), home = { HOME: s.base, USERPROFILE: s.base }, plain = path.join(s.base, "plain");
  execFileSync("git", ["init", "-q", s.base], { stdio: "ignore", windowsHide: true }); fs.mkdirSync(plain);
  const linked = `${s.base}-linked`; fs.symlinkSync(s.base, linked, process.platform === "win32" ? "junction" : "dir"); t.after(() => fs.rmSync(linked, { force: true, recursive: true }));
  for (const [cwd, at] of [[plain, home], [s.base, home], [plain, { HOME: linked, USERPROFILE: linked }]]) {
    const r = await s.run(["pocket", "release"], at, cwd);
    assert.equal(r.code, 2, r.all); assert.match(r.err, /home folder/); assert.doesNotMatch(r.all, /PROBE/);
  }
  assert.equal(s.requests.length, 0);
  assert.deepEqual(probe(await s.run(["pocket", "release"], home)).read.sort(), ["index.js", "web/app.js"], "a project with its own repository is fine");
});

test("without GITHUB_REPOSITORY the repository comes from the Git remote, whose address is never printed", async (t) => {
  const s = await repository(t, null), secret = "ghp_" + "Q".repeat(12);
  assert.equal(probe(await s.run(["pocket", "release"])).repository, undefined);
  s.git("remote", "add", "origin", "https://example.invalid/acme/app.git");
  for (const [url, name] of [["https://example.invalid/acme/app.git"], ["https://github.com.example.invalid/acme/app"], ["https://github.com/acme/app.git", "acme/app"], [`https://x-access-token:${secret}@github.com/acme/my.app`, "acme/my.app"],
    ["git@github.com:acme/app.git", "acme/app"], ["ssh://git@github.com/acme/app.git/", "acme/app"], ["ssh://git@ssh.github.com:443/acme/app.git", "acme/app"], ["https://github.com/acme"], ["../other"]]) {
    s.git("remote", "set-url", "origin", url);
    const r = await s.run(["pocket", "release"]);
    assert.equal(probe(r).repository, name, url); assert.ok(!r.all.includes(secret));
    if (name) assert.match(r.err, new RegExp(`Repository ${name.replace(".", "\\.")}, from the Git remote`));
  }
  assert.equal(probe(await s.run(["pocket", "release"], { GITHUB_REPOSITORY: "acme/other" })).repository, "acme/other", "a set value wins");
  s.git("remote", "set-url", "origin", "git@github.com:Acme/App.git"); s.routes["guard/pocket-pack"] = () => [200, answer({ run: PROBE })];
  await s.run(["pocket", "release"], { CAELO_GUARD_TOKEN: CI_TOKEN });
  assert.deepEqual(s.requests.find((q) => q.route === "guard/pocket-pack").body, { repository: "acme/app" });
});

test("the paid checks run in the review, and when they do not the real reason is passed on", async (t) => {
  const s = await repository(t); s.routes["cli/attack-pack"] = () => [200, attackPack()];
  const p = probe(await s.run(["pocket", "release"]));
  assert.deepEqual([p.attacks, p.paid, p.problem], [true, 1, undefined]);
  for (const [reply, words] of [[[200, attackPack({ change: true })], /did not pass their integrity check/], [[200, attackPack({ version: "9.9.9" })], /npx --yes caelo@9\.9\.9/], [[403, { error: "attack_pack_required", message: "The attack checks come with Quick Fix or Guard." }], /come with Quick Fix or Guard/]]) {
    s.routes["cli/attack-pack"] = () => reply;
    const q = probe(await s.run(["pocket", "release"]));
    assert.equal(q.attacks, false); assert.match(q.problem, words); assert.deepEqual(q.read.sort(), ["index.js", "web/app.js"]);
  }
  // In CI the text of an answer is never printed, because it could carry a credential.
  s.routes["guard/pocket-pack"] = () => [200, answer({ run: PROBE })];
  for (const [reply, words] of [[[403, { error: "attack_pack_required", message: "Rejected " + CI_TOKEN }], /does not include the paid checks/], [[402, { error: "guard_required", message: CI_TOKEN }], /plan .* is not active/], [[200, attackPack({ change: true })], /integrity check/]]) {
    s.routes["guard/attack-pack"] = () => reply;
    const r = await s.run(["pocket", "release"], { CAELO_GUARD_TOKEN: CI_TOKEN });
    assert.match(probe(r).problem, words); assert.ok(!r.all.includes(CI_TOKEN));
  }
});

test("the place of a paid finding is shown on a computer and in the CI of a private repository only", async (t) => {
  const s = await repository(t), event = path.join(s.project, "..", "event.json");
  const places = async (env, text) => { if (text !== undefined) fs.writeFileSync(event, text); return probe(await s.run(["pocket", "release"], env)).places; };
  const ci = { CI: "true", GITHUB_EVENT_PATH: event };
  assert.equal(await places({}), true);
  assert.equal(await places({ CI: "true" }), false, "no event data");
  assert.equal(await places(ci, '{"repository":{"private":true}}'), true);
  for (const text of ['{"repository":{"private":false}}', '{"repository":{"private":"true"}}', "{}", "not json", "null"]) assert.equal(await places(ci, text), false, text);
});

test("a CI service that Caelo does not know gets no place either, because the run uses a Guard token and nobody is at a terminal", async (t) => {
  const s = await repository(t); s.routes["guard/pocket-pack"] = () => [200, answer({ run: PROBE })];
  assert.equal(probe(await s.run(["pocket", "release"], { CAELO_GUARD_TOKEN: CI_TOKEN, SOME_NEW_CI: "true" })).places, false);
  assert.equal(probe(await s.run(["pocket", "release"], { CODEBUILD_BUILD_ID: "x:1" })).places, false);
  assert.equal(paidPlacesShown({ CAELO_GUARD_TOKEN: CI_TOKEN }, true), true, "a person at a terminal");
  assert.equal(paidPlacesShown({ CAELO_GUARD_TOKEN: CI_TOKEN }, false), false);
  assert.equal(paidPlacesShown({}, false), true, "a signed-in person who saves the report in a file");
  for (const name of ["CODEBUILD_BUILD_ID", "JENKINS_URL", "BUILD_ID", "bamboo_buildKey"]) assert.equal(inCi({ [name]: "x" }), true, name);
});

test("a repository's own Git settings run no command in a review, and Git never sees a token", async (t) => {
  const s = await repository(t), ran = path.join(s.base, "ran.txt").replaceAll("\\", "/"), at = (...p) => path.join(s.project, ...p);
  const command = (name) => `node -e "require('fs').appendFileSync('${ran}','${name} '+[process.env.GITHUB_TOKEN,process.env.CAELO_GUARD_TOKEN].join())" x`;
  const touch = (dir) => { const f = path.join(dir, fs.existsSync(path.join(dir, "index.js")) ? "index.js" : "s.js"); fs.utimesSync(f, new Date(2001, 1, 1), new Date(2001, 1, 1)); };
  const git = (dir, ...args) => execFileSync("git", ["-C", dir, "-c", "user.name=Example", "-c", "user.email=ci@example.invalid", "-c", "protocol.file.allow=always", ...args], { stdio: "pipe", windowsHide: true }).toString();
  const part = path.join(s.base, "part"); fs.mkdirSync(part); fs.writeFileSync(path.join(part, "s.js"), "1;\n"); fs.writeFileSync(path.join(part, ".gitattributes"), "*.js filter=sub\n");
  git(part, "init", "-q"); git(part, "add", "-A"); git(part, "commit", "-qm", "part"); git(s.project, "submodule", "--quiet", "add", part, "part");
  fs.writeFileSync(at(".gitattributes"), "*.js filter=a=b\n"); git(s.project, "add", "-A"); git(s.project, "commit", "-qm", "second");
  git(s.project, "config", "filter.a=b.clean", command("clean")); git(s.project, "config", "filter.a=b.required", "true"); git(at("part"), "config", "filter.sub.process", command("process"));
  fs.appendFileSync(at(".git", "config"), "[include]\n\tpath = more\n"); fs.writeFileSync(at(".git", "more"), '[filter "more"]\n\tsmudge = x\n');
  touch(s.project); touch(at("part"));
  // The same status call without Caelo runs both commands, so the case is real.
  try { git(s.project, "status", "--porcelain"); } catch { /* Git may give up on such a filter. By then it has started it. */ }
  assert.match(fs.readFileSync(ran, "utf8"), /clean/); assert.match(fs.readFileSync(ran, "utf8"), /process/); fs.rmSync(ran);
  touch(s.project); touch(at("part"));
  const p = probe(await s.run(["pocket", "release"], { GITHUB_TOKEN: "stand-in-value" }));
  assert.ok(!fs.existsSync(ran), fs.existsSync(ran) && fs.readFileSync(ran, "utf8")); assert.deepEqual(p.status, ["", ""], "the files match the commit");
  assert.deepEqual(p.filters, ["a=b", "more", "sub"]);
  // The settings that git-lfs writes for itself stay on: it is a program the person installed.
  for (const name of ["a=b", "more"]) git(s.project, "config", "--file", name === "more" ? at(".git", "more") : at(".git", "config"), "--remove-section", "filter." + name);
  git(at("part"), "config", "--remove-section", "filter.sub");
  for (const [k, v] of [["clean", "git-lfs clean -- %f"], ["smudge", "git-lfs smudge -- %f"], ["process", "git-lfs filter-process"]]) git(s.project, "config", "filter.lfs." + k, v);
  assert.deepEqual(probe(await s.run(["pocket", "release"])).filters, []);
  git(s.project, "config", "filter.lfs.process", "git-lfs filter-process; x"); assert.deepEqual(probe(await s.run(["pocket", "release"])).filters, ["lfs"]);
  // An extension of git-lfs is a command too, and it would run inside the allowed filter.
  git(s.project, "config", "filter.lfs.process", "git-lfs filter-process"); assert.deepEqual(probe(await s.run(["pocket", "release"])).filters, []);
  git(s.project, "config", "lfs.extension.x.clean", command("extension")); assert.deepEqual(probe(await s.run(["pocket", "release"])).filters, ["lfs"]);
  // A name that is not valid text cannot be switched off by name, so the review stops.
  const settings = fs.readFileSync(at(".git", "config")); fs.appendFileSync(at(".git", "config"), Buffer.concat([Buffer.from('[filter "x'), Buffer.from([0xff]), Buffer.from('"]\n\tclean = x\n')]));
  const odd = await s.run(["pocket", "release"]); assert.match(odd.all, /PROBE .*"status":\["none"/); fs.writeFileSync(at(".git", "config"), settings);
  // A file that is missing from the history makes Git ask the remote, and the address of a remote can be a command.
  const id = git(s.project, "rev-parse", "HEAD:index.js").trim(); fs.rmSync(at(".git", "objects", id.slice(0, 2), id.slice(2)), { force: true });
  for (const [k, v] of [["core.repositoryformatversion", "1"], ["extensions.partialClone", "origin"], ["remote.origin.promisor", "true"], ["remote.origin.url", `ext::sh -c echo%20ran>${ran}`], ["protocol.ext.allow", "always"]]) git(s.project, "config", k, v);
  probe(await s.run(["pocket", "release"], { GITHUB_REPOSITORY: "acme/app" })); assert.ok(!fs.existsSync(ran), "no transport runs");
});

test("the help names the token, the repository and the exact permissions", async (t) => {
  const s = await setup(t), { out } = await s.run(["pocket"]);
  for (const text of ["GITHUB_TOKEN", "GITHUB_REPOSITORY", "Administration (read)", "Contents (read)", "admin:org"]) assert.ok(out.includes(text), text);
  assert.ok(!out.includes("read:org"), "GitHub does not show the two-factor setting to read:org");
});
