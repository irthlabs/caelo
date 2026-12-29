[English](./README.md) | [简体中文](./README_ZH.md) | [日本語](./README_JA.md) | [한국어](./README_KO.md) | [Español](./README_ES.md) | [Português (Brasil): guia rápido da CLI gratuita](./docs/quickstart-pt.md)

# Caelo

[![npm version](https://img.shields.io/npm/v/caelo)](https://www.npmjs.com/package/caelo)
[![license](https://img.shields.io/npm/l/caelo)](LICENSE)
[![node](https://img.shields.io/node/v/caelo)](https://nodejs.org)

**Deterministic security engineering for AI-written software: static analysis, reversible code repairs, continuous regression and spend monitoring, and signed release verification.**

## Summary

Most costly failures in AI-written software compile cleanly, pass type checks, and never throw an error. Cost arithmetic drops a multiplier (`tokens ?? 0 * price`), an agent route runs without a timeout or rate limit, a Supabase table or view bypasses row-level security, a canceled account keeps access, or a provider bill diverges from what the app recorded. Nothing crashed; every call was allowed.

Caelo (by [Irth Labs](https://www.irthlabs.com)) is a local-first CLI and stdio MCP server that checks, repairs, monitors, and verifies these failure modes across the lifecycle of a codebase:

- **Static code and config analysis:** scans source, SQL migrations, and `.env` files locally with fixed patterns and small state machines. Catches AI cost-arithmetic bugs, missing model timeouts and rate limits, missing prompt caching, exposed credentials, unignored `.env` files, and missing Supabase RLS. Guard and Pocket (paid plans) also look for Supabase views/functions that skip access rules and for non-constant-time secret comparisons. Reads files strictly as data, parses `.git/index` directly, never executes target code, never uploads source, and uses no LLM to judge findings.
- **Reviewed, reversible code repairs:** generates masked line-level diffs before modifying disk (`caelo fix`), applies approved edits atomically with automatic rescan and rollback if a finding persists or a new one appears, and supports one-command revert (`caelo undo`). Previews and undo are free; applying a plan needs a Quick Fix purchase.
- **Continuous CI gates and production watch (Guard plan):** runs base-vs-head pull-request comparisons (`caelo guard ci`) to block confirmed new regressions by severity and category, and runs operator-hosted production checks (`caelo guard watch`, `spend`, `weekly`, `heartbeat`) covering billing-to-access reconciliation, request-level provider vs. application AI spend audits, synthetic user journeys, configuration drift, backup restore drills, dependency advisories, destructive SQL migrations, and Ed25519-signed run chains.
- **Signed release records and commit-pinned release reviews:** generates Ed25519-signed local release histories (`caelo passport`) with SHA-256 fingerprint pinning, and runs commit-pinned release reviews inspecting GitHub repository/branch protections alongside the static checks (`caelo pocket release`, Pocket plan) to output exactly what passed, what failed, and what still needs evidence as text, JSON, or printable HTML.

## Quickstart

```bash
npx caelo .
```

Run this from your project folder (the dot scans the current directory; pass `./my-app` for another folder). Local scans run offline on Node.js 18+, require no account, and redact matched secrets in reports. MIT licensed.

https://github.com/user-attachments/assets/41ed00a5-6dba-40e6-9113-26d0bbb467ab

[Capabilities](#capabilities-at-a-glance) | [Worked example](#three-bugs-in-a-route-that-looks-finished) | [How it decides](#how-it-decides) | [Measured accuracy](#measured-on-projects-it-had-not-seen) | [Checks](#what-it-checks) | [Add to your AI tool](#add-caelo-to-your-ai-tool) | [Contribute](./CONTRIBUTING.md)

## Capabilities at a glance

| Capability | Plan | Commands / Interfaces | What it verifies |
| --- | --- | --- | --- |
| Static code & config analysis | Free | `caelo <path>`, `--json`, `--mcp` | Cost arithmetic (`accounting.*`), missing timeouts/rate limits/prompt caching, exposed credentials & `.env` files, Supabase RLS. Guard and Pocket add views/functions skipping access rules and timing-unsafe secret checks |
| Masked, reversible repairs | Preview and undo free, applying needs Quick Fix | `caelo fix`, `caelo undo` | Masked diff preview, safe vs. review-required edit split, atomic apply + rescan, automatic rollback on residual/new findings or incomplete coverage, one-command undo |
| Pull-request regression gates | Guard | `caelo guard ci --base` | Base-vs-head scan isolating confirmed new regressions by category (`credentials`, `database`, `ai`, `other`), severity gates (`--fail-on-new`, `--fail-on-new-critical`), counts-only Slack/HTTPS alerts |
| Production watch & spend audits | Guard | `caelo guard watch`, `spend`, `weekly`, `heartbeat`, `verify` | Revenue-to-access reconciliation, provider vs. app AI spend comparison (`provider.jsonl` vs `app.jsonl`), synthetic journeys, config baseline drift, backup restore drills, dependency advisories, destructive migrations, signed run receipts |
| Signed release records & reviews | Records free, release review needs Pocket | `caelo passport`, `caelo pocket release` | Ed25519-signed local release history with SHA-256 fingerprint pinning; commit-pinned release reviews checking GitHub settings, the free and paid checks, and explicit pass/fail/unproven evidence reports |

## Three bugs in a route that looks finished

This agent route checks that the user is signed in, caps its loop at 12 steps and records what each
call used. It type-checks in strict mode.

`app/api/agent/route.ts`

```ts
import Anthropic from "@anthropic-ai/sdk";
import { requireUser } from "@/lib/auth";
import { recordUsage } from "@/lib/usage";
import { MODEL, runTools, tools } from "@/lib/tools";

const anthropic = new Anthropic();

export async function POST(req: Request) {
  const user = await requireUser(req);
  const { messages } = await req.json();

  for (let step = 0; step < 12; step++) {
    const reply = await anthropic.messages.create({ model: MODEL, max_tokens: 2048, tools, messages });
    await recordUsage(user.id, reply.usage);
    if (reply.stop_reason !== "tool_use") return Response.json(reply.content);
    messages.push({ role: "assistant", content: reply.content });
    messages.push({ role: "user", content: await runTools(reply.content) });
  }
  return new Response("Step limit reached", { status: 422 });
}
```

`lib/usage.ts`

```ts
import { db } from "./db";

const USD_PER_OUTPUT_TOKEN = 15 / 1_000_000;

export async function recordUsage(userId: string, usage: { output_tokens?: number }) {
  const cost = usage.output_tokens ?? 0 * USD_PER_OUTPUT_TOKEN;
  await db.from("usage").insert({ user_id: userId, cost });
}
```

Caelo reports three problems:

1. **The stored cost is 66,667 times too high.** `??` binds looser than `*`, so the cost line means
   `usage.output_tokens ?? (0 * USD_PER_OUTPUT_TOKEN)` and the price is never applied. A 2,000-token reply is stored
   as 2,000 dollars. Its output cost 3 cents. Nothing throws, and the types are right.
2. **One stuck call can hold the request for about 15 minutes.** The Anthropic SDK allows ten minutes per attempt and
   retries twice. In Node, `fetch` gives up on a silent server after five, so three attempts take about 15 minutes unless
   your host ends the request first. Caelo stays quiet when it sees a timeout, an abort signal, a short `maxDuration` or
   the Edge runtime.
3. **Signing in is not a rate limit.** Each request can buy 12 model calls, and nothing limits how many requests one
   user sends. A limiter counts when it is in the handler, in a helper the handler imports or in middleware. A limiter
   inside the login route does not.

<details>
<summary><b>The exact report for this app</b></summary>

<!-- sample-output:start -->
```text
Caelo roast: /home/you/my-app
6 files examined, 0 skipped
findings: 0 critical, 0 high, 3 medium, 0 low
grade: Needs work (85/100)

MEDIUM (3)
- AI provider call has no timeout [needs review]
    app/api/agent/route.ts:6  (ai-reliability.no-timeout)
    value: new Anthropic() client with no timeout or abort signal in this file
    why: Risk: the Anthropic SDK waits up to 10 minutes per attempt and retries twice, so one request can hang for about 30 minutes in Python and about 15 in Node. Nothing here caps the wait at a minute or less (no timeout, abort signal, short maxDuration or Edge runtime), and this is server code that a user request or a long-running process waits on. When the provider is slow or stuck (it happens during incidents and on long outputs), each request holds a worker, a socket and the user's spinner with no end. A handful of stuck calls fills the worker pool or connection limit, so the whole app stops answering, not just the AI feature, and you still pay for the tokens of calls nobody waits for.
    fix: Fix: set an explicit timeout that fits your route, for example 30 to 60 seconds: new OpenAI({ timeout: 30_000, maxRetries: 1 }) or new Anthropic({ timeout: 30_000 }), OpenAI(timeout=30) in Python, signal: AbortSignal.timeout(30_000) for fetch() (timeout: 30_000 for axios), abortSignal: AbortSignal.timeout(30_000) for the AI SDK, httpOptions: { timeout: 30_000 } for the Google Gen AI SDK, timeoutMs for Mistral, and timeout=30 for requests. Return a clear 'the AI is busy, try again' error when it fires. Prove it: a test points the client at a local server that never answers and asserts the call fails within the timeout (for example under 35 seconds) with your error message; re-run Caelo and this finding is gone.
- AI routes have no rate limit [needs review]
    app/api/agent/route.ts:13  (ai-spend.no-rate-limit)
    value: 1 AI route (Anthropic) with no rate limit or usage cap in the handler, and no limiter that covers every route
    why: Leak: nothing here limits how fast a caller can hit your AI routes. One script, one stuck retry loop or one abusive user can run up the Anthropic bill as fast as the provider allows. Limits set only in a hosting dashboard or gateway would not show up here.
    fix: Fix: put a per-user and per-IP rate limit in front of every AI route (for example a sliding window in Redis or your database). Return 429 before the model call. Prove it: a burst past the limit gets 429 and never reaches the provider. The provider's usage report for that minute stays flat while your app logs the rejected requests.
- A fallback swallows the arithmetic meant for the value
    lib/usage.ts:6  (accounting.fallback-swallows-math)
    value: const cost = usage.output_tokens ?? 0 * USD_PER_OUTPUT_TOKEN;
    why: `x ?? 0 * y` is read as `x ?? (0 * y)`: the multiplication only ever applies to the fallback zero. When x is present it goes through unmultiplied, so the cost or count is off by the whole factor.
    fix: Bracket the fallback: `(x ?? 0) * y` (Python: `(x or 0) * y`). Prove it with x = 1,000,000 and check the result is y times larger than before.

Caelo matches known leak patterns in files. It does not run your app, so a clean scan is not proof the app is secure.
After applying a fix, rerun npx caelo . from the project folder to check the result.
Not checked by this free scan: forged login tokens, guessable reset codes, reused 2FA codes, database functions that skip access rules, database rules that are open to everyone, commands built from user input, pages and API routes with no sign-in check, webhooks with no signature check, and secrets passed to the browser in next.config. A clean result says nothing about those.
Irth Labs can check those for you and give you a fixed quote for repairs. Request an App Health Check at https://www.irthlabs.com/start?service=app-health-check
```
<!-- sample-output:end -->

</details>

The full fixture is in [`test/demo-app.js`](test/demo-app.js); CI fails if the code or report shown here drifts from CLI output. `[needs review]` marks a verified pattern whose risk depends on deployment context (such as an upstream gateway rate limit).

## How it decides

Matching a leaked key is the easy part. These decisions are harder:

- **Spend limits across files:** joins each route with imported helpers and upstream middleware. A model call inside `lib/answer.ts` is reported at the route that imports it; an unused helper is not flagged.
- **SQL migration replay:** reads SQL files in version order. Row-level security counts when a later migration enables it, when a `format()` loop enables it, or when an event trigger covers new tables. Dropped tables are removed. The check runs only when browser code carries the Supabase anon key.
- **Prompt caching thresholds:** estimates fixed-prefix tokens (system prompt, tool list, imported constants) against the target model's caching minimum before flagging missing `cache_control`.
- **Local JWT decoding:** decodes Supabase JWTs locally to flag `service_role` keys while ignoring public `anon` keys.
- **Binary Git index parsing:** reads `.git/index` directly (versions 2 to 4, SHA-1 and SHA-256, linked worktrees).
- **Hostile-input hardening:** treats every scanned directory as untrusted input. Nothing is executed; per-file work is bounded and fuzz-tested; control, zero-width, and bidi characters are escaped so filenames cannot forge report lines; unreadable files withhold the score and prevent exit `0`.

## Measured on projects it had not seen

On 10 Dec 2026 we froze a build and evaluated it blind on 300 public repositories from which no rule had been written. Pass criteria were set upfront: at least 80% real warnings, a 95% Wilson lower bound of at least 60%, and at least 10 labelled warnings (reviewed independently without reading scanner source, up to 40 warnings per rule and 5 per repo).

| Check | Real warnings | 95% interval |
| --- | --- | --- |
| `ai-reliability.no-timeout` | 33 of 40 | 68% to 91% |
| `ai-spend.no-rate-limit` | 13 of 15 | 62% to 96% |

Both passed. Other default checks fired too rarely in that corpus to prove (the `??` cost rule above did not fire once; the RLS check measured 36/40 in an earlier run and 5/11 in the next). Rules that failed the bar stay off by default. Figures describe that frozen build, not the version you install.

## What it checks

### Default rules

| Check | Rule id | Severity |
| --- | --- | --- |
| AI cost tracking: fallback swallowing arithmetic (`tokens ?? 0 * price`) | `accounting.fallback-swallows-math` | medium |
| AI reliability: OpenAI, Anthropic, or Gemini client/call with no timeout on user-facing paths | `ai-reliability.no-timeout` | medium (`needs review`) |
| AI spend: AI routes without a rate limit (including unauthenticated endpoints) | `ai-spend.no-rate-limit` | medium (`needs review`) |
| AI spend: Anthropic conversation or tool loop without `cache_control` | `ai-spend.no-prompt-cache` | medium (`needs review`) |
| Supabase tables where no migration enables RLS (when browser code uses Supabase) | `supabase.rls-not-enabled` | high (`needs review`) |
| Supabase `service_role` JWT or `sb_secret_` key in source | `secrets.supabase-service-role`, `secrets.supabase-secret` | critical |
| Provider credentials in app-readable files (Stripe live, OpenAI, Anthropic, AWS, GitHub, SendGrid, Slack, Google, private key blocks) | `secrets.*` | critical / high |
| `.env` files tracked by Git or unignored in the working tree | `env.committed`, `env.not-ignored` | high |

### Opt-in candidate rules (`CAELO_CANDIDATE_RULES`)

Off by default where blind-test precision was below bar or sample counts were too small:

| Check | Rule id | Latest blind test |
| --- | --- | --- |
| Server-only key behind a browser-public prefix | `browser.public-secret-name` | 7 of 16 |
| Secret-named or server-only key in `next.config` `env` | `browser.next-config-env` | New (unmeasured) |
| Unconditional Firestore, Storage, or Realtime Database rules (`allow write: if true`) | `firebase.open-rule` | 6 of 15 |
| Model-calling route using app key without session auth | `ai-spend.unauthenticated-route` | 6 of 12 |
| Postgres RLS policies with literal `true` conditions | `supabase.permissive-policy`, `supabase.public-read-policy` | 2 of 8, 1 of 4 |
| Missing per-user credit, quota, or usage cap | `ai-spend.no-usage-cap` | 5 of 5 (too few to prove) |

Additional opt-in rule families cover unsafe AI output (`ai-output`), prompts and privacy (`ai-prompt`, `ai-privacy`), agents and retrieval (`ai-agent`, `ai-rag`), MCP servers (`mcp`), CORS (`cors`), cross-user access (`idor`, `access`), cost accounting (`accounting`), and eval scoring (`evals`). Enable via `CAELO_CANDIDATE_RULES` (comma-separated rule IDs, a family name like `firebase`, or `1` for all); findings are tagged `[experimental]`.

**Scoring:** starts at 100 and subtracts 25 per critical, 12 per high, 5 per medium, and 2 per low finding (`90+` Solid, `70+` Needs work, `40+` At risk, `<40` Critical).

### Deliberate non-flags and honest limits

- **Ignored by design:** public keys (`anon`, `sb_publishable_`, Stripe publishable, Firebase web config, PostHog, Sentry, Google Maps/YouTube/reCAPTCHA/JSX `apiKey`), AI routes in files with webhook signature verification, git-ignored local `.env` files, placeholders (`sk_live_xxxxxxxx`) and the default `supabase start` key, prose-only mentions in `.md`/`.txt`, and SQL policies rewritten by later numbered migrations.
- **Limits:** static patterns cannot prove runtime auth or business logic; dashboard-only Supabase RLS toggles are invisible locally; scans read the working tree (not Git history); later RLS disablement or table recreate/trigger-order edge cases are not tracked; comments mentioning timeouts/rate limits or model calls two imports away can mask findings; split/sparse Git indexes fall back to `.gitignore`; skips `node_modules`, `.git`, build outputs, `vendor`, virtualenvs, lockfiles, binaries, symlinks, and files over 1.5 MB, capping scans at 20,000 files, 16 MB of text, or 30 seconds with explicit coverage-gap reporting.

## Add Caelo to your AI tool

One click or one line, then ask your assistant to *"scan this project with Caelo"*.

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Caelo-0098FF?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_Caelo-24bfa5?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Add to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](https://lmstudio.ai/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=caelo&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22caelo%22%2C%22--mcp%22%5D%7D)
[![Install in Goose](https://goose-docs.ai/img/extension-install-dark.svg)](https://goose-docs.ai/extension?cmd=npx&arg=-y&arg=caelo&arg=--mcp&id=caelo&name=Caelo&description=Free%20local%20security%20scanner)

| Tool | Install |
| --- | --- |
| Claude Code | `claude plugin marketplace add irthlabs/caelo` then `claude plugin install caelo@caelo` |
| Codex | `codex plugin marketplace add irthlabs/caelo` then `codex plugin add caelo@caelo` |
| Copilot CLI | `copilot plugin marketplace add irthlabs/caelo` then `copilot plugin install caelo@caelo` |
| Gemini CLI | `gemini extensions install https://github.com/irthlabs/caelo` |
| Claude Desktop | Open [`caelo.mcpb`](desktop-extension/caelo.mcpb) from Settings, Extensions |
| Claude Code skill | Copy [`claude-code-skill/caelo`](claude-code-skill/caelo) into `~/.claude/skills/` |
| Everything else | `npx -y caelo --mcp` over stdio ([settings for 20+ tools](docs/install.md), or `caelo connect <client>`) |

[![Caelo MCP server score on Glama](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo/badges/score.svg)](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo)

**Read-only MCP tools (`caelo --mcp`):**
- `roast_project`: scans a folder and returns the full report.
- `plan_fixes`: returns numbered, value-masked repair steps for an editor agent.
- `verify_fixes`: rescans after edits (including build directories for prior keys) and reports cleared, remaining, uncertain, and new findings.
- `passport_summary`: returns aggregate counts from a fresh scan without accessing private keys or history.
- `guard_policy`: drafts a `policy.json` proposal from plain English for human review (activates no schedule or network target).

| Task | Local CLI | MCP server |
| --- | --- | --- |
| Start a scan | Run `npx caelo .` | Approve the scan in your editor |
| Project access | Selected directory | Directory available to the server |
| Output | Plain-text report or JSON | Tool result returned to the editor |
| CI | Documented exit codes | Use the CLI for batch jobs |

## Repairs, CI gates, production watch, and release records

### Reviewed, reversible code repairs

```bash
caelo fix                  # preview masked diffs, then approve once (applying needs Quick Fix)
caelo undo                 # restore files from the last applied repair
npx caelo --fix .          # read-only diff preview; modifies nothing
```

Applies run as one transaction: Caelo verifies files are unchanged since preview, saves originals, writes, and rescans. If a targeted finding persists, a new finding appears, or coverage is incomplete, every file rolls back automatically. Exposed keys in source are never moved automatically (rotate at the provider first). See [docs/repairs.md](docs/repairs.md).

### Pull-request gates and production watch (Guard plan)

```bash
# Baseline vs. head PR gate in GitHub Actions
caelo guard ci ./app --base ./base --fail-on-new high --category ai --summary ./reports/review.md

# Operator-hosted production checks and request-level AI spend reconciliation
caelo guard init && caelo guard baseline
caelo guard watch
caelo guard spend --budget 200
caelo guard weekly --html
caelo guard heartbeat FILE PIN
caelo guard verify FILE PIN
```

- **CI gates ([docs/guard-ci.md](docs/guard-ci.md)):** compares base and head checkouts to isolate confirmed new regressions by category (`credentials`, `database`, `ai`, `other`), enforces `--fail-on-new` / `--fail-on-new-critical` (exiting `2` on incomplete coverage), and sends counts-only Slack/HTTPS alerts.
- **Production watch ([docs/guard-watch.md](docs/guard-watch.md)):** reconciles billing events against access entitlements, audits provider vs. app AI spend JSONL exports, runs synthetic user journeys and performance checks, detects environment baseline drift, tests isolated backup restores, checks dependency advisories and destructive SQL migrations, correlates incidents to deployments, and signs hash-chained receipts with Ed25519.

**Basic CI and pre-commit:**

```yaml
# GitHub Actions
- uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5
  with: { persist-credentials: false }
- run: npx --yes caelo@0.1.12 .
```

```yaml
# .pre-commit-config.yaml
repos:
  - repo: local
    hooks:
      - id: caelo
        name: Caelo security scan
        entry: npx --yes caelo@0.1.12 .
        language: system
        pass_filenames: false
```

### Signed local release records

```bash
caelo passport ./app --project "Example Shop" --release v1 --out ./v1.json
caelo passport verify ./v1.json --fingerprint <trusted-sha256-hex>
caelo passport export ./app --full-history --out ./history.json
```

Passports create Ed25519-signed local release records with aggregate counts and optional attached repair, CI, or cost evidence while keeping private paths, source, and signing keys off the wire (see [docs/passport.md](docs/passport.md)).

## Caelo Pocket

For commit-level release sign-off, `caelo pocket release` inspects the repository's GitHub settings, scans the checked-out commit with the free checks and the paid checks, and outputs what passed, what failed, and what still needs evidence as text, JSON, or printable HTML ([sample report](https://caelo.sh/reports/pocket-example)). The paid checks look for Supabase views and functions that skip access rules, and for secrets compared in a way that lets an attacker guess them by timing. It does not test a running app, and a passing review does not prove that the application is secure.

```sh
# Optional manual summary skill (instructions only; keep raw reports and secrets out of chat)
npx skills@1.12.2 add https://github.com/irthlabs/caelo/tree/master/plugins/caelo/skills/pocket --copy --no-telemetry
```

## CLI reference, installation, and exit codes

```bash
# Install
npm install -g caelo                # npm global (recommended for newest version)
mise use -g npm:caelo               # mise
nix run github:irthlabs/caelo -- .  # Nix flake (currently pinned to 0.1.7)

# Commands
npx caelo .                         # scan current folder
npx caelo <path> --json             # JSON (schemaVersion 1, coverage, score, grade, findings)
npx caelo fix / undo                # preview, apply, or revert repairs
npx caelo guard <subcommand>        # ci, init, baseline, watch, spend, weekly, heartbeat, verify
npx caelo passport <subcommand>     # create, verify, export, month, history, review, benchmark
npx caelo login / account / logout  # optional terminal sign-in via caelo.sh
npx caelo prompts off               # hide interactive terminal prompts (or CAELO_NO_PROMPTS=1)
```

Exit codes: `0` completed with no critical findings, `1` critical finding or policy review triggered, `2` incomplete coverage or error, `64` invalid usage. Output is plain text without ANSI color codes. To scan a folder named after a subcommand (such as `account`, `guard`, `passport`, `fix`, `undo`), prefix it with `./` (e.g., `caelo ./account`).

## How it is built

- `lib/scan.js` traverses the folder, collects facts per file, and joins them after all files are read. Rules live in `lib/rules.js` (secrets, SQL, AI spend), `lib/accounting.js` (token/cost math), `lib/access-rules.js`, `lib/candidate-rules.js`, and `lib/recall-rules.js`. `lib/git.js` parses `.git/index`; `lib/report.js` formats output. None of these opens a network socket.
- `lib/account-api.js` handles optional sign-in, signed module downloads, and configured Guard alerts. Local scans and MCP tools make zero network calls.
- `@modelcontextprotocol/sdk` is the sole runtime dependency and loads only for `--mcp`.
- Run `npm test`: every rule includes positive and negative cases, hostile-input latency bounds, and a self-scan verifying Caelo reports zero findings on its own repository.

## Where the cost checks come from

Most token-counting and scoring rules (`accounting`, `evals`) started as real bugs reported and merged upstream by Caelo's author:

- Token totals missing cached input: [Pipecat](https://github.com/pipecat-ai/pipecat/pull/5163), [LiveKit Agents](https://github.com/livekit/agents/pull/6663), [Haystack](https://github.com/deepset-ai/haystack-core-integrations/pull/3717), [mcp-use](https://github.com/mcp-use/mcp-use/pull/2127)
- Cached tokens double-counted: [OGX](https://github.com/ogx-ai/ogx/pull/6415)
- Scores reported as `0.0` when nothing was measured: [Inspect Evals](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2230), [CyberSecEval 4](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2179), [TruLens](https://github.com/truera/trulens/pull/2738)

Most of these checks stay off by default until they pass a blind corpus evaluation. These projects do not endorse Caelo.

## Who makes it

Caelo is an MIT-licensed project from [Irth Labs](https://www.irthlabs.com), a cybersecurity research and engineering practice.

**A vulnerability should only have to be discovered once.**

Irth Labs also offers human security reviews and repairs ([request an App Health Check](https://www.irthlabs.com/start?service=app-health-check); opening the link sends no report, path, or finding, and it never appears in `--json` or CI output).

Git awareness stays inside the selected scan folder (a root `.git` file may point to linked-worktree metadata outside that folder; when a repair is possible, Caelo also runs installed Git with fixed read-only commands to verify ignore state). Incomplete scans preserve findings, report coverage gaps, omit score/grade, and exit `2` unless a critical finding requires `1`.

## Show it off

[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)

```md
[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)
```

The badge says a scan was run; it is not a certificate. If Caelo helped you catch a bug, [star the repository](https://github.com/irthlabs/caelo) or open an issue / PR via [CONTRIBUTING.md](./CONTRIBUTING.md).

<details>
<summary>Accounts, optional hosted features, and plan terms</summary>

Scanning never needs an account. You see full results locally first, signed in or not.

| Plan | Price | What it includes |
| --- | --- | --- |
| Free | Free | Unlimited local scans, full results and fixes, JSON output, the MCP server |
| Quick Fix | US$39 per plan before tax | Every approved change in one `caelo fix` plan for one repository, applied and checked on your machine. Each additional plan costs US$39. |
| Caelo Guard | US$249/month before tax | One GitHub repository. CI checks, release rules, fix prompts, Slack and HTTPS alerts, and local AI spend comparisons. |
| Caelo Pocket | US$999/month before tax | Guard for up to five GitHub repositories, plus the release review `caelo pocket release`. To move from Guard, email arthi@caelo.sh before you pay. |

**Caelo Pocket** costs **US$999/month before tax** and includes Guard for up to five repositories. The release tools are part of the paid plan. They are not in this package or this repository. Caelo downloads them from caelo.sh while the plan is active and checks their signature before it runs them. Your code and your GitHub token are not sent to caelo.sh. [Check plan availability](https://caelo.sh/pocket).

`npx caelo login` displays a one-time code to approve at <https://caelo.sh/account> under **Sign in a terminal** (30-day hashed token stored owner-only in `%LOCALAPPDATA%\caelo\account` or `~/.config/caelo/account`; the CLI never sees your password). Run `caelo prompts off` or set `CAELO_NO_PROMPTS=1` to suppress interactive terminal prompts.

</details>

## License

MIT. See [LICENSE](LICENSE).
