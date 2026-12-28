# Changelog

## 0.1.13

Security hardening (audited and verified across Free Scan, MCP, Fix, Quick Fix, Guard, Passport and Pocket):

- Secret redaction: stripped inline comments safely before recording accounting snippets and added universal secret redaction inside the scanner output sanitizer so raw keys can never leak into text, JSON or MCP output.
- Windows and filesystem safety: blocked Windows UNC/device paths (including mixed-slash variants and `.git` `gitdir:` pointers) before filesystem resolution, prevented scans from targeting ancestors of the home directory, enforced `O_NOFOLLOW` and bounded reads across `.git`/index/exclude/key/Pocket inputs, and eliminated subprocess spawning during free scans and MCP `roast_project`.
- Detection and ReDoS hardening: bounded polynomial regexes and parser recursion across rules, accounting, middleware and `vercel.json` globs, converted deep import graph traversal to iterative DFS, tracked `DISABLE ROW LEVEL SECURITY`, kept multi-provider keys in runtime config files visible, and escaped Unicode tag characters in sanitized output.
- Fix and Quick Fix hardening: pinned lockfile and `.recover` file identity before unlinking, verified file identity and exact byte equality before `undo` removes newly created files, verified Windows ACL inheritance protection on private directories, checked repository binding on legacy plans, and excluded Caelo state directories from `--receipt` paths.
- Guard CI and Passport hardening: failed closed when paid attack checks cannot load or a compared checkout has no readable files, rejected overlapping `--base` paths and in-checkout or symlinked `--comment`/`--summary` outputs, attached per-process non-serializable secret fingerprints so swapping a new live key onto the same line is caught as fresh, tightened SQL migration tokenization (`\r` comments, non-ASCII dollar tags, multi-action `ALTER TABLE`, `NO FORCE RLS`, `CREATE TABLE ... AS` variants), restricted Slack webhooks to official Slack hosts with pinned public IP lookup, and capped Passport/revenue age bounds.
- Every price now says that it is before tax. Tax is added at checkout where it applies, for Quick Fix, Guard and Pocket alike.
- The finding for a model call with no timeout gives the right wait for each language: about 30 minutes in Python and about 15 in Node, whose `fetch` gives up on a silent server after five.

## 0.1.12

Pocket:

- `caelo pocket release` reviews a commit before you ship it. It reads the repository's GitHub settings, scans the code with the free checks and the paid checks, and lists what failed and what still needs evidence. The paid checks look for Supabase views and functions that skip access rules, and for secrets compared in a way that lets an attacker guess them by timing. `caelo pocket guide` explains the evidence your team can add.
- The Pocket tools are now part of the paid plan. Caelo downloads them from caelo.sh while the plan is active. The offline reviewer that shipped in 0.1.11 is no longer in this package.

Offers:

- A clean scan and a finished repair can end with one line about Caelo Guard. It is the same for every project and says nothing about what paid checks would find. `caelo prompts off` hides it.
- If you answer the sign-in question with Enter, Caelo waits a week before it asks again.
- Offers no longer appear in CI logs.

Guard:

- The job log lists every finding of the paid checks with its file, line and fix, also the ones that were there before. In CI, unless GitHub says that the repository is private, it gives only the rule, because anyone can read a public job log.
- The fix prompt for such a finding no longer tells you to confirm the repair with the free scan, which does not run that check.
- A gate for the database category now counts the paid check for Supabase views and functions.

Scans:

- Caelo reads a code file that contains a NUL byte. It used to skip such a file without saying so, although Node and Python still run it.
- Turning a token's signature check off (`"verify_signature": False`) no longer counts as a signed webhook.
- A plain size limit, such as `express.json({ limit: "1mb" })` or `bodyParser.json({ limit: "1mb" })`, no longer counts as a rate limit.
- A Google key that loads a map is now reported in most cases when the same file also hands it to Gemini. The report also says what to do with a Google key that only loads Google Maps.
- Caelo reads `.gitignore` and the list of tracked files more like Git does. It used to miss a tracked `.env` file in a repository with SHA-256 hashes. It also missed a `.env` file that Git does not ignore because the rule starts with a space. Names in other letter case now match as they do in Git.
- Several kinds of generated or hostile files close to 1.5 MB took minutes to read. They now take seconds.
- A file that is too large to read is named. A log or a data file such as `.csv` or `.json` that Git ignores is only mentioned, and the scan still gets a score. A large code or SQL file always leaves the scan incomplete.
- A folder with nothing to read says so.
- The report names more of what the free scan does not check, and says that you must replace a leaked key yourself.
- A finding from a check that is off by default is marked `[experimental]`. A misspelled name in `CAELO_CANDIDATE_RULES` is reported.

Commands:

- `caelo help` prints the help. A wrong option gets a short answer.
- Started with `npx`, Caelo suggests commands that start with `npx caelo`, so you can paste them. They name your folder or say where to run them, and a folder's name can no longer run code in your terminal.
- A repair preview shows the price of Quick Fix before the link. Applying a plan without an activation code says what is missing.
- Guard commands say what Guard costs and where to get it when they need a plan.
- `caelo account` names the plan that was refunded or ended, and says when a payment is not confirmed yet.
- Repairs, Passports and Guard's scheduled checks work when your home folder is a link or has a short Windows name. Caelo used to refuse its private folder there. If that happened to you, first delete the empty folder it left behind.
- `caelo connect` accepts `claude-code`, `vs-code` and `gemini-cli`.

## 0.1.11

Guard:

- Guard no longer looks like it passed when it checked nothing. The job now turns red and the summary says why: the plan ended, the token is wrong, the repository was renamed, caelo.sh could not be reached, or there was nothing to compare.
- If you copied the Guard workflow before 0.1.11, copy it again from the setup page. The old one stays green.
- `caelo account` and `caelo guard` recognize a Caelo Pocket subscription.

Quick Fix:

- A new finding no longer blocks the repairs you already bought. Caelo applies those and names what it left out.
- Caelo says when a purchase was refunded.
- When a repair is rolled back, Caelo says that the purchase is still good and what to do next.

Scans:

- Every report now lists what the free scan did not check. A clean result is not proof that an app is safe.
- The free scan reports short private keys (EC P-256 and Ed25519). It used to skip them as examples.
- Large binary files no longer make a scan incomplete. The paid checks read lockfiles up to 20 MB.

Pocket:

- `caelo pocket` reviews existing release evidence for one commit offline. Reports that list problems without naming a commit need review and show their counts.
- Old scans, extra outcomes, unread fields and settings from two repositories cannot pass.

## 0.1.10

- Quick Fix can search older saved previews for a purchase. If you stop the search, the CLI explains how to retrieve your activation code before paying again.
- If the original plan is missing or has expired, the CLI directs you to the original folder, computer and support contact. A partial repair explains how to review the remaining changes under the same purchase.
- Guard understands explicit daily and monthly spending windows when drafting a policy. Check that the supplied export covers the requested window.

## 0.1.9

- Run `caelo connect --help` to choose a local MCP settings format. Caelo prints settings for review without editing your client or approving any tools.
- Terminal login requires an interactive session and shows the code expiry. Guard setup stays in the signed-in browser. Account checks show confirmed repository capacity and keep Quick Fix orders visible when Guard cannot be confirmed.
- Repair previews explain how to recover a purchase and cancel safely. Noninteractive repairs accept grants through standard input without waiting silently for a keyboard.

## 0.1.8

- Guard strict CI returns incomplete coverage when credentials are missing, the subscription is inactive or the account service cannot be reached.
- `caelo guard watch` checks approved revenue, AI cost, journey, performance, configuration, backup, dependency, migration, code review and incident evidence on a trusted runner. Missing inputs remain visible as incomplete coverage.
- Guard signs local results, verifies receipt history and checks coverage through a separate heartbeat. Recovery alerts retry after rejected delivery, and `caelo guard weekly --send` sends a summary to an approved notification destination.
- Dependency inventory accepts exact installed prerelease versions and package aliases while preserving complete lockfile coverage and explicit package identity.
- The `guard_policy` MCP tool drafts monitoring settings from plain English for review. It activates no checks. The desktop bundle contains five local tools, is named Caelo and credits Irth Labs.
- Guard operation requires a confirmed subscription, trusted scheduling and supplied exports. Repair proposals and Quick Fix application still require review and the applicable signed grant.
- Run `caelo --fix` in a project folder to review and approve all supported repairs together. Scripts can approve the specific preview with `--apply --all <id>`. Applying requires a valid Quick Fix grant. Scans, previews and undo remain free.

## 0.1.7

- Passport exports include just the latest observation by default. Use `--full-history` to share an entire timeline. Output permissions are checked before the signed record is written.
- Local Passport records with signature verification, private review decisions and recurrence, history export, monthly summaries and opt-in local comparisons.
- Optional repair and undo receipts. Guard supports review ownership and local comparison evidence. Incomplete comparisons withhold new-finding counts.
- `passport_summary` adds an unsigned aggregate scan to MCP. `caelo connect` prints local stdio settings for common clients.

- `caelo guard ci` runs Caelo Guard in your own GitHub Actions: it lists findings that are new since the pull request base or the previous push, with a fix prompt for each, in the job summary and a pull request comment, sends Slack or HTTPS alerts with counts only, and can fail on a new critical finding. Without an active Guard subscription it prints the normal local results. See docs/guard-ci.md.

