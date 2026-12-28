// caelo --fix: prints a plan, applies the chosen part of it, or undoes the last apply.
import { existsSync, statSync } from "node:fs";
import { clean } from "../rules.js";
import { VERSION } from "../version.js";
import { CAELO, folder } from "../command.js";
import { applyPlan, boughtPlans, buildPlan, purchaseClaims, undo } from "./engine.js";
import { evidenceFile, repairReceipt } from "./evidence.js";
import { loadFixers } from "./load.js";
import { FIX_RELEASE, grantAuthorizer } from "./release.js";
import { decodeGrant } from "../quick-fix.js";
import { inCi } from "../after-scan.js";
import { ignoredNote } from "../report.js";

const OFF = FIX_RELEASE.enabled === true ? "" : " (not available yet)";
export const FIX_USAGE = `usage:
  ${CAELO} fix [path]                         review this project and approve all supported repairs
  ${CAELO} undo [path]                        restore the files from the last repair (free)
  ${CAELO} undo [path] --keep-edits           keep files edited since the repair and save their originals elsewhere
  ${CAELO} fix [path] --json                  print the repair plan without changing files

For scripts and older integrations
  ${CAELO} --fix                               preview this folder, then choose whether to apply all supported repairs
  ${CAELO} --fix <path>                        preview every change; writes nothing to the project (free)
  ${CAELO} --fix <path> --apply                apply the safe changes, rescan and check them${OFF}
  ${CAELO} --fix <path> --apply --include 2,5  also apply these review changes${OFF}
  ${CAELO} --fix <path> --apply --all <id>     approve all safe and review changes in this exact preview${OFF}
  ${CAELO} --fix <path> --undo                 put the files of the last apply back (free)
  ${CAELO} --fix <path> --undo --keep-edits    the same, but keep files you edited since and save their originals elsewhere
  add --receipt <file> with --apply or --undo to save a new local counts-only receipt outside the project
  add --json for a machine-readable plan or result, with every detail`;

const MAX_STEPS = 40;
const MAX_OTHER = 10; // in a preview, where the report and --json have the rest
const MAX_DIFF = 40;
const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const at = (f) => `${f.file}${f.line ? `:${f.line}` : ""}`;
const grade = (n) => (n === null ? "n/a" : `${n}/100`);

/** A bare --fix previews the current folder. Keep explicit paths mandatory for scripted writes. */
export function parseFixArgs(argv) {
  const out = { path: null, apply: false, undo: false, keepEdits: false, include: null, json: false };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("-")) { if (out.path !== null) return null; out.path = a; continue; }
    if (seen.has(a)) return null;
    seen.add(a);
    if (a === "--fix") continue;
    if (a === "--apply" || a === "--undo" || a === "--json") out[a.slice(2)] = true;
    else if (a === "--keep-edits") out.keepEdits = true;
    else if (a === "--all" && /^[a-f0-9]{32}$/.test(argv[i + 1] ?? "")) out.all = argv[++i];
    else if (a === "--receipt" && argv[i + 1] && !argv[i + 1].startsWith("-")) out.receipt = argv[++i];
    else if (a === "--include" && /^\d{1,6}(?:,\d{1,6})*$/.test(argv[i + 1] ?? "")) out.include = argv[++i].split(",").map(Number);
    else return null;
  }
  if (out.all && (!out.apply || out.include)) return null;
  if (out.path === null && seen.has("--fix") && !out.apply && !out.undo) out.path = ".";
  return out.path && !(out.apply && out.undo) && (out.undo || !out.keepEdits) && (out.include === null || out.apply) && (!out.receipt || out.apply || out.undo) ? out : null;
}

