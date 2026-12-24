// Offline summary of supplied SARIF data. This does not verify report provenance
// or claim that the producer examined every relevant file or rule.
const MAX_RUNS = 100;
const MAX_RESULTS = 10000;
const MAX_ITEMS = 1000;
const KNOWN_TOOLS = new Set(['codeql', 'semgrep', 'gitleaks', 'trivy', 'checkov', 'trufflehog', 'caelo']);
// Semgrep writes its engine into the driver name.
const ALIASES = new Map([['semgrep oss', 'semgrep'], ['semgrep pro', 'semgrep']]);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const bounded = (value, limit = MAX_ITEMS) => Array.isArray(value) && value.length <= limit;

function toolName(value) {
  if (typeof value !== 'string' || value.length > 100) return 'other';
  const name = value.trim().toLowerCase();
  return KNOWN_TOOLS.has(name) ? name : ALIASES.get(name) ?? 'other';
}

/** Summarize JSON-parsed SARIF 2.1.0 without exposing report-controlled text. */
export function summarizeSarif(report) {
  const summary = { status: 'partial', runs: 0, results: 0, tools: [] };
  if (!object(report) || report.version !== '2.1.0' || !bounded(report.runs, MAX_RUNS) || !report.runs.length) return summary;
  // Results kept outside a run are not counted here, so the document cannot be complete.
  let partial = report.inlineExternalProperties !== undefined;
  let blocked = false;
  const tools = new Set();
  for (const run of report.runs) {
    summary.runs++;
    if (!object(run)) { partial = true; continue; }
    const name = toolName(run.tool?.driver?.name);
    tools.add(name);
    if (name === 'other') partial = true;
    if (run.baselineGuid !== undefined || run.externalPropertyFileReferences !== undefined) partial = true;
    const extensions = run.tool?.extensions ?? [];
    if (!bounded(extensions)) partial = true;
    for (const component of [run.tool?.driver, ...(bounded(extensions) ? extensions : [])]) {
      const rules = component?.rules;
      if (rules === undefined) continue;
      if (!bounded(rules) || rules.some(rule => !object(rule) || rule.defaultConfiguration?.enabled === false)) partial = true;
    }
    if (!bounded(run.invocations) || !run.invocations.length) partial = true;
    else for (const invocation of run.invocations) {
      if (!object(invocation) || invocation.executionSuccessful !== true ||
          invocation.exitCode !== undefined && invocation.exitCode !== 0 ||
          ['exitSignalName', 'exitSignalNumber', 'processStartFailureMessage'].some(key => invocation[key] !== undefined)) { partial = true; continue; }
      // Configuration overrides can disable rules or otherwise limit coverage.
      if (invocation.ruleConfigurationOverrides !== undefined || invocation.notificationConfigurationOverrides !== undefined) partial = true;
      for (const key of ['toolExecutionNotifications', 'toolConfigurationNotifications']) {
        if (invocation[key] === undefined) continue;
        if (!bounded(invocation[key])) { partial = true; continue; }
        if (invocation[key].length) partial = true;
      }
    }
    if (!bounded(run.results, MAX_RESULTS) || summary.results + run.results.length > MAX_RESULTS) { partial = true; continue; }
    for (const result of run.results) {
      summary.results++;
      if (!object(result)) { partial = true; continue; }
      if (result.baselineState === 'absent') { partial = true; continue; }
      if (result.suppressions !== undefined) {
        if (!bounded(result.suppressions)) { partial = true; continue; }
        if (result.suppressions.some(s => object(s) && (s.status === undefined || s.status === 'accepted'))) {
          partial = true;
          continue;
        }
        if (result.suppressions.some(s => !object(s) || !['accepted', 'underReview', 'rejected'].includes(s.status))) partial = true;
      }
      if (result.kind === 'pass' || result.kind === 'notApplicable') { partial = true; continue; }
      // Missing kind defaults to fail in SARIF. Informational levels still count.
      blocked = true;
    }
  }
  summary.tools = [...tools].sort();
  summary.status = blocked ? 'fail' : partial ? 'partial' : 'pass';
  return summary;
}
