// File walker + scan orchestration. Reads files as data only; never executes anything.
import { closeSync, existsSync, openSync, opendirSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";
import { scanContent, scanProject, plainBreaks, isEnvFile, envStatus, clean, redactSecretsInText, SECRET_FP, aiSpendFacts, addPromptCacheFacts, supabaseFacts, supabaseReach, fileImports, importerIndex, collectImports, workspaceGlobs, clientImporter, browserModuleUnreached, packageNames, settleExternals, firebaseService, firebaseDeploys, firebaseStrayCopy, unclosed } from "./rules.js";
import { createGitLookup } from "./git.js";
import { candidateSelection, candidateFile, candidateProject, activeRules, DEFAULT_RULES, NOTE_RULES, isDowngraded, HELD_CANDIDATE_RULES, centralToolApproval, confirmedToolNames } from "./candidate-rules.js";
import { scanAccountingFile, finishAccounting, keepAccounting, accountingSelection, ACCOUNTING_DEFAULT } from "./accounting.js";
import { accessFile, accessProject } from "./access-rules.js";
import { recallSelection, recallFile, projectHasUsers, HELD_RECALL_RULES } from "./recall-rules.js";
import { createProjectKind, notAProduct } from "./project-kind.js";

// The paid attack checks are not part of the public npm package. When their files are absent the scan runs
// without them, exactly as before, until loadAttackRules() loads a verified pack (lib/attack-pack.js).
async function attackRules(a, b) {
  try {
    if (!existsSync(a) || !existsSync(b)) return null;
    const [ma, mb] = await Promise.all([import(a.href), import(b.href)]);
    if (typeof ma.attackAFindings !== "function" || typeof mb.attackHitsB !== "function" || typeof mb.rlsProjectHits !== "function") return null;
    const ids = new Set([...(ma.ATTACK_RULES_A ?? []), ...(mb.ATTACK_RULES_B ?? []), ...(mb.ATTACK_HELD_B ?? [])]);
    const proven = new Set(mb.ATTACK_PROVEN ?? []);
    return { findA: ma.attackAFindings, findB: mb.attackHitsB, projectHits: mb.rlsProjectHits, held: [...ids].filter((id) => !proven.has(id)), host: mb.ATTACK_HOST_B ?? [], ids };
  } catch { return null; }
}
let ATTACK = await attackRules(new URL("./attack-rules-a.js", import.meta.url), new URL("./attack-rules-b.js", import.meta.url));

/** True for a rule of the attack checks that this process has loaded. */
export const isAttackRule = (id) => ATTACK !== null && ATTACK.ids.has(id);

/**
 * Loads the attack checks from a pack in Caelo's private folder that lib/attack-pack.js has verified
 * ({ rulesA, rulesB } file URLs). Returns true when scanDir(root, { attacks: true }) can run them.
 */
export async function loadAttackRules(pack) {
  const found = pack && await attackRules(pack.rulesA, pack.rulesB);
  if (found) ATTACK = found;
  return ATTACK !== null;
}

const attackFinding = (file, text, h) => ({ file, ruleId: h.ruleId, line: text.slice(0, h.index).split("\n").length, severity: h.severity, title: h.title, why: h.why, fix: h.fix, confidence: "needs_review", paid: true });

const EXCLUDE_DIRS = new Set([
  "node_modules", ".git", ".next", "dist", "build", "out", "coverage", ".cache",
  ".turbo", ".vercel", ".netlify", "vendor", "__pycache__", ".venv", "venv", ".idea", ".svelte-kit",
  ".nuxt", ".output", ".expo", ".angular", ".parcel-cache", ".wrangler", ".terraform", ".gradle",
  ".dart_tool", ".yarn", ".pnpm-store", ".tox", ".pytest_cache", ".mypy_cache", "bower_components", "Pods",
]);
const BINARY_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svg", ".pdf", ".zip", ".gz", ".tar", ".mp4",
  ".mov", ".mp3", ".wav", ".woff", ".woff2", ".ttf", ".eot", ".otf", ".wasm", ".exe", ".dll", ".so",
  ".dylib", ".bin", ".node", ".lock", ".map", ".mcpb", ".vsix", ".tgz",
]);
// Lockfiles are machine-written hashes; scanning them only produces chance matches.
const SKIP_NAMES = new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "bun.lockb", "bun.lock"]);
const MAX_FILE_BYTES = 1_500_000;
// Lockfiles are read only by the attack checks. A large app has a large lockfile, which must not make a paid scan partial.
const MAX_LOCK_BYTES = 20_000_000;
const MAX_FILES = 20_000;
const MAX_LARGE_NAMED = 50;
// Logs, exports and stored data. A large file of any other kind could be code, so leaving it unread is a gap.
const DATA_FILE_RE = /\.(?:csv|tsv|jsonl?|ndjson|geojson|xml|txt|log(?:\.\d+)?|dump|parquet|avro|arrow|npy|npz|pkl|pt|onnx|safetensors|gguf|db|sqlite3?|rdb|har|trace|heapsnapshot|cpuprofile)$/i;