export async function runRepair(argv) {
  const [command, ...rest] = argv;
  if (rest.length === 1 && ["--help", "-h"].includes(rest[0])) {
    console.log(FIX_USAGE);
    return 0;
  }
  const hasPath = rest.some((arg, i) => !arg.startsWith("-") && !["--all", "--include", "--receipt"].includes(rest[i - 1]));
  const args = ["--fix", ...(command === "undo" ? ["--undo"] : []), ...rest, ...(hasPath ? [] : ["."])];
  return runFix(args, { interactive: command === "fix" && rest.every((arg) => !arg.startsWith("-")) });
}

function listSteps(out, steps, target) {
  if (!steps.length) return;
  out.push("", "STILL UP TO YOU");
  for (const s of steps.slice(0, MAX_STEPS)) out.push(`- ${s}`);
  if (steps.length > MAX_STEPS) out.push(`- and ${steps.length - MAX_STEPS} more. Run ${CAELO} ${folder(target)} for the full report.`);
}

const HEADINGS = {
  keys: ["EXPOSED KEYS: start here. Revoke each key at its provider. No edit makes an exposed key safe again."],
  safe: ["SAFE: only adds an ignore rule. A deploy that uploads this folder may stop sending the ignored file.", "Applied by --apply."],
  review: ["REVIEW: can change how the app behaves. Read each change.", "Approve individual numbers with --include or approve the whole preview."],
  manual: ["MANUAL: no edit can do this for you."],
};
const groupOf = (i) => (i.tier !== "safe" && i.findings.some((f) => /^(?:secrets\.|env\.committed)/.test(f.ruleId)) ? "keys" : i.tier);
const EXPOSED = "A key that was exposed stays exposed until you revoke it at its provider. No edit changes that.";
const detail = (target) => `${CAELO} --fix ${folder(target)} --json`;

/** The changed lines under the file and line they are at. */
function listDiff(out, diff, full, target) {
  const lines = [];
  let file = "";
  let left = 0; // changed lines still to come in this hunk: their text can look like a header
  for (const line of diff.split("\n")) {
    const hunk = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(line);
    if (left) { left--; lines.push("   | " + line); }
    else if (hunk) { left = Number(hunk[2]) + Number(hunk[4]); lines.push(`   ${file}:${hunk[4] === "0" ? hunk[1] : hunk[3]}`); }
    else if (line.startsWith("+++ b/")) file = line.slice(6);
  }
  for (const line of full ? lines : lines.slice(0, MAX_DIFF)) out.push(line);
  if (!full && lines.length > MAX_DIFF) out.push(`   and ${lines.length - MAX_DIFF} more lines: ${detail(target)}`);
}

export const ATTACK_OFFER = "Quick Fix also runs attack checks that the free scan does not include, at no extra cost. They may find nothing. It repairs what it can and gives steps for the rest. To receive them, sign in with " + CAELO + " login using the account you pay with.";
const CHECKS_WAITING = "Your Quick Fix includes attack checks that the free scan does not. They have not run yet. Run " + CAELO + " login with the account you paid with, then " + CAELO + " fix in a terminal to receive them.";
const BONUS = "These attack check repairs are included with your Quick Fix. There is nothing more to pay.";

