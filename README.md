[English](./README.md) | [简体中文](./README_ZH.md) | [日本語](./README_JA.md) | [한국어](./README_KO.md) | [Español](./README_ES.md)

# Caelo

**Static analysis for the bugs AI-written apps ship: code that type-checks, runs and is still wrong.**

## Quickstart

```bash
npx caelo .
```

Run this from your project folder. The dot tells Caelo to scan the current directory. To check a different folder, run `npx caelo ./my-app`.

Caelo is a free security scanner, as a CLI and an MCP server. It looks for AI cost arithmetic that bills wrong, model calls with no timeout or rate limit, Supabase tables open to anyone with the public key, and leaked credentials. It reads your files with fixed rules: no AI model, no upload, no account. Matched keys are redacted in reports. Node.js 18 or later. MIT licensed.

https://github.com/user-attachments/assets/41ed00a5-6dba-40e6-9113-26d0bbb467ab

[Example](#three-bugs-in-a-route-that-looks-finished) | [How it decides](#how-it-decides) | [Measured accuracy](#measured-on-projects-it-had-not-seen) | [Checks](#what-it-checks) | [Add to your AI tool](#add-caelo-to-your-ai-tool) | [Contribute](./CONTRIBUTING.md)

[![npm version](https://img.shields.io/npm/v/caelo)](https://www.npmjs.com/package/caelo)
[![license](https://img.shields.io/npm/l/caelo)](LICENSE)
[![node](https://img.shields.io/node/v/caelo)](https://nodejs.org)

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

The whole app is in [`test/demo-app.js`](test/demo-app.js). A test fails if the code or the report shown here drifts
from it. `[needs review]` marks a finding where the pattern is clear but the intent is not, such as a limit you set in a
gateway that is not in the repository. Findings without the tag are matches Caelo is more confident about.

## How it decides

Matching a leaked key is the easy part. These decisions are harder.

- **Does anything limit the spend?** Caelo joins each route with the helpers it imports and the middleware in front of
  it. A model call in `lib/answer.ts` is reported at the route that imports it. The same helper with no route is not
  reported.
- **Is this table really open?** SQL files are read together, in migration order. Row-level security counts when a later
  file turns it on, when a `format()` loop does, or when an event trigger does it for new tables. A dropped table no
  longer counts. The check runs only when browser code holds the anon key, because the same schema behind a
  server-only client is not public.
- **Would prompt caching save anything?** For an Anthropic loop with no `cache_control`, Caelo estimates the tokens in
  the fixed part of the prompt (system prompt, tool list, imported constants) and compares them with the model's caching
  minimum. In a conversation that keeps growing it reports from half that minimum. Shorter prompts are not reported.
- **Which Supabase key is this?** The JWT is decoded locally. A `service_role` key is reported. An `anon` key is meant to
  be public, so it is not.
- **Does Git track this file?** Caelo parses `.git/index` itself: versions 2 to 4, SHA-1 and SHA-256, linked worktrees.
- **What if the repository is hostile?** The scanned folder is untrusted input. Nothing in it is executed. Work per file is
  bounded and tested against crafted files. Control, zero-width and text-direction characters are escaped, so a file name
  cannot add a line to the report. If a file could not be read, the score is withheld and the scan does not exit with 0.

## Measured on projects it had not seen

A rule that works on the code it was written for proves little. On 10 Dec 2026 we froze a build and ran it on 300 public
projects that no fix had been made from. The pass mark was written down first: at least 80% real warnings, a 95% Wilson
lower bound of at least 60%, and at least 10 labelled warnings. Separate AI reviewers, told not to open the scanner's code,
judged a sample against a written standard: up to 40 warnings per check and 5 per project.

| Check | Real warnings | 95% interval |
| --- | --- | --- |
| `ai-reliability.no-timeout` | 33 of 40 | 68% to 91% |
| `ai-spend.no-rate-limit` | 13 of 15 | 62% to 96% |

Those two passed. The other checks that run by default fired too rarely in that test to prove. The cost check in the
example above is one of them: it did not fire once. The row-level security check was right 36 times out of 40 in one
earlier test and 5 out of 11 in the next. Checks that failed in this test are off by default.

The rules have changed since, partly because of what this test showed. The figures describe that build, not the version
you install.

## What it checks

On by default:

| Check | Rule id | Severity |
| --- | --- | --- |
| AI cost tracking: a fallback such as `tokens ?? 0 * price`, where the price is never applied to `tokens` | `accounting.fallback-swallows-math` | medium |
| AI reliability: an OpenAI, Anthropic or Gemini client or call with no timeout, on a path a user waits on | `ai-reliability.no-timeout` | medium (needs review) |
| AI spend: AI routes with no rate limit, including routes that check no signed-in user | `ai-spend.no-rate-limit` | medium (needs review) |
| AI spend: Anthropic conversation or tool loop with no `cache_control` | `ai-spend.no-prompt-cache` | medium (needs review) |
| Supabase tables that no migration ever enables row-level security on, in a project whose browser code talks to Supabase | `supabase.rls-not-enabled` | high (needs review) |
| A Supabase `service_role` JWT or `sb_secret_` key in a file | `secrets.supabase-service-role`, `secrets.supabase-secret` | critical |
| Provider keys in files a running app can read: Stripe live keys, OpenAI, Anthropic, AWS access key ids, GitHub personal and OAuth tokens, SendGrid, Slack tokens, Google, private key blocks | `secrets.*` | critical or high |
| Env files that git tracks, or that git can see and nothing ignores | `env.committed`, `env.not-ignored` | high |

Off by default, because too many of their warnings in our blind tests were not real risks, too few appeared to prove, or
they are new and not measured yet:

| Check | Rule id | Real warnings in the latest blind test |
| --- | --- | --- |
| A server-only key behind a browser-public prefix | `browser.public-secret-name` | 7 of 16 |
| A secret-named or server-only key in the `env` block of `next.config`, which Next.js ships to the browser with or without a prefix | `browser.next-config-env` | New, not measured yet |
| Firestore, Storage and Realtime Database rules with no condition (`allow write: if true`, `".write": true`) | `firebase.open-rule` | 6 of 15 |
| AI spend: a request handler that calls a model with the app's own key and checks no signed-in user | `ai-spend.unauthenticated-route` | 6 of 12 |
| Postgres row-level-security policies whose condition is literally `true` | `supabase.permissive-policy`, `supabase.public-read-policy` | 2 of 8, 1 of 4 |
| AI spend: no per-user credit, quota or usage cap anywhere in the project | `ai-spend.no-usage-cap` | 5 of 5, too few to prove |

This table is not the full list. More checks are off by default: AI output used unsafely (`ai-output`), prompts and
privacy (`ai-prompt`, `ai-privacy`), agents and retrieval (`ai-agent`, `ai-rag`), MCP servers (`mcp`), CORS (`cors`), access
to other users' data (`idor`, `access`), AI cost tracking (`accounting`) and eval scoring (`evals`).

You can still turn them on with `CAELO_CANDIDATE_RULES`. Give it a comma list of rule ids, a family
such as `firebase`, or `1` for all of them. Their findings are then marked `[experimental]`.

The grade starts at 100 and loses 25 per critical, 12 per high, 5 per medium and 2 per low finding:
90 and up is `Solid`, 70 and up `Needs work`, 40 and up `At risk`, below that `Critical`.

## What it deliberately does not flag

- Keys that are meant to be public: Supabase anon and `sb_publishable_` keys, Stripe publishable keys,
  Firebase web config, PostHog, Sentry and similar. A Google key counts as public when its line calls Google Maps,
  passes it as an `apiKey` property in JSX, or names Firebase, YouTube, reCAPTCHA, `PUBLIC` or `BROWSER`. The same key can
  often call paid Google services, so restrict each of them in Google Cloud.
- An AI route in a file that also checks a webhook signature. One signature check counts for every route in that file,
  so look at the other routes yourself.
- A local `.env` that is git-ignored. That is where secrets belong, so Caelo reports that it saw the
  file and does not flag the values inside. To know whether a file is tracked, Caelo reads `.git/index`
  as data. When a repair is possible, it also asks the Git on your computer which files are ignored, with fixed
  read-only commands.
- Placeholders such as `sk_live_xxxxxxxx` or `your_key_here`, and the fixed `service_role` key that every
  local `supabase start` uses.
- A browser-public variable name that only appears in prose (`.md`, `.txt`). Documentation does not ship
  to the browser.
- SQL policies that a later migration drops or rewrites. Numbered migrations are replayed in version order and
  judged on their final state.

## Limits

Caelo is a pattern scanner, and it is honest about that:

- A clean scan is not proof the app is secure. Caelo does not understand your auth or business logic.
- It cannot see your live database. Row-level security that was switched on by hand in the Supabase
  dashboard does not appear in your files, so the SQL checks can be wrong in both directions.
- It reads the working tree, not git history. A key you deleted last week is still in history.
- It does not notice row-level security that a later migration switches off, that is lost when a table is dropped and
  created again, or that is missing on a table older than the event trigger.
- The AI checks match text. A comment that mentions a timeout or a rate limit can hide a finding, a model call two imports
  away from its route is missed, and Caelo does not check which paths a limiter in middleware covers.
- It cannot read a split or sparse Git index. There it goes by `.gitignore` alone, so it can miss a committed `.env` that
  was ignored later.
- It will sometimes flag a test fixture or an already-rotated key, and it will miss a secret that has
  no recognizable format (a database password, a custom token).
- It skips `node_modules`, `.git`, build output (`dist`, `build`, `out`, `.next` and similar), `vendor`,
  virtualenvs, lockfiles, binary files, files over 1.5 MB, and symlinks. It stops after 20,000 files or
  30 seconds, and says so.

## Add Caelo to your AI tool

Click a button, or run one line. Then ask your assistant to *"scan this project with Caelo"*.

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Caelo-0098FF?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_Caelo-24bfa5?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Add to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](https://lmstudio.ai/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=caelo&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22caelo%22%2C%22--mcp%22%5D%7D)
[![Install in Goose](https://goose-docs.ai/img/extension-install-dark.svg)](https://goose-docs.ai/extension?cmd=npx&arg=-y&arg=caelo&arg=--mcp&id=caelo&name=Caelo&description=Free%20local%20security%20scanner)

| Tool | Install |
|---|---|
| Claude Code | `claude plugin marketplace add irthlabs/caelo` then `claude plugin install caelo@caelo` |
| Codex | `codex plugin marketplace add irthlabs/caelo` then `codex plugin add caelo@caelo` |
| Copilot CLI | `copilot plugin marketplace add irthlabs/caelo` then `copilot plugin install caelo@caelo` |
| Gemini CLI | `gemini extensions install https://github.com/irthlabs/caelo` |
| Claude Desktop | Open [`caelo.mcpb`](desktop-extension/caelo.mcpb) from Settings, Extensions |
| Everything else | `npx -y caelo --mcp` as a stdio server. [Settings for more than 20 tools](docs/install.md) |

Every option runs the same free scanner on your computer. No account or API key.

[![Caelo MCP server score on Glama](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo/badges/score.svg)](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo)

Browse the server's tools and quality score on [Glama](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo), or try it there before you install.

## Options and exit codes

```bash
npx caelo .                 # scan the current folder
npx caelo ./my-app          # scan a specific folder
npx caelo <path> --json     # the same result as JSON
npx caelo --fix <path>      # preview repairs as diffs; changes nothing
npx caelo login             # optional: sign in through caelo.sh
npx caelo account           # your plan, what it includes, your purchases
npx caelo guard             # check access and see where to open Guard
npx caelo logout
npx caelo prompts off       # hide sign-in and paid offers
npx caelo --version
npx caelo --help
```

Exit code `0` means a completed scan with no critical finding, `1` means at least one critical finding,
`2` means incomplete coverage or an internal error, and `64` is bad usage. Output is plain text with no color codes, so it reads the same in a
terminal, a pipe or a CI log.

`--json` prints `schemaVersion` (1), `status`, `coverage`, `caelo` (version), `target`, `examined`, `skipped`, `truncated`, `score`, `grade`,
`counts`, `findings` and `notes`. Each finding has `file`, `line`, `ruleId`, `title`, `severity`, a
redacted `value`, `why`, `fix` and `confidence` (`confirmed`, `likely` or `needs_review`), plus `occurrences`
when one browser-exposed variable name is used in several files.

## Use it inside your editor (MCP)

Caelo is also an MCP server, so you can scan your repo without leaving Cursor, Claude Code, Windsurf
or any MCP client. This build exposes five read-only tools.

- `roast_project` takes the folder path and returns the same report as the CLI.
- `plan_fixes` takes the folder path and returns numbered repairs, with the changed lines masked, for your agent to make.
- `verify_fixes` takes the folder path and the plan's `id` (or the earlier findings) and returns what is no longer
  detected and why that is not proof, what remains, what is in doubt and what is new. With the `id` it also searches the
  whole project, build folders included, for each key that was found.
- `passport_summary` returns aggregate counts from a fresh scan. It cannot access private history or sign a Passport.
- `guard_policy` drafts a policy for human review. Try "Check renewals and watch AI spending."
  Inspect the listed checks and limitations, then supply the required data sources. No schedule or network target is activated by chat.

Run `caelo connect --help` from a persistent installation to see the available settings formats. For example, `caelo connect cursor` prints a local MCP configuration. Review and merge only the Caelo entry into your client's settings. The paths are specific to this computer. Caelo does not edit settings or grant permissions. Local MCP tools work without a Caelo account. Never give a model your password, terminal code, recovery code or paid activation code.

[Add Caelo to your AI tool](#add-caelo-to-your-ai-tool) has the one-click buttons. [The install guide](docs/install.md) has the exact settings for each client, including Windows.

## Run it in CI

Fail a pull request when Caelo finds something critical:

```yaml
- uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5
  with: { persist-credentials: false }
- run: npx --yes caelo@0.1.12 .
```

## Use it as a pre-commit hook

Add to `.pre-commit-config.yaml`:

```yaml
repos:
  - repo: local
    hooks:
      - id: caelo
        name: Caelo security scan
        entry: npx --yes caelo@0.1.12 .
        language: system
        pass_filenames: false
```

The version is fixed, so a commit is checked by the same rules on every computer.

## Repairs that can be undone

```sh
caelo fix     # preview every repair as a diff, then approve once
caelo undo    # put the files back
```

With no global install, use `npx caelo fix`. An apply is one transaction. Caelo checks that no file changed since the
preview, saves the originals, writes, and scans again. If a finding it meant to remove is still there, a new one appears or
the scan is incomplete, every file goes back. An interrupted apply is rolled back by the next one.

A key in your code is never moved for you: Caelo says how to revoke it and where to read the new one. **No longer detected
is not the same as fixed.** A rescan cannot tell whether an SQL rule was run on your live database.

The preview and `caelo undo` are free. Applying needs one Quick Fix purchase per plan, US$39 before tax. The
[repair guide](docs/repairs.md) covers scripts, activation codes, `.env` files and what is stored on your computer.

## Install it with a package manager

Caelo runs fine with a one-off `npx caelo .`, but you can also install it for good:

```bash
# Nix (locked release source and dependencies)
nix run github:irthlabs/caelo -- .

# mise (no plugin needed)
mise use -g npm:caelo

# npm, global
npm install -g caelo
```

Requires Node.js 18 or newer. The Nix flake supplies its own runtime and locked dependencies. It still installs Caelo 0.1.7, so use npm for the newest version.

## Use it as a Claude Code skill

Prefer plain English over config? There's a Claude Code skill in [`claude-code-skill/caelo`](claude-code-skill/caelo). Copy that folder into `~/.claude/skills/` and ask Claude Code to *"run a Caelo security scan"*; it runs the scan and explains the findings.

## Local release records

Create a signed Passport from the parent of a project. Use a public label that is safe to share. Each export needs a new filename outside the project.

```sh
caelo passport ./app --project "Example Shop" --release v1 --out ./v1.json
caelo passport verify ./v1.json
caelo passport ./app --release v2 --latest --out ./v2.json
caelo passport export ./app --full-history --out ./history.json
```

Share the fingerprint separately with the recipient. The signature can detect changes to a record. The sender supplies project labels and evidence. A signature cannot establish their identity, certify the software or prove a secret was revoked. The signed history includes aggregate counts and any attached measurements. Private decisions, paths, rule details, source and signing keys stay out of the file. The default export shares one observation. Only add `--full-history` to share the saved timeline, including its attached measurements.

Use `caelo passport --help` for local review, monthly summaries, evidence imports and optional comparisons. See [the Passport guide](https://github.com/irthlabs/caelo/blob/master/docs/passport.md) for privacy, recovery and limits. Free local records require no subscription.

## Caelo Pocket

**Caelo Pocket** costs **US$999/month before tax** and includes Guard for up to five repositories. It adds a review of each release. `caelo pocket release` reads the repository's GitHub settings, scans the checked-out commit with the free checks and the paid checks, and lists what failed and what still needs evidence, as text, JSON or a printable HTML report. The paid checks look for Supabase views and functions that skip access rules, and for secrets compared in a way that lets an attacker guess them by timing. It does not test a running app, and a passing review does not prove that the application is secure.

The release tools are part of the paid plan. They are not in this package or this repository. Caelo downloads them from caelo.sh while the plan is active and checks their signature before it runs them. Your code and your GitHub token are not sent to caelo.sh. [Check plan availability](https://caelo.sh/pocket) or read a [sample report](https://caelo.sh/reports/pocket-example).

The manual summary skill is instructions only and works with the JSON from a review. Select your assistant when prompted. Skip Eve for now because its installer removes the manual invocation setting.

```sh
npx skills@1.12.2 add https://github.com/irthlabs/caelo/tree/master/plugins/caelo/skills/pocket --copy --no-telemetry
```

Use `/caelo:pocket` with a sanitized summary and keep original reports, credentials and source code out of chat. Your model provider may receive the summary.

## Accounts and plans

Scanning never needs an account. You see the full results first, signed in or not, and a scan sends nothing.

| Plan | Price | What it includes |
| --- | --- | --- |
| Free | Free | Unlimited local scans, full results and fixes, JSON output, the MCP server |
| Quick Fix | US$39 per plan before tax | Every approved change in one `caelo fix` plan for one repository, applied and checked on your machine. Each additional plan costs US$39. |
| Caelo Guard | US$249/month before tax | One GitHub repository. CI checks, release rules, fix prompts, Slack and HTTPS alerts, and local AI spend comparisons. |
| Caelo Pocket | US$999/month before tax | Guard for up to five GitHub repositories, plus the release review `caelo pocket release`. To move from Guard, email arthi@caelo.sh before you pay. |

To monitor one application, start with [the Guard setup guide](docs/guard-watch.md).
Run `caelo guard watch` on a trusted runner and `caelo guard weekly` for the owner report.
Guard can block new problems by severity and category. Run `caelo guard spend` with two matching
request-level exports to find missing or duplicate entries and cost differences. An optional budget
applies to the provider export. See the [Guard guide](https://github.com/irthlabs/caelo/blob/master/docs/guard-ci.md)
for the file format, limits and CI setup.

`npx caelo login` shows a short code in an interactive terminal. Open <https://caelo.sh/account>, sign in and enter it under **Sign in a terminal**. Only approve a request you started when the code matches your own terminal. Never share it in chat.
The CLI never sees your password. The sign-in lasts 30 days and is kept in your user config folder
(`%LOCALAPPDATA%\caelo\account` on Windows, `~/.config/caelo/account` elsewhere), readable only by you.
`npx caelo account` shows your plan and purchases. For Guard, choose **Open Caelo Guard** in the signed-in browser.
If Guard status is unconfirmed, retry the account check before paying again. Quick Fix purchases are listed separately.
`npx caelo logout` signs out this terminal. The account page can sign out every terminal at once.

After a scan in an interactive terminal, Caelo may offer sign-in or mention one paid option that fits.
It never asks a question in `--json`, `--mcp`, CI or piped output. A report in an editor, a pipe or a clean scan can still end with one line about a
paid plan and one about Irth Labs. CI and `--json` output have none. Run `caelo prompts off`, or set `CAELO_NO_PROMPTS=1`, to
stop it. If you have a folder called `account`, `login`, `logout`, `connect`, `passport` or `guard`, scan it with `caelo ./account`.

## Compare ways to run Caelo

| Task | Local CLI | MCP server |
| --- | --- | --- |
| Start a scan | Run `npx caelo .` | Approve the scan in your editor |
| Project access | Selected directory | Directory available to the server |
| Output | Terminal report or JSON | Tool result returned to the editor |
| CI | Documented exit codes | Use the CLI for batch jobs |

Both use fixed rules. Your editor may send the tool result to its configured model provider.

## How it is built

- `lib/scan.js` walks the folder, collects facts from each file and joins them once every file is read. The rules are
  regular expressions and small state machines: secrets, SQL and AI spend in `lib/rules.js`, token and cost arithmetic in
  `lib/accounting.js`, access rules in `lib/access-rules.js`, and the checks that are mostly off by default in
  `lib/candidate-rules.js` and `lib/recall-rules.js`. `lib/git.js` parses `.git/index`. `lib/report.js` formats the result. None
  of them opens a network connection.
- `lib/account-api.js` handles account access, paid downloads and optional Guard notifications. Only explicitly configured
  live Guard journeys contact test targets. A free project scan and the MCP tools operate locally.
- The one dependency, `@modelcontextprotocol/sdk`, is loaded only for `--mcp`.
- Tests: `npm test`. Every rule has a "should flag" case and a "should not flag" case, and one test
  checks that Caelo scanning its own repository finds nothing.

Found a false positive or a miss? Please open an issue with the smallest file that reproduces it.

## Where the cost checks come from

Most of the token-counting and scoring rules (`accounting`, `evals`) began as bugs found in other projects. These fixes by
Caelo's author are merged:

- Token totals that left out cached input: [Pipecat](https://github.com/pipecat-ai/pipecat/pull/5163), [LiveKit Agents](https://github.com/livekit/agents/pull/6663), [Haystack](https://github.com/deepset-ai/haystack-core-integrations/pull/3717), [mcp-use](https://github.com/mcp-use/mcp-use/pull/2127)
- Cached tokens counted twice: [OGX](https://github.com/ogx-ai/ogx/pull/6415)
- Scores of 0.0 when nothing had been measured: [Inspect Evals](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2230), [CyberSecEval 4](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2179), [TruLens](https://github.com/truera/trulens/pull/2738)

Most of those rules are off by default until they pass a blind test like the one above. The projects do not endorse Caelo.

## Who makes it

Caelo is an MIT-licensed project from [Irth Labs](https://www.irthlabs.com), a cybersecurity research and engineering practice.

**A vulnerability should only have to be discovered once.**

Irth Labs also offers security reviews and repairs. When a completed scan has critical or high findings, the CLI and MCP
report ends with a link to [request an App Health Check](https://www.irthlabs.com/start?service=app-health-check).
Opening it sends no report, project path or finding. The line never appears in `--json` output.

Git awareness is limited to repository discovery within the selected scan folder. A root .git file can select linked-worktree metadata outside that folder. Only Git metadata and ignore files are read for this purpose. When a repair is possible, Caelo also runs the installed Git with fixed read-only commands to check what is ignored. Selecting a subfolder does not read a parent repository's index.

A scan reads up to 20,000 files and 16 MB of text, and files up to 1.5 MB. Files over a limit are named or counted as a coverage gap. A large log or data file such as `.csv` or `.json` that Git ignores is only mentioned.

Incomplete scans preserve findings and return explicit coverage-gap counts. Their score and grade are unavailable, and the CLI returns 2 unless a critical finding requires exit 1.

## Show it off

Scanned and happy with the result? Add the badge to your README:

```md
[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)
```

[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)

The badge says a scan was run. It is not a certificate.

## Support and contribute

If Caelo helped you find a problem, [star the repository](https://github.com/irthlabs/caelo). Report a false positive through the issue templates, or read [CONTRIBUTING.md](./CONTRIBUTING.md) to propose a rule with safe fixtures.

## License

MIT. See [LICENSE](LICENSE).