// Programs read these as text, so a NUL byte inside does not hide what the file does.
const CODE = /(?:\.(?:[cm]?[jt]sx?|py|vue|svelte|astro|dart|go|rb|php|java|kts?|scala|groovy|gradle|swift|cs|rs|lua|pl|exs?|sql|prisma|sh|bash|zsh|bat|cmd|ps1|ya?ml|json|toml|xml|ini|properties|conf|html?|rules|tf|graphql|dockerfile)|^(?:Dockerfile|Containerfile|Makefile|Jenkinsfile)(?:\.[^.]*)?)$/i;
const PLACEHOLDER = "version https://git-lfs.github.com/spec/";

/**
 * A video in MPEG transport packets has the same extension as TypeScript. Each packet starts with 0x47, in a camera's file
 * after 4 more bytes. A part of an encrypted stream is noise. Source code is neither, whatever its first bytes say.
 */
function isVideo(name, buf) {
  const head = buf.subarray(0, 4096);
  if (!/\.m?ts$/i.test(name) || !head.includes(0xff)) return false;
  const packets = (size, first) => {
    let n = 0;
    for (let at = first; at < head.length; at += size, n++) if (head[at] !== 0x47) return false;
    return n >= 5;
  };
  return packets(188, 0) || packets(192, 4) || head.filter((byte) => byte < 9 || (byte > 13 && byte < 32)).length > head.length / 20;
}

/** Decode a file to text, or return null when it is binary. Handles UTF-8, UTF-16 with a BOM and NUL bytes in code. */
function decode(buf, code, name) {
  // Windows PowerShell's `>` writes UTF-16, so a .env made with `echo KEY=... > .env` lands here.
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.toString("utf16le", 2);
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const body = Buffer.from(buf.subarray(2, 2 + ((buf.length - 2) & ~1)));
    return body.swap16().toString("utf16le");
  }
  code ||= buf[0] === 0x23 && buf[1] === 0x21; // #! starts a script of any name
  if (buf.subarray(0, 4096).includes(0) && (!code || isVideo(name, buf))) return null;
  const text = code ? buf.toString("utf8").replaceAll("\0", "") : buf.toString("utf8");
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function firstBytes(file) {
  const fd = openSync(file, "r"), head = Buffer.alloc(4096);
  try { return head.subarray(0, readSync(fd, head, 0, head.length, 0)); } finally { closeSync(fd); }
}

export const SCAN_LIMITS = { files: 20_000, entries: 100_000, directories: 10_000, milliseconds: 30_000, projectBytes: 16_000_000 };