/** Each step is printed once, with the first change that needs it. `bonus` is the attack check plan that comes with Quick Fix. */
export function formatPlan(plan, target, { enabled = false, interactive = false, bonus = false } = {}) {
  const out = [`${bonus ? "Caelo attack checks, included with your Quick Fix" : "Caelo fix plan"}: ${clean(target, 1000)}`, `score now: ${grade(plan.score)}. This is a preview: nothing in the project was changed.`];
  if (plan.status !== "completed") out.push(`The scan is incomplete, so this plan cannot be applied. Run ${CAELO} ${folder(target)} to see the coverage gaps.`);
  if (plan.notReadBecauseGitIgnoresThem) out.push(ignoredNote({ ignoredLargeFiles: plan.notReadBecauseGitIgnoresThem, ignoredLargeCount: plan.notReadCount }));
  const told = new Set([EXPOSED]);
  for (const group of ["keys", "safe", "review", "manual"]) {
    const items = plan.items.filter((i) => groupOf(i) === group);
    if (!items.length) continue;
    out.push("", HEADINGS[group].slice(0, enabled && !interactive ? 2 : 1).join(" "));
    for (const i of items) {
      out.push(`${i.tier === "manual" ? "-" : `${i.n}.`} ${i.title}  ${at(i)}${i.findings.length > 1 ? ` and ${many(i.findings.length - 1, "more finding")}` : ""}${group === "keys" && i.tier === "review" ? `  [review: can change how the app behaves${enabled && !interactive ? `; name it with --include ${i.n}` : ""}]` : ""}${i.bought ? "  [in the plan you bought]" : ""}`, `   why: ${i.why}`);
      if (i.diff) listDiff(out, i.diff, interactive, target);
      for (const s of i.manual) if (!told.has(s)) { told.add(s); out.push(`   you: ${s}`); }
    }
  }
  if (!plan.items.length) out.push("", plan.unfixed.length ? "Caelo has no exact fix to offer for these findings." : "No findings, so there is nothing to fix.");
  for (const b of plan.blocked ?? []) out.push("", `${b.n}. ${b.title}  [in the plan you bought]`, `   cannot be applied now: ${b.reason}`, `   you: ${b.help}`);
  if (plan.later.length) out.push("", `${many(plan.later.length, "more change")} would touch the same lines as a change above. Preview again after making it: ${plan.later.slice(0, 5).map((f) => `${f.title} (${at(f)})`).join("; ")}`);
  const other = plan.manual.filter((s) => !told.has(s));
  if (other.length) {
    out.push("", "NO EXACT EDIT: fix these by hand");
    for (const s of other.slice(0, MAX_OTHER)) out.push(`- ${s}`);
    if (other.length > MAX_OTHER) out.push(`- and ${other.length - MAX_OTHER} more: ${detail(target)}`);
  }
  out.push("");
  if (plan.manual.includes(EXPOSED) && !plan.items.some((i) => groupOf(i) === "keys")) out.push(EXPOSED);
  if (plan.note) out.push(`note: ${clean(plan.note, 1000)}`);
  if (bonus) { if (plan.items.some((i) => i.tier !== "manual")) out.push(BONUS); }
  else if (plan.items.some((i) => i.tier !== "manual")) {
    if (plan.items.some((i) => i.tier === "review"))
      out.push("Review changes require your explicit approval, including after payment. --apply alone applies only safe changes. Manual steps stay open.");
    if (!interactive) out.push(`You can make these changes yourself and run ${CAELO} ${folder(target)} to check them.${enabled ? "" : " Letting Caelo make them is not available yet."}`);
    if (enabled && plan.items.every((i) => i.bought || i.tier === "manual")) out.push("You already bought these changes. Use the same activation code.");
    else if (enabled && plan.digest && plan.status === "completed" && plan.items.some((i) => i.bought && i.tier !== "manual"))
      out.push("You already bought the changes marked above. Use the same activation code for them, and do not pay again.", `The other changes are new. They need a separate Quick Fix, US$39 once before tax: https://caelo.sh/fix#${plan.digest}`);
    else if (enabled && plan.digest && plan.status === "completed") out.push(`To let Caelo apply and check it: Quick Fix, US$39 once for this whole plan: https://caelo.sh/fix#${plan.digest}`, "This price is before tax. Tax is added at checkout where it applies.", ATTACK_OFFER);
    if (enabled && plan.id && plan.status === "completed" && !interactive)
      out.push(`After reviewing all edits, approve the whole plan with ${CAELO} --fix ${folder(target)} --apply --all ${plan.id}`);
  }
  if (!interactive && (plan.items.length || plan.unfixed.length)) out.push(`Every detail: ${detail(target)}`);
  out.push("A higher score is not proof that the app is secure.");
  return out.join("\n");
}

