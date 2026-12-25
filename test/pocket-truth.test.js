// A buyer must never read a result as better than the evidence supports.
import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {bundleTemplate, reviewBundle, reviewEvidence} from "../lib/pocket-review.js";
import {summarizeSarif} from "../lib/pocket-sarif.js";
import {convertGithub} from "../lib/pocket-github.js";
import {renderReview} from "../lib/pocket-html.js";

const sha = "a".repeat(40);
const other = "b".repeat(40);
const now = Date.now();
const exe = fileURLToPath(new URL("../bin/caelo.js", import.meta.url));
const cli = (args, input) => spawnSync(process.execPath, [exe, "pocket", ...args], {encoding:"utf8", input, windowsHide:true, timeout:15000});
const sarif = (name, extra = {}) => ({version:"2.1.0", runs:[{tool:{driver:{name}}, invocations:[{executionSuccessful:true}], results:[],
  versionControlProvenance:[{revisionId:sha}], ...extra}]});
function good() {
  const b = bundleTemplate(sha);
  const e = b.evidence;
  e.recordedAt = new Date(now).toISOString();
  for (const group of [e.github, e.governance]) for (const key in group) group[key] = "pass";
  for (const group of [e.application, e.agent]) for (const row of Object.values(group)) row.passed = 1;
  for (const row of Object.values(b.controls.controls)) Object.assign(row, {evidence:true, reviewed:true, outcome:"pass", date:e.recordedAt.slice(0,10)});
  e.reports = ["CodeQL", "Gitleaks", "Trivy"].map(name => sarif(name));
  return b;
}
const review = b => reviewBundle(b, sha, now);
const check = (result, id) => result.checks.find(c => c.id === id);
const page = result => renderReview(result, sha);

test("the unchanged control packet passes, so each case below isolates one change", () => {
  assert.equal(review(good()).status, "pass");
});

// Shape written by gitleaks report/sarif.go: no invocations and no versionControlProvenance.
test("findings in a report that names no commit need review and are never shown as zero", () => {
  const b = good();
  b.evidence.reports[1] = {version:"2.1.0", runs:[{tool:{driver:{name:"gitleaks", rules:[{id:"aws-access-key"}]}}, results:[{ruleId:"aws-access-key"}, {ruleId:"aws-access-key"}]}]};
  const result = review(b);
  assert.equal(result.status, "fail");
  assert.equal(check(result, "unattributedReports").status, "fail");
  assert.equal(result.reports[1].status, "partial", "the report still cannot vouch for this commit");
  assert.equal(result.reports[1].unattributedResults, 2);
  const html = page(result);
  assert.match(html, /2 results in runs that do not name a commit/);
  assert.doesNotMatch(html, /0 reported results\) \| Excluded/);
  const text = cli(["bundle", "--revision", sha], JSON.stringify(b));
  assert.equal(text.status, 1);
  assert.match(text.stdout, /2 results in runs that do not name a commit/);
  // A repository without a commit is not attribution either.
  b.evidence.reports[1].runs[0].versionControlProvenance = [{repositoryUri:"https://example.invalid/r"}];
  assert.equal(review(b).status, "fail");
});

test("an unlabelled clean report and a report for another commit stay incomplete", () => {
  const b = good();
  b.evidence.reports[1] = {version:"2.1.0", runs:[{tool:{driver:{name:"gitleaks"}}, results:[]}]};
  assert.equal(review(b).status, "partial");
  assert.equal(check(review(b), "unattributedReports"), undefined);
  b.evidence.reports[1] = sarif("gitleaks", {results:[{}], versionControlProvenance:[{revisionId:other}]});
  const result = review(b);
  assert.equal(result.status, "partial");
  assert.equal(check(result, "unattributedReports"), undefined);
  // The two clean reports legitimately say zero. The excluded one must not.
  assert.equal(page(result).split("0 reported results").length - 1, 2);
  assert.match(page(result), /no results confirmed\) \| Excluded runs/);
});

// Semgrep names its SARIF driver "Semgrep OSS" or "Semgrep PRO" (Sarif_output.ml, engine_label).
test("reports written by current Semgrep releases are recognized", () => {
  for (const name of ["Semgrep OSS", "Semgrep PRO"]) {
    assert.deepEqual(summarizeSarif(sarif(name)).tools, ["semgrep"]);
    const b = good();
    b.evidence.reports[0] = sarif(name);
    assert.equal(review(b).status, "pass");
  }
  assert.deepEqual(summarizeSarif(sarif("Semgrep imitation")).tools, ["other"]);
});