function walk(root, limits, started) {
  const files = [];
  const gaps = {};
  const stack = [root];
  let entries = 0;
  let directories = 0;
  const gap = (reason) => { gaps[reason] = (gaps[reason] || 0) + 1; };
  outer: while (stack.length) {
    if (++directories > limits.directories) { gap("directory_limit"); break; }
    let dir;
    try { dir = opendirSync(stack.pop()); } catch { gap("directory_read"); continue; }
    try {
      for (;;) {
        if (performance.now() - started > limits.milliseconds) { gap("time_limit"); break outer; }
        const e = dir.readSync();
        if (!e) break;
        if (entries >= limits.entries) { gap("entry_limit"); break outer; }
        entries++;
        const full = path.join(dir.path, e.name);
        if (e.isSymbolicLink()) continue;
        if (e.isDirectory()) {
          if (!EXCLUDE_DIRS.has(e.name)) stack.push(full);
        } else if (e.isFile()) {
          if (files.length >= limits.files) { gap("file_limit"); break outer; }
          files.push(full);
        }
      }
    } catch { gap("directory_read"); }
    finally { dir.closeSync(); }
  }
  return { files, gaps };
}

const SEV_ORDER = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

/**
 * Scan a folder. options.candidates turns on candidate rules (lib/candidate-rules.js): true for all,
 * or a list of rule ids. Without it, CAELO_CANDIDATE_RULES decides; unset means no candidate runs. Rules that
 * passed the precision gate (DEFAULT_RULES) always run; shipped rules that failed it (DOWNGRADED_RULES)
 * run only when selected, and their findings are then marked candidate.
 * options.maxFileBytes lowers the per-file size cap (the precision runner uses 1 MB).
 * options.onRead(file) is called for each file that was read, options.onLargeFile(file) for each one that was too large,
 * options.onPlaceholder(file) for code whose text Git LFS has not downloaded and options.onUnreadable(file) for a file with
 * the name of code that holds no text.
 */
