// Formats a scan result as plain text or JSON. Output is plain ASCII apart from the redaction
// ellipsis, with no color codes, so it reads the same in a terminal, a pipe, or a CI log.
import { score, grade } from "./scan.js";
import { VERSION } from "./version.js";
import { CAELO } from "./command.js";

const SEVERITIES = ["critical", "high", "medium", "low"];
const REPAIR_INTAKE = "https://www.irthlabs.com/start?service=app-health-check";
const QUICK_FIX_OFFER = "The $39 Quick Fix covers every change in one repair plan for one project.";
// The same words for every project: it lists checks the free scan does not run, never a hint about this one.
const NOT_CHECKED = "Not checked by this free scan: forged login tokens, guessable reset codes, reused 2FA codes, database functions that skip access rules, database rules that are open to everyone, commands built from user input, pages and API routes with no sign-in check, webhooks with no signature check, and secrets passed to the browser in next.config. A clean result says nothing about those.";
/** What the paid checks that report today look for. Every text about them is built from this list or tested against it, and the private tests hold it to the checks caelo.sh sends. */
export const PAID_CHECKS = Object.freeze([
  "Supabase views and functions that skip access rules",
  "secrets compared in a way that lets an attacker guess them by timing",
]);
export const PAID_CHECKS_TEXT = PAID_CHECKS.join(", and for ");
// After a clean result only, and the same words for every project.
const GUARD_OFFER = "This scan covers the code as it is now. Caelo Guard (US$249/month before tax) scans each pull request and default-branch push in one GitHub repository. It also looks for " + PAID_CHECKS_TEXT + ". See https://caelo.sh/features#guard (hide notes like this: " + CAELO + " prompts off)";
const BADGE_HELP = "https://github.com/irthlabs/caelo#show-it-off";
const REPLACE_KEY = "An edit cannot undo a leaked key: replace it yourself with the provider.";
/** What a coverage gap means, for the ones a person can do something about. */
const GAP_HELP = {
  file_size: (files) => `Larger than 1.5 MB, so not read${files.length ? `: ${files.join(", ")}` : ""}`,
  file_limit: () => "More than 20,000 files. Scan one project folder inside this one",
  entry_limit: () => "Too many files and folders. Scan one project folder inside this one",
  directory_limit: () => "Too many folders. Scan one project folder inside this one",
  time_limit: () => "The scan took longer than 30 seconds. Scan one project folder inside this one",
};
const MAX_NAMED = 5;
// `total` counts every file; `files` holds the names that were kept.
const named = (files, total) => total > MAX_NAMED ? [...files.slice(0, MAX_NAMED), `and ${total - MAX_NAMED} more`] : files;
/** One line about the large files that Git ignores, for every place that shows a scan. */
export function ignoredNote({ ignoredLargeFiles: files = [], ignoredLargeCount: n = files.length } = {}) {
  return n ? `note: Git ignores ${n} file${n === 1 ? "" : "s"} larger than 1.5 MB, so Caelo did not read ${n === 1 ? "it" : "them"}: ${named(files, n).join(", ")}` : "";
}

function summarize(result) {
  const { findings, examined } = result;
  const counts = Object.fromEntries(SEVERITIES.map((sev) => [sev, findings.filter((f) => f.severity === sev).length]));
  // With nothing read there is nothing to grade; a "100/100" would be a claim Caelo cannot back.
  const s = examined > 0 && !result.truncated && result.status !== "partial" ? score(findings) : null;
  return { counts, score: s, grade: s === null ? null : grade(s) };
}

/** Machine-readable result. Contains findings and counts only: no advice to buy anything. */
export function toJson(result) {
  const { counts, score: s, grade: g } = summarize(result);
  return {
    schemaVersion: 1,
    caelo: VERSION,
    status: result.status || (result.truncated ? "partial" : "completed"),
    coverage: result.coverage || { gaps: {} },
    target: result.target,
    examined: result.examined,
    skipped: result.skipped,
    truncated: result.truncated,
    score: s,
    grade: g,
    counts,
    findings: result.findings,
    notes: result.notes || [],
  };
}