export function formatResult(result, target, { simple = false, bonus = false } = {}) {
  const out = [`Caelo fix: ${clean(target, 1000)}`];
  if (result.recovered) out.push("An earlier apply or undo was interrupted. Its files were put back first.");
  if (result.rolledBack) out.push("Nothing was kept. Every file is back to its original bytes.", `reason: ${result.reason}`, `score: ${grade(result.before)}`,
    bonus ? "There is nothing more to pay. If this happens again, send the reason to arthi@caelo.sh."
      : `Your purchase still covers this plan, so do not pay again. To apply only some of its changes, use their numbers: ${CAELO} --fix ${folder(target)} --apply --include 1,2. If that does not help, send the reason to arthi@caelo.sh.`);
  else {
    out.push(`Applied ${many(result.applied.length, "change")}. A complete rescan no longer detects their findings, and nothing new appeared. That is not proof that the problems are fixed.`);
    for (const i of result.applied) out.push(`${i.n}. ${i.title}  ${at(i)}`);
    for (const i of result.skipped ?? []) out.push(`left out, not in the plan you bought: ${i.n}. ${i.title}  ${at(i)}`);
    out.push(`score before: ${grade(result.before)}`, `score after: ${grade(result.after)}`);
  }
  out.push(`findings remaining: ${result.remaining.length}`);
  if (!result.rolledBack && result.remaining.length)
    out.push(result.left ? `Your purchase still covers this plan. Preview again with ${CAELO} --fix ${folder(target)}, review the remaining changes and approve them explicitly. Do not pay again for this plan.`
      : "Everything Caelo can change in the plan you bought is applied. The findings below need the steps in this report, or were not part of the plan you bought.");
  for (const f of result.remaining.slice(0, MAX_STEPS)) out.push(`- ${f.title}  ${at(f)}  (${f.ruleId})`);
  if (result.remaining.length > MAX_STEPS) out.push(`- and ${result.remaining.length - MAX_STEPS} more`);
  listSteps(out, result.manual, target);
  out.push("");
  if (!result.rolledBack) out.push(`Run your own tests before you deploy. To put the files back: ${CAELO} undo${target === "." ? "" : " " + folder(target)}`, "If you change one of these files first, for example to put a new key in .env, add --keep-edits to that command.");
  out.push("A higher score is not proof that the app is secure.");
  return out.join("\n");
}

/** Read one response without closing or detaching stdin before the next prompt. */
async function readResponse(stream, hidden = false, prompt = true) {
  const tty = hidden && stream.isTTY === true;
  const wasRaw = stream.isRaw === true;
  if (tty) {
    stream.setRawMode(true);
    if (prompt) process.stderr.write("Paste the activation code for this plan and press Enter. Input is hidden.\n");
  }
  let value = "";
  try {
    for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
      for (const byte of Buffer.from(chunk)) {
        if (byte === 10 || byte === 13) return value.trim();
        if (byte === 3 || byte === 4) return "";
        if (byte === 8 || byte === 127) value = value.slice(0, -1);
        else if (byte < 32 || byte > 126 || value.length >= 4096) return "";
        else value += String.fromCharCode(byte);
      }
    }
    return value.trim();
  } finally { if (tty && !stream.destroyed) { stream.setRawMode(wasRaw); stream.pause(); } }
}

const MAX_ASKED = 10;
/**
 * In a signed-in terminal the paid grant comes from caelo.sh, as for --apply-fix. The server gets plan digests and
 * nothing else, and applyPlan checks the signature. Ask for a missing grant unless the buyer cancelled.
 */