export function scanDir(root, options = {}) {
  const limits = { ...SCAN_LIMITS, ...options.limits };
  const maxFileBytes = Math.min(options.maxFileBytes || MAX_FILE_BYTES, MAX_FILE_BYTES);
  const selected = candidateSelection(options.candidates);
  const candidates = activeRules(selected);
  const recall = recallSelection(options.candidates);
  // Paid attack checks (lib/attack-rules-a.js, lib/attack-rules-b.js). Off in the free scan; only the paid
  // Quick Fix and Guard paths pass options.attacks, and the rule files are not in the public npm package.
  const attacks = options.attacks === true && ATTACK !== null;
  // A paid check that has not passed the precision gate runs only when options.candidates lists it by name.
  const heldAttacks = new Set(attacks && Array.isArray(options.candidates) ? ATTACK.held.filter((id) => options.candidates.includes(id)) : []);
  const attackFindings = [];
  const addAttack = (file, text, h) => {
    if (!ATTACK.held.includes(h.ruleId)) attackFindings.push(attackFinding(file, text, h));
    else if (heldAttacks.has(h.ruleId)) attackFindings.push({ ...attackFinding(file, text, h), candidate: true });
  };
  const attackSql = [];
  // Owner-check findings wait until we know the project has users at all (a sign-in, a user id).
  const recallHeld = [];
  let recallUsers = false;
  // Unconfirmed-action findings wait until we know no run-level approval hook covers every tool call.
  const actionHeld = [];
  let centralApproval = false;
  const confirmedTools = new Set();
  const candidateFacts = [];
  const accessFacts = [];
  // Token accounting and eval scoring (lib/accounting.js): kept-on rules always, candidates when selected.
  const accountingSelected = accountingSelection(options.candidates);
  const accountingFiles = [];
  const started = performance.now();
  const resolved = path.resolve(root);
  const { files: paths, gaps } = walk(resolved, limits, started);
  const gap = (reason) => { gaps[reason] = (gaps[reason] || 0) + 1; };
  let projectBytes = 0;
  const largeFiles = [], ignoredLargeFiles = [];
  let ignoredLargeCount = 0;
  const gitLookup = createGitLookup(resolved);
  const findings = [];
  // Text kept for the project-level checks: env files and SQL files only. Every other file is dropped
  // as soon as its own scan is done, so memory follows the largest file, not the size of the folder.
  const records = [];
  const env = new Map();
  let supabase = false;
  let supabaseUses = false; // a Supabase client library is used somewhere
  let supabaseBrowser = false; // the anon or publishable key reaches a browser or app
  let supabaseEnvBrowser = false; // an env file declares the anon key under a browser-public prefix
  const supabaseModules = []; // per-file Supabase facts, judged against the import graph at the end
  const imports = { resolved: new Set(), tails: new Set() };
  const clientImports = { resolved: new Set(), tails: new Set(), bases: new Set(), external: new Set() }; // imports made by files that can run in a browser
  const packages = { installed: new Set(), own: new Set() }; // packages the project installs, and its own
  const firebase = { configs: [], services: new Map() }; // each firebase.json, and each rules file's product
  const importEdges = []; // per importing file: what it imports and whether it is server code, for Supabase reach
  const workspace = { globs: null, packageDirs: [], supabaseDirs: [] }; // root workspaces, folders with a package.json, supabase/ folders with a config.toml
  const ai = { entries: [], rateLimit: false, cap: false, cacheCalls: [], importKeys: new Set(), authedMounts: [], middlewares: [], cacheConsts: [], cachePrefixes: [], promptFiles: [], cached: false, agentSdk: false, history: false, gateway: false, gates: new Set(), importers: null }; // AI spend facts gathered per file
  const kindFacts = createProjectKind(); // is this a deployed product, a lesson, an archive or a local tool?
  let examined = 0;
  let skipped = 0;

  for (const full of paths) {
    unclosed.read = 0;
    if (performance.now() - started > limits.milliseconds) { gap("time_limit"); break; }
    // Forward slashes on every platform, so reports and JSON read the same everywhere.
    const rel = (path.relative(resolved, full) || path.basename(full)).split(path.sep).join("/");
    const ext = path.extname(full).toLowerCase();
    const base = path.basename(full);
    if (BINARY_EXT.has(ext) || (SKIP_NAMES.has(base) && !(attacks && (base === "package-lock.json" || base === "npm-shrinkwrap.json")))) { skipped++; continue; }
    const code = CODE.test(base) || isEnvFile(rel);
    let text;
    try {
      const st = statSync(full);
      if (st.size > (SKIP_NAMES.has(base) ? MAX_LOCK_BYTES : maxFileBytes)) {
        skipped++;
        // A 3D model or a database file is not source, like a small binary file, which decode() also passes over.
        const head = firstBytes(full);
        if (decode(head, code, base) !== null) {
          // A log or an export that Git ignores is not part of the project. It is named in the report, and it is not a gap.
          // Without a repository an ignore file is only a list of names, so nothing is known about what gets shipped.
          const git = options.ignoredLargeFiles !== false && DATA_FILE_RE.test(base) && !isEnvFile(rel) && head.toString("latin1", 0, 2) !== "#!" ? gitLookup(full) : null;
          if (git?.tracked === false && git.ignored) { if (ignoredLargeCount++ < MAX_LARGE_NAMED) ignoredLargeFiles.push(clean(rel, 300)); }
          else { gap("file_size"); if (largeFiles.length < MAX_LARGE_NAMED) largeFiles.push(clean(rel, 300)); options.onLargeFile?.(path.relative(resolved, full)); }
        }
        else if (code) options.onUnreadable?.(rel);
        continue;
      }
      text = decode(readFileSync(full), code, base);
    } catch {
      skipped++; gap("file_read"); continue;
    }
    if (text === null) { skipped++; if (code) options.onUnreadable?.(rel); continue; }
    text = plainBreaks(text);
    examined++;
    if (!text.startsWith(PLACEHOLDER)) options.onRead?.(rel);
    else if (code) options.onPlaceholder?.(rel);
    kindFacts.add(rel, text);

    // Env files: work out whether git tracks this one before deciding what to say about it.
    const isEnv = isEnvFile(rel);
    if (isEnv) env.set(rel, envStatus(gitLookup(full)));
    if (/(^|\/)supabase\//.test(rel) || (base === "package.json" && text.includes('"@supabase/'))) supabase = true;
    const sb = supabaseFacts(rel, text);
    supabaseUses ||= sb.uses;
    if (sb.uses) supabaseModules.push({ key: sb.key, code: sb.code, client: !!sb.client, browser: sb.browser, admin: !!sb.admin });
    supabaseEnvBrowser ||= sb.envBrowser;
    collectImports(rel, text, imports);
    const runsInBrowser = clientImporter(rel, text);
    if (runsInBrowser) collectImports(rel, text, clientImports);
    {
      const fi = fileImports(rel, text);
      if (fi.resolved.length || fi.tails.length) importEdges.push({ rel, server: !runsInBrowser, ...fi });
    }
    if (base === "package.json") workspace.packageDirs.push(path.posix.dirname(rel) === "." ? "" : path.posix.dirname(rel));
    if (base === "package.json") {
      const names = packageNames(text);
      if (names.own) packages.own.add(names.own);
      for (const n of names.installed) packages.installed.add(n);
    }
    if (base === "firebase.json") firebase.configs.push(firebaseDeploys(rel, text));
    if (ext === ".rules") firebase.services.set(rel, firebaseService(text));
    workspace.globs ||= workspaceGlobs(rel, text);
    if (/(^|\/)supabase\/config\.toml$/.test(rel)) workspace.supabaseDirs.push(path.posix.dirname(rel));

    // A git-ignored local env file is where secrets are supposed to live; do not flag its values.
    // One file can return more findings than a call can take arguments, so no push(...spread) here.
    const aiFacts = aiSpendFacts(rel, text);
    if (aiFacts.entry) ai.entries.push({ file: rel, ...aiFacts.entry });
    ai.rateLimit ||= aiFacts.rateLimit;
    ai.cap ||= aiFacts.cap;
    for (const k of aiFacts.importKeys || []) if (ai.importKeys.size < 20000) ai.importKeys.add(k);
    for (const k of aiFacts.authedMounts || []) if (ai.authedMounts.length < 2000) ai.authedMounts.push(k);
    if (aiFacts.gate) ai.gates.add(aiFacts.gate);
    if (aiFacts.middleware && ai.middlewares.length < 50) ai.middlewares.push(aiFacts.middleware);
    addPromptCacheFacts(ai, rel, aiFacts.cache);
    if (attacks) {
      // An attack rule must never break a scan: a failure is a coverage gap.
      try {
        // SQL is judged once the whole project is read: a later migration can fix what an earlier one opened.
        if (/\.sql$/i.test(rel)) attackSql.push({ rel, text });
        else for (const h of [...ATTACK.findA(rel, text), ...ATTACK.findB(rel, text, { held: heldAttacks.size > 0 })]) {
          addAttack(rel, text, h);
        }
      } catch { gap("candidate_rule_error"); }
      if (SKIP_NAMES.has(base)) continue;
    }
    for (const f of scanContent(rel, text, { skipSecrets: env.get(rel) === "local", aiFacts })) findings.push(f);
    {
      // A candidate rule must never break a scan: a failure is recorded as a coverage gap.
      try {
        const c = candidateFile(rel, text, candidates);
        if (candidates && !centralApproval && centralToolApproval(text)) centralApproval = true;
        if (candidates) for (const n of confirmedToolNames(rel, text)) confirmedTools.add(n);
        for (const f of c.findings) (HELD_CANDIDATE_RULES.has(f.ruleId) ? actionHeld : findings).push(f);
        const v = c.facts.vector && (c.facts.vector.perUser || c.facts.vector.unfiltered.length || c.facts.vector.rpcs.length) ? c.facts.vector : null;
        const r = c.facts.retention && (c.facts.retention.stores.length || c.facts.retention.deletes.length || c.facts.retention.marker) ? c.facts.retention : null;
        if (v || r || c.facts.reach) candidateFacts.push({ file: rel, vector: v, retention: r, reach: c.facts.reach });
      } catch { gap("candidate_rule_error"); }
      if (selected) {
        try { const a = accessFile(rel, text, selected); if (a) accessFacts.push(a); } catch { gap("candidate_rule_error"); }
      }
      // Each accounting rule runs in its own try/catch; a failure is a coverage gap, never a broken scan.
      try {
        const a = scanAccountingFile(rel, text, () => gap("accounting_rule_error"));
        if (keepAccounting(a)) accountingFiles.push(a);
      } catch { gap("accounting_rule_error"); }
      // Recall rules (lib/recall-rules.js) isolate each rule; a failure is a coverage gap, never a stop.
      if (recall) {
        try {
          const r = recallFile(rel, text, recall);
          if (!recallUsers && projectHasUsers(rel, text)) recallUsers = true;
          for (const f of r.findings) (HELD_RECALL_RULES.has(f.ruleId) ? recallHeld : findings).push(f);
          for (const _ of r.errors) gap("candidate_rule_error");
        } catch { gap("candidate_rule_error"); }
      }
    }
    if (isEnv || /\.sql$/i.test(rel)) {
      const bytes = Buffer.byteLength(text, "utf8");
      if (bytes > limits.projectBytes - projectBytes) gap("project_bytes_limit");
      else { records.push({ relPath: rel, text }); projectBytes += bytes; }
    }
  }
  records.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));

  const byFile = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line);
  ai.entries.sort(byFile);
  ai.cacheCalls.sort(byFile);
  ai.importers = importerIndex(importEdges);
  supabaseBrowser = supabaseReach(supabaseModules, imports, supabaseEnvBrowser, ai.importers);
  const project = scanProject(records, { env, supabase, supabaseUses, supabaseBrowser, ai, workspace });
  for (const f of project.findings) findings.push(f);
  try { for (const f of candidateProject(candidateFacts, records, candidates)) findings.push(f); } catch { gap("candidate_rule_error"); }
  if (attacks) {
    try {
      const sql = new Map(attackSql.map((f) => [f.rel, f.text]));
      for (const h of ATTACK.projectHits(attackSql)) addAttack(h.file, sql.get(h.file), h);
    } catch { gap("candidate_rule_error"); }
    for (const f of attackFindings) findings.push(f);
  }
  try { for (const f of accessProject(accessFacts, selected)) findings.push(f); } catch { gap("candidate_rule_error"); }
  if (recallUsers) for (const f of recallHeld) findings.push(f);
  // A tool another file confirms by name before running it is not unconfirmed.
  for (const f of actionHeld) {
    const tool = f.tool;
    delete f.tool;
    if (!centralApproval && !confirmedTools.has(tool)) findings.push(f);
  }
  try {
    for (const f of finishAccounting(accountingFiles)) {
      if (ACCOUNTING_DEFAULT.includes(f.ruleId)) findings.push(f);
      else if (accountingSelected?.has(f.ruleId)) findings.push({ ...f, candidate: true });
    }
  } catch { gap("accounting_rule_error"); }

  // Code that is not a deployed product (lib/project-kind.js): archived or backup copies lose every
  // finding but secrets; teaching material and local-only tools lose the server-risk findings.
  {
    const kind = kindFacts.finish();
    let k = 0;
    for (const f of findings) if (!notAProduct(f, kind) && !(ATTACK?.host.includes(f.ruleId) && kind.hostWritesIp(f.file))) findings[k++] = f;
    findings.length = k;
  }

  // Gate decisions (ops/reports/caelo-precision-gate-2026-12-08.md): a passed rule reports as an ordinary
  // finding; a downgraded one reports only when selected, and then as a candidate.
  // Compacted in place: linear even when a hostile repository yields many downgraded hits.
  // A secret-named browser read in a module no client file imports never reaches a bundle (dead code,
  // or a helper only server routes import).
  settleExternals(clientImports, packages.installed, packages.own);
  let kept = 0;
  for (const f of findings) {
    if (f.ruleId === "firebase.open-rule" && firebaseStrayCopy(f.file, firebase.configs, firebase.services)) continue;
    if (f.ruleId === "browser.public-secret-name" && browserModuleUnreached(f.file, clientImports)) continue;
    if (DEFAULT_RULES.includes(f.ruleId)) delete f.candidate;
    else if (NOTE_RULES.includes(f.ruleId)) {
      // Low notes (secret-shaped test data, public-by-design keys): off unless selected.
      if (!selected?.has(f.ruleId)) continue;
      f.note = true;
    } else if (isDowngraded(f)) {
      if (!selected?.has(f.ruleId)) continue;
      f.candidate = true;
    }
    findings[kept++] = f;
  }
  findings.length = kept;

  findings.sort(
    (a, b) =>
      SEV_ORDER[a.severity] - SEV_ORDER[b.severity] ||
      (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
      (a.line || 0) - (b.line || 0) ||
      (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0),
  );

  // De-dup: identical findings, and one finding per browser-exposed variable name across the
  // project (a name used in 30 files is one problem, not 30).
  const seen = new Map();
  const deduped = [];
  for (const f of findings) {
    const fp = f[SECRET_FP] ? `|${f[SECRET_FP]}` : "";
    const key = f.ruleId === "browser.public-secret-name" ? `${f.ruleId}|${f.value}` : `${f.ruleId}|${f.file}|${f.line}|${f.value}${fp}`;
    const first = seen.get(key);
    if (first) {
      // Each file reports a name at most once, so this counts the files that use it.
      if (f.ruleId === "browser.public-secret-name") first.occurrences = (first.occurrences || 1) + 1;
      continue;
    }
    seen.set(key, f);
    deduped.push(f);
  }

  // Every string below can carry text from the scanned folder (paths, matched lines, names). Redact
  // any embedded secrets in finding values and clean control/invisible chars here, once, so no output
  // mode (text, --json, MCP) and no future rule can ever print raw secrets or terminal escapes.
  const safe = (f) => {
    const out = Object.fromEntries(Object.entries(f).map(([k, v]) => [
      k,
      typeof v === "string"
        ? clean(k === "value" ? redactSecretsInText(v) : v, k === "why" || k === "fix" ? 2000 : 400)
        : v,
    ]));
    if (f[SECRET_FP]) out[SECRET_FP] = f[SECRET_FP];
    return out;
  };
  return {
    target: clean(root, 1000),
    examined,
    skipped,
    truncated: Object.keys(gaps).length > 0,
    status: Object.keys(gaps).length ? "partial" : "completed",
    coverage: { gaps, projectBytes, ...(largeFiles.length ? { largeFiles } : {}), ...(ignoredLargeCount ? { ignoredLargeFiles, ignoredLargeCount } : {}) },
    findings: deduped.map(safe),
    notes: (project.notes || []).map((n) => clean(n, 2000)),
  };
}

const PENALTY = { critical: 25, high: 12, medium: 5, low: 2 };
export function score(findings) {
  const total = findings.reduce((s, f) => s + (PENALTY[f.severity] || 0), 0);
  return Math.max(0, 100 - total);
}
export function grade(s) {
  if (s >= 90) return "Solid";
  if (s >= 70) return "Needs work";
  if (s >= 40) return "At risk";
  return "Critical";
}