- `caelo --fix <path>` previews repairs as numbered changes, exposed keys first, and lists the steps that stay with you. It shows only the changed lines, with values masked. It changes nothing in the project. `--apply` (all or nothing, checked by a rescan) and `--undo` (with `--keep-edits` when you edited a file since) apply a plan after one Quick Fix purchase. A grant covers every change of the plan it was bought for, over several applies, and a signed-in terminal fetches it.
- Two read-only MCP tools: `plan_fixes` returns the same plan, and `verify_fixes` checks repairs made by you or your agent. It searches the whole project for each key that was found, and calls everything else no longer detected, with the reason why that is not proof.
- Prompt caching check (needs review): `ai-spend.no-prompt-cache` flags Anthropic calls that resend a growing conversation or tool loop, or a long fixed system prompt or tool list, when nothing in the project sets `cache_control` and the project is not on the Claude Agent SDK. The finding names what is overpaid, where to add `cache_control` (and when to use the 1 hour cache), and how to prove it with `usage.cache_read_input_tokens`.
- AI spend checks (needs review): `ai-spend.unauthenticated-route` flags a request handler that calls OpenAI, Anthropic or Gemini with the app's own key and checks no user; `ai-spend.no-rate-limit` and `ai-spend.no-usage-cap` flag projects with AI routes and no rate limiter or usage cap anywhere. Each finding states what leaks, the fix, and how to prove the fix against the provider's usage report.
- New check, off by default until it is measured: `browser.next-config-env` flags a secret-named or server-only key in the `env` block of `next.config`, which Next.js inlines into client code with or without a `NEXT_PUBLIC_` prefix. Turn it on with `CAELO_CANDIDATE_RULES=browser.next-config-env`.
- Optional sign-in: `caelo login`, `caelo account` and `caelo logout`. You approve the sign-in on caelo.sh, and the CLI never sees your password. Scans still need no account and send nothing.
- `caelo guard` opens Caelo Guard (US$249/month) for accounts with a confirmed subscription.
- In a signed-in terminal, `--apply-fix` fetches a Quick Fix you paid for, so there is nothing to paste.
- Interactive terminals may offer sign-in, or mention one relevant paid option, after the results. `caelo prompts off` stops this. `--json`, `--mcp`, CI and piped output are unchanged.
- Irth Labs services are quoted on request. The report no longer shows a price for them.

## 0.1.6

- Completed high-risk findings in CLI and MCP reports now link to the optional Irth Labs App Health Check. Free reports include local recheck guidance.
- A confirmed untracked secret-bearing .env can be previewed for an exact .gitignore edit. The optional US$19 Quick Fix authorizes that edit on the same computer and verifies it locally.

## 0.1.5

- A completed scan now keeps its score when the last directory entry exactly meets the entry limit. Scans with additional entries still report partial coverage.
- The MCP server resolves the project directory before enforcing its drive-root and home-directory restriction. Unavailable paths return a tool error.

## 0.1.4

- Clarifies Caelo as a local developer security scanner for AI-built products.
- Aligns package, MCP and client descriptions. Checks and findings are unchanged.

## 0.1.3

- File, directory, entry, elapsed-work and retained project-text budgets produce explicit partial coverage. Incomplete scans withhold the score, grade and badge invitation.
- JSON reports carry schema version 1, completion status and safe coverage-gap counts. Exit 2 also covers incomplete scans. Known MCPB, VSIX and TGZ archives are intentional exclusions.
- Secret masking reveals the character count without a secret-derived prefix or suffix.
- Repository discovery stops at the selected folder. Linked worktree metadata requires a verified pointer back to that folder.
- Pre-commit execution pins the reviewed release. Manual container builds use separate tags, and only a matching stable published release promotes latest. The container uses a digest-pinned Node 24 base.

Security fixes. A repository being scanned is untrusted input; before this release a crafted one could
stall Caelo or write its own text into the report. Upgrade if you run Caelo on code you did not write
(pull requests, CI, an AI agent's MCP tool).

- A `.gitignore` line with many `*` could make the scan hang (exponential regex backtracking). Ignore
  lines are now matched with a linear glob matcher.
- A file of repeated `eyJ` made the JWT check quadratic (20 s at 160 KB). The pattern is now linear.
- Four more inputs took minutes or did not finish, each from a single file under the 1.5 MB size limit:
  a `.sql` file of unclosed `/*` comments, a policy with a very long `to` role list, a Firebase rules
  file with thousands of `allow` lines, and any file with tens of thousands of findings (line numbers
  were counted from the top of the file for each one). All four are now linear.
- One file with about 125,000 findings ended the scan with `internal error: Maximum call stack size
  exceeded` (exit code 2) and no report. It is now scanned like any other file.
- Memory: Caelo kept the text of every file until the end of the scan (about 1 GB for 700 files of
  1.4 MB). It now keeps only env and SQL files, which the project-level checks need, so memory follows
  the largest file instead of the size of the folder.
- Env checks now respect anchored and nested ignore rules and ignored folders. A copied worktree
  whose git directory is missing is reported with cautious wording. Oversized ignore files and
  excessive rule comparisons are bounded rather than allowing a scan to stall.
- File paths, matched lines and the `ref` inside a Supabase JWT were printed as they were, so a crafted
  repository could add lines such as "No findings" to the report or send escape codes to the terminal.
  Control, bidirectional and zero-width characters are now shown as visible escapes in every output mode.
- MCP: the tool result begins with a notice that paths and values are data, not instructions. The tool
  refuses a drive root or a home folder.
- `package.json` now has `repository`, `bugs` and `author`.

## 0.1.2

Fewer false positives, git-aware env checks, `--json`, honest output.