async function purchasedGrant(target, options, interactive) {
  if (!interactive) return {};
  const { loadSession } = await import("../account-store.js");
  const session = loadSession();
  if (!session) return {};
  const { claims, recovered } = purchaseClaims(target, options);
  const { callApi } = await import("../account-api.js");
  const candidates = [...new Set([...claims.slice(0, MAX_ASKED - 1), ...claims.slice(-1), ...claims])];
  let incomplete = false, refunded = false, failures = 0;
  for (let index = 0; index < candidates.length; index++) {
    if (index && index % MAX_ASKED === 0) {
      console.error("More saved previews remain. Type more to check the next ten, paste your activation code, or press Enter to stop. Input is hidden.");
      const answer = await readResponse(process.stdin, true, false);
      if (answer !== "more") {
        if (answer) return { grant: answer, recovered };
        console.error("Purchase search stopped before all saved previews were checked. Retrieve your activation code at https://caelo.sh/fix.");
        return { cancelled: true, recovered };
      }
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { grant } = await callApi("grant", { claimDigest: candidates[index] }, session.token);
        if (typeof grant !== "string") { incomplete = true; break; }
        console.error(`Found your purchase on caelo.sh (signed in as ${session.username}).`);
        return { grant, recovered };
      } catch (error) {
        if (error.status === 404 && (!error.code || error.code === "order_not_found")) break;
        if (error.status === 409) { if (error.code === "payment_refunded") refunded = true; else incomplete = true; break; }
        if (error.status === 401 || error.status === 403 || error.status === 429) {
          console.error(error.message);
          console.error("Purchase lookup is incomplete. Retry later or retrieve your activation code at https://caelo.sh/fix.");
          return { recovered };
        }
        if (attempt === 0 && (!error.status || error.status >= 500 || error.status === 408)) continue;
        incomplete = true;
        console.error(error.message);
        if (++failures >= 3) {
          console.error("Purchase lookup is incomplete. Retry later or retrieve your activation code at https://caelo.sh/fix.");
          return { recovered };
        }
        break;
      }
    }
  }
  console.error(incomplete ? "Purchase lookup is incomplete. Retry later or retrieve your activation code at https://caelo.sh/fix."
    : refunded ? `The purchase of this plan by ${session.username} was refunded, so its activation code no longer works.`
    : `No purchase of this plan was found for ${session.username}.`);
  return { recovered };
}

async function confirmAll(items, { bonus = false } = {}) {
  const review = items.filter((i) => i.tier === "review").length;
  const scope = items.length === 1 ? `this ${bonus ? "attack check repair" : "change"}` : `all ${items.length} ${bonus ? "attack check repairs" : "supported changes"}`;
  const warning = review ? (items.length === 1 ? " This can change app behavior." : ` ${review} may change app behavior.`) : "";
  const fresh = bonus || !items.some((i) => i.bought) ? 0 : items.filter((i) => !i.bought).length;
  const pay = bonus ? "Included with your Quick Fix, so no new activation code is needed."
    : items.every((i) => i.bought) ? "You already bought this plan. Your activation code is needed." : `This needs Quick Fix, US$39 once before tax for this whole plan, or its activation code if you already bought it.${fresh && fresh < items.length ? ` The plan you bought covers ${items.length - fresh} of them. Without a newer purchase the rest stay as they are.` : ""}`;
  process.stderr.write(`\nApply ${scope}?${warning} Manual steps stay open.\n${pay} Type apply to continue or press Enter to stop: `);
  return await readResponse(process.stdin) === "apply";
}

/**
 * The attack checks that come with Quick Fix, after a paid apply in a terminal. caelo.sh sends them only to the
 * account that bought the fix (or has Guard), so nothing about attack findings is shown to anyone else. The grant
 * just used for this project authorizes the attack plan too: applyPlan with attacks: true checks that tie.
 */