test("a scan that states an old, future or invalid time cannot pass inside a fresh packet", () => {
  const iso = ms => new Date(ms).toISOString();
  for (const times of [{endTimeUtc:"2023-01-01T00:00:00Z"}, {startTimeUtc:"2023-01-01T00:00:00Z"}, {endTimeUtc:iso(now + 3600000)}, {endTimeUtc:"yesterday"}, {endTimeUtc:7}]) {
    const b = good();
    b.evidence.reports[0] = sarif("CodeQL", {invocations:[{executionSuccessful:true, ...times}]});
    assert.equal(review(b).status, "partial", JSON.stringify(times));
    assert.equal(check(review(b), "sourceReports").status, "partial");
  }
  const b = good();
  b.evidence.reports[0] = sarif("CodeQL", {invocations:[{executionSuccessful:true, startTimeUtc:iso(now - 90000000), endTimeUtc:iso(now - 80000000)}]});
  assert.equal(review(b).status, "pass");
});

test("SARIF that stores results elsewhere cannot pass", () => {
  assert.equal(summarizeSarif({...sarif("CodeQL"), inlineExternalProperties:[{results:[{}]}]}).status, "partial");
  assert.equal(summarizeSarif(sarif("CodeQL", {externalPropertyFileReferences:{results:[{location:{uri:"r.json"}}]}})).status, "partial");
});

test("SARIF that contradicts its own success or disables extension rules cannot pass", () => {
  for (const invocation of [{exitSignalName:"SIGKILL"}, {exitSignalNumber:9}, {processStartFailureMessage:"not found"}]) {
    assert.equal(summarizeSarif(sarif("CodeQL", {invocations:[{executionSuccessful:true, ...invocation}]})).status, "partial");
  }
  const extensions = [{name:"queries", rules:[{id:"r", defaultConfiguration:{enabled:false}}]}];
  assert.equal(summarizeSarif(sarif("CodeQL", {tool:{driver:{name:"CodeQL"}, extensions}})).status, "partial");
  extensions[0].rules[0].defaultConfiguration.enabled = true;
  assert.equal(summarizeSarif(sarif("CodeQL", {tool:{driver:{name:"CodeQL"}, extensions}})).status, "pass");
});

test("GitHub settings from another repository or branch are not credited to this release", () => {
  const api = "https://api.github.com/repos/";
  const settings = repo => ({
    organization:{login:"acme", two_factor_requirement_enabled:true},
    repository:{full_name:repo, security_and_analysis:{secret_scanning:{status:"enabled"}}},
    branch:{name:"main", protected:true, commit:{sha, url:api + repo + "/commits/" + sha}},
    protection:{url:api + repo + "/branches/main/protection", required_pull_request_reviews:{required_approving_review_count:1}},
  });
  const matching = convertGithub(settings("acme/app"));
  for (const key of ["twoFactor", "protectedBranch", "branchReviews", "secretScanning"]) assert.equal(matching[key], "pass", key);
  const mixes = [
    s => { s.repository.full_name = "acme/other"; },
    s => { s.protection.url = api + "acme/other/branches/main/protection"; },
    s => { s.protection.url = api + "acme/app/branches/dev/protection"; },
    s => { s.organization.login = "someone-else"; },
  ];
  for (const mix of mixes) {
    const s = settings("acme/app");
    mix(s);
    assert.ok(Object.values(convertGithub(s)).every(v => v === "unknown"), String(mix));
    const b = good();
    b.githubExports = s;
    assert.equal(check(review(b), "protectedBranch").status, "partial");
  }
});

test("test counts with extra outcomes cannot pass", () => {
  for (const extra of [{errors:3}, {total:10}, {flaky:1}]) {
    const b = good();
    Object.assign(b.evidence.application.tenantIsolation, extra);
    assert.equal(check(review(b), "tenantIsolation").status, "partial", JSON.stringify(extra));
  }
});