/** The optional footer is shown in human-facing CLI and MCP text. JSON stays machine-readable. */
export function formatReport(result, { footer = false, client = "cli", quickFix, offers = true, guardOffer = false, fixable = 0 } = {}) {
  const { target, examined, skipped, truncated, findings } = result;
  const { counts, score: s, grade: g } = summarize(result);
  const out = [];
  out.push(`Caelo roast: ${target}`);
  out.push(`${examined} file${examined === 1 ? "" : "s"} examined, ${skipped} skipped${truncated ? " (coverage incomplete, results are partial)" : ""}`);
  out.push(`findings: ${SEVERITIES.map((sev) => `${counts[sev]} ${sev}`).join(", ")}`);
  out.push(g === null ? (truncated || result.status === "partial" ? "grade: n/a (partial coverage)" : "grade: n/a (no readable text files found)") : `grade: ${g} (${s}/100)`);

  for (const [reason, count] of Object.entries(result.coverage?.gaps || {})) out.push(`coverage gap: ${reason} (${count})${GAP_HELP[reason] ? `. ${GAP_HELP[reason](named(result.coverage.largeFiles || [], count))}` : ""}`);

  // "info" items (a key pasted into documentation) are listed last and never counted or scored.
  for (const sev of [...SEVERITIES, "info"]) {
    const list = findings.filter((f) => f.severity === sev);
    if (!list.length) continue;
    out.push("", `${sev.toUpperCase()} (${list.length})`);
    for (const f of list) {
      const tag = f.confidence === "needs_review" ? " [needs review]" : "";
      const trial = f.candidate ? " [experimental]" : "";
      const more = f.occurrences > 1 ? `  (+${f.occurrences - 1} more file${f.occurrences > 2 ? "s" : ""})` : "";
      out.push(`- ${f.title}${tag}${trial}`);
      out.push(`    ${f.file}${f.line ? `:${f.line}` : ""}  (${f.ruleId})${more}`);
      if (f.value) out.push(`    value: ${f.value}`);
      out.push(`    why: ${f.why}`);
      out.push(`    fix: ${f.fix}`);
    }
  }
  if (!findings.length && examined > 0) out.push("", "No findings in what was scanned.");
  if (examined === 0 && !truncated && result.status !== "partial") out.push("", "Nothing was checked. Point Caelo at the folder that holds your code.");

  for (const n of result.notes || []) out.push("", `note: ${n}`);
  const ignored = ignoredNote(result.coverage);
  if (ignored) out.push("", ignored);

  out.push("", "Caelo matches known leak patterns in files. It does not run your app, so a clean scan is not proof the app is secure.");

  if (footer && (truncated || result.status === "partial")) {
    out.push("Address the coverage gaps above, then repeat the scan on the same folder.");
  } else if (footer && findings.length > 0 && examined > 0) {
    out.push(client === "mcp"
      ? "After applying a fix, ask your assistant to scan again with roast_project on the same folder."
      : "After applying a fix, rerun npx caelo . from the project folder to check the result.");
    if (fixable > 0) {
      out.push(client === "mcp"
        ? `Caelo can draft repairs for ${fixable} of these findings. Call plan_fixes on the same folder to read them, and verify_fixes after editing.${offers ? ` ${QUICK_FIX_OFFER} It applies them, checks the result and can undo it: npx caelo --fix . from the project folder.` : ""}`
        : `Caelo can draft repairs for ${fixable} of these findings. Preview them free with npx caelo --fix . from the project folder; the preview changes nothing.${quickFix === true && offers ? " " + QUICK_FIX_OFFER : ""}`);
    }
    if ((fixable > 0 || quickFix === true) && findings.some((f) => /^(?:secrets\.|env\.committed)/.test(f.ruleId) && f.severity !== "info" && f.ruleId !== "secrets.test-data")) out.push(REPLACE_KEY);
    if (quickFix === false || (quickFix && !offers)) out.push("Preview the exact .gitignore rule locally with npx caelo --preview-fix . from the project folder.");
    if (quickFix === true && offers && fixable === 0) {
      out.push(`${QUICK_FIX_OFFER} Preview the full plan free with npx caelo --fix . from the project folder.`);
    }
  } else if (footer && client === "cli" && g === "Solid") {
    out.push(`Solid grade. To add the "Scanned with Caelo" badge to your README, see ${BADGE_HELP}`);
  }
  if (footer && examined > 0 && !truncated && result.status !== "partial") {
    out.push(NOT_CHECKED);
    if (offers && guardOffer && !fixable && quickFix !== true && counts.critical === 0 && counts.high === 0) out.push(GUARD_OFFER);
    if (offers) {
      out.push(counts.critical > 0 || counts.high > 0
        ? `Irth Labs can verify these findings, check the rest and give you a fixed quote for repairs. Request an App Health Check at ${REPAIR_INTAKE}`
        : `Irth Labs can check those for you and give you a fixed quote for repairs. Request an App Health Check at ${REPAIR_INTAKE}`);
    }
  }
  return out.join("\n");
}