export async function runAttackBonus(target, grant) {
  const { loadSession } = await import("../account-store.js");
  const session = loadSession();
  if (!session) {
    console.error(`\nQuick Fix includes attack checks that the free scan does not. Run ${CAELO} login with the account you paid with, then run this command again to receive them.`);
    return;
  }
  try {
    const { enableAttackChecks, fetchPack } = await import("../attack-pack.js");
    let fixers;
    try { fixers = await enableAttackChecks(await fetchPack(target, { token: session.token, claimDigest: decodeGrant(grant, FIX_RELEASE) })); }
    catch (error) {
      console.error(error.status === 403 ? `\nThe attack checks included with Quick Fix go to the account that bought it. caelo.sh found no purchase for ${session.username}.`
        : `\nThe attack checks included with Quick Fix could not be loaded. ${error.attackPack || error.status !== undefined ? error.message : "Try again later."}${error.attackPack ? "" : ` Your repairs are kept and there is nothing more to pay. Run ${CAELO} fix again later to receive them.`}`);
      return;
    }
    const plan = buildPlan(target, { fixers, attacks: true });
    console.log("\n" + formatPlan(plan, target, { enabled: true, interactive: true, bonus: true }));
    const edits = plan.items.filter((i) => i.tier === "safe" || i.tier === "review");
    if (!plan.id || plan.status !== "completed" || !edits.length) return;
    const go = await confirmAll(edits, { bonus: true });
    process.stdin.pause(); // the last question of the command: nothing more is read
    if (!go) {
      console.error("Attack check repairs cancelled. No changes were applied.");
      return;
    }
    const r = applyPlan(target, { fixers, attacks: true, all: plan.id, authorize: grantAuthorizer(grant) });
    console.log(formatResult(r, target, { simple: true, bonus: true }));
    if (!r.rolledBack) console.log(`${CAELO} undo now puts back these attack check repairs only. Run it again to put back the repairs before them too.`);
    return !r.rolledBack;
  } catch (error) {
    console.error(error.fix || error.quickFix ? error.message : `The attack check repairs could not finish. If an apply had started, run ${CAELO} undo in the project folder.`);
    return false;
  }
}

/** The attack checks of an earlier purchase in this project, when signed in: nothing of its plan is left to repair. */
async function attackBonusAgain(target) {
  const { loadSession } = await import("../account-store.js");
  const session = loadSession();
  if (!session) return;
  let claims;
  try { claims = boughtPlans(target).slice(0, 3); } catch { return; }
  if (!claims.length) return;
  const { callApi } = await import("../account-api.js");
  for (const claimDigest of claims) {
    try {
      const { grant } = await callApi("grant", { claimDigest }, session.token);
      if (typeof grant === "string") return runAttackBonus(target, grant);
    } catch (error) { if (error.status !== 404) return; }
  }
}