test("evidence attached under a name the reviewer does not read is reported, never dropped", () => {
  const failing = [sarif("CodeQL", {results:[{}]})];
  const failed = {passed:0, failed:4, skipped:0};
  for (const place of [b => { b.reports = failing; }, b => { b.nativeReport = []; }, b => { b.evidence.report = failing; },
    b => { b.evidence.application.exportAccess = failed; }, b => { b.evidence.agent.promptInjection = failed; },
    b => { b.evidence.github.environments = "fail"; }, b => { b.evidence.governance.offboarding = "fail"; }]) {
    const b = good();
    place(b);
    const result = review(b);
    assert.equal(result.status, "partial");
    assert.equal(check(result, "unrecognizedEntries").status, "partial");
    assert.match(page(result), /Unrecognized entries/);
  }
  const packet = good().evidence;
  packet.report = failing;
  assert.equal(reviewEvidence(packet, sha, now).status, "partial");
});

test("the printed report claims only supplied evidence and shows its dates", () => {
  const b = good();
  const html = cli(["bundle", "--revision", sha, "--html"], JSON.stringify(b));
  assert.equal(html.status, 0, html.stderr);
  assert.doesNotMatch(html.stdout, /Verified in/i);
  assert.match(html.stdout, /Passed in the supplied evidence \(39\)/);
  assert.ok(html.stdout.includes("Evidence recorded " + b.evidence.recordedAt));
  assert.match(html.stdout, /Report created \d{4}-\d\d-\d\dT[\d:.]+Z/);
  // An unusable time is never printed, whatever text it holds.
  b.evidence.recordedAt = "<b>2099</b>";
  const bad = cli(["bundle", "--revision", sha, "--html"], JSON.stringify(b));
  assert.equal(bad.status, 2);
  assert.doesNotMatch(bad.stdout, /2099|Evidence recorded/);
});

test("an unusable file says why without repeating its contents", () => {
  const args = ["bundle", "--revision", sha, "--json"];
  const cases = [["{\"PRIVATE\":1,}", /not valid JSON/], ["", /no input/i], ["{\"a\":1,\"a\":2}", /same field twice/], [" ".repeat(8 * 1024 * 1024 + 1), /larger than 8 MiB/],
    ["[".repeat(200) + "]".repeat(200), /nested too deeply/], ["{}", /not a Pocket bundle/]];
  for (const [input, reason] of cases) {
    const r = cli(args, input);
    assert.equal(r.status, 2);
    assert.match(JSON.parse(r.stdout).error, reason);
    assert.doesNotMatch(r.stdout, /PRIVATE/);
  }
});

test("hostile text in any field never reaches the printed report", () => {
  const marker = "<img src=x onerror=alert(1)>HOSTILE";
  // Replace each string in turn, then all of them together.
  const paths = [];
  const walk = (value, at) => {
    if (typeof value === "string") paths.push(at);
    else if (value && typeof value === "object") for (const key of Object.keys(value)) walk(value[key], [...at, key]);
  };
  const base = () => {
    const b = good();
    b.nativeReports = [{tool:"semgrep", revision:sha, report:{results:[{check_id:"x", path:"y", extra:{message:"z"}}]}}];
    b.evidence.reports[0].runs[0].results = [{ruleId:"r", message:{text:"m"}, locations:[{physicalLocation:{artifactLocation:{uri:"u"}}}]}];
    b.githubExports = {organization:{login:"o"}, repository:{full_name:"o/r"}, branch:{name:"main", protected:true, commit:{sha}}, protection:{url:"p"}};
    return b;
  };
  walk(base(), []);
  assert.ok(paths.length > 30);
  const set = (b, path) => { path.slice(0, -1).reduce((o, k) => o[k], b)[path.at(-1)] = marker; };
  const all = base();
  for (const path of paths) {
    const b = base();
    set(b, path);
    if (path.join() !== "evidence,revision") set(all, path);
    assert.doesNotMatch(page(review(b)), /HOSTILE|<img|onerror/, path.join("."));
  }
  assert.doesNotMatch(page(review(all)), /HOSTILE|<img|onerror/);
});

test("the manual skill knows every check the reviewer can print", () => {
  const skill = readFileSync(new URL("../plugins/caelo/skills/pocket/SKILL.md", import.meta.url), "utf8");
  const b = good();
  b.extra = true;
  b.nativeReports = [{tool:"gitleaks", revision:sha, report:[]}];
  b.evidence.reports.push({version:"2.1.0", runs:[{tool:{driver:{name:"gitleaks"}}, results:[{}]}]});
  const ids = review(b).checks.map(c => c.id);
  assert.equal(ids.length, 42);
  for (const id of ids) assert.match(skill, new RegExp("\\b" + id + "\\b"), id);
  assert.doesNotMatch(skill, /then verified controls/);
});
