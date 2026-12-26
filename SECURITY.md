# Security policy

Caelo is a security tool that runs on your machine and reads your source code, so a flaw in Caelo
matters. Please report one privately.

## Reporting a vulnerability

Email **arthi@irthlabs.com**, or use GitHub's "Report a vulnerability" button on this repository
(Security > Advisories). Please do not open a public issue for a security problem. We acknowledge
within 48 hours and aim to ship a fix or share a plan within 30 days. Good-faith research is welcome.

Supported version: the latest release on npm.

## What Caelo promises, and how to check it

| Promise | How it is kept |
|---|---|
| Free scans read project files locally | Project content is treated as data. When an eligible finding is present, Caelo invokes installed Git with fixed read-only commands to verify repository, tracking and ignore state. It never executes project code. |
| Free scans run locally | Scans, `--json` and the local MCP tools do not send project files to a service. Account commands and signed-in paid repair requests contact `caelo.sh`. Guard runners can also make explicitly configured journey checks and send configured alerts. Review the Guard guides before enabling a runner. |
| Never handles your password | Sign-in happens on caelo.sh. The CLI receives a 30-day token, stored in your user config folder with owner-only access |
| Detected secret values are masked | Matched values are masked at detection before they reach the text report, `--json` or MCP tool result. Tests assert the matched raw values are absent. Pattern matching cannot identify every possible secret. |
| Git inspection uses fixed commands | Local checks may invoke installed Git with fixed arguments to verify repository, tracking and ignore state. Project text is treated as data. Caelo does not execute application code during a scan. |
| Small, auditable package | The npm tarball contains `bin/`, `lib/`, the documented Guard guides and helpers under `docs/`, `README.md`, `LICENSE` and `package.json`. CI enforces the package allowlist. |

## In scope

Anything that breaks a promise above: a scanned repository that makes Caelo read outside the target
folder, execute something, hang (for example a regular expression that backtracks badly), print an
unmasked secret, or pass repository-controlled text to an AI agent in a way that could steer it.

False positives and false negatives are bugs, not vulnerabilities: please open a normal issue.

## Paid repairs

Quick Fix needs an explicit preview and an activation code (an Ed25519-signed grant) for that one plan. The plan stays in a private folder on
your computer. The code authorizes only the edits recorded in that plan, in the project folder it was made for. Before
writing, Caelo checks that the files are unchanged and saves the originals. After writing, it rescans, and it puts every
file back when the check fails. `caelo undo` is free.

The MCP server scans, plans and verifies. It never writes to a project. Payment and account management happen on the
website in your browser, and the server decides what an account has paid for.

Quick Fix and Guard include attack checks that are not in the npm package. For a signed-in buyer, Caelo downloads them
from caelo.sh, checks a signature and a hash for each file every time, and refuses to run anything that does not match.