// Exit codes are those of a scan: 1 when a critical finding is open, else 2 for incomplete coverage. A fix
// that was rolled back, refused or failed is 2, and bad usage is 64.
export async function runFix(argv, { interactive: requested = argv.length === 1 } = {}) {
  const args = parseFixArgs(argv);
  if (!args) { console.error(FIX_USAGE); return 64; }
  if (!existsSync(args.path) || !statSync(args.path).isDirectory()) { console.error(`not a directory: ${clean(args.path, 300)}`); return 64; }
  const print = (data, text) => console.log(args.json ? JSON.stringify({ schemaVersion: 1, caelo: VERSION, ...data }, null, 2) : text);
  const terminal = !args.json && !inCi() && Boolean(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY);
  let receipt;
  try {
    if (args.receipt) {
      const { stateDir } = await import("../quick-fix.js");
      receipt = evidenceFile(args.receipt, args.path, [stateDir()]);
    }
    if (args.undo) {
      const r = undo(args.path, { keepEdits: args.keepEdits });
      const out = [r.interrupted ? "The interrupted work was undone." : "The last apply was undone."];
      if (r.restored.length) out.push("These files have their original bytes again, so the problems they had are back too:", ...r.restored.map((f) => `- ${clean(f)}`));
      if (r.more) out.push(`The repairs from before the attack checks are still in place. Run ${CAELO} undo again to put those back too.`);
      if (r.kept.length) {
        out.push("These files were left as they are:", ...r.kept.map((k) => `- ${clean(k.file)}  ${k.original ? `original: ${clean(k.original, 2000)}` : "Caelo had made this file, so it has no original"}`));
        if (r.kept.some((k) => k.original)) out.push("The saved originals can hold secrets. Delete them when you no longer need them.");
      }
      print(r, out.join("\n"));
      receipt?.write(repairReceipt(r, { undo: true }));
      return 0;
    }
    const fixers = await loadFixers();
    if (!args.apply) {
      const enabled = FIX_RELEASE.enabled === true;
      const plan = buildPlan(args.path, { fixers, offer: enabled });
      const interactive = enabled && requested && terminal;
      print(plan, formatPlan(plan, args.path, { enabled, interactive }));
      const edits = plan.items.filter((i) => i.tier === "safe" || i.tier === "review");
      if (!interactive || !plan.id || plan.status !== "completed" || !edits.length) {
        if (interactive && plan.id && plan.status === "completed" && !edits.length) await attackBonusAgain(args.path);
        return plan.counts.critical ? 1 : plan.status === "completed" ? 0 : 2;
      }
      if (!await confirmAll(edits)) {
        console.error("Repair cancelled. No changes were applied.");
        if (edits.every((i) => !i.bought)) await attackBonusAgain(args.path); // new findings do not hide what an earlier purchase includes
        return plan.counts.critical ? 1 : 0;
      }
      args.all = plan.id;
    }
    if (FIX_RELEASE.enabled !== true) {
      console.error(`Applying fixes is not available yet. Nothing was changed. The preview is free: ${CAELO} --fix ${folder(args.path)}`);
      return 2;
    }
    // In a terminal the buyer sees which changes the grant left out, so a new finding cannot hold back the bought ones.
    const options = { fixers, include: args.include ?? [], all: args.all, partly: Boolean(args.all && terminal) };
    if (!terminal && process.stdin.isTTY) {
      console.error("Noninteractive repair requires an activation code on standard input. Pipe an activation code or retry in an interactive terminal without --json.");
      if (args.json) print({ applied: [], error: "grant_required", message: "Noninteractive repair requires an activation code on standard input." });
      return 2;
    }
    const { grant, recovered, cancelled } = await purchasedGrant(args.path, options, terminal);
    if (cancelled) return 2;
    let authorization = grant;
    if (authorization === undefined) {
      if (terminal) console.error(`Already purchased? Run ${CAELO} login with the account you used to pay, then retry this command.\nYou can also copy your activation code from https://caelo.sh/fix and paste it below. Press Enter to cancel.`);
      authorization = await readResponse(process.stdin, true);
      if (!authorization) {
        if (terminal) console.error("Repair cancelled. No changes were applied.");
        else {
          const message = `No activation code arrived on standard input, so nothing was changed. Quick Fix is US$39 once before tax for one plan. Get the code at https://caelo.sh/fix and pipe it to this command, or run ${CAELO} fix in a terminal.`;
          console.error(message);
          if (args.json) print({ applied: [], error: "grant_required", message });
        }
        return 2;
      }
    }
    const r = applyPlan(args.path, { ...options, authorize: grantAuthorizer(authorization) });
    if (recovered) r.recovered = true;
    print(r, formatResult(r, args.path, { simple: requested }));
    receipt?.write(repairReceipt(r));
    let bonusOk = true;
    if (terminal && !r.rolledBack) {
      bonusOk = (await runAttackBonus(args.path, authorization)) !== false;
      const { afterRepair, guardOfferHere, offersEnabled } = await import("../after-scan.js");
      const note = args.json ? null : afterRepair({ applied: !r.rolledBack && r.applied.length > 0 }, { offers: offersEnabled(), guardOffer: guardOfferHere() });
      if (note) console.log("\n" + note);
    }
    else if (!r.rolledBack) console.error(CHECKS_WAITING);
    return (r.rolledBack || !bonusOk) ? 2 : r.remaining.some((f) => f.severity === "critical") ? 1 : 0;
  } catch (error) {
    console.error(error.fix || error.quickFix ? error.message : "The fix could not finish because of an unexpected error. If an apply had started, run " + CAELO + " undo in the project folder.");
    return 2;
  } finally { receipt?.abort(); }
}
