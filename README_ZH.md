[English](./README.md) | [简体中文](./README_ZH.md) | [日本語](./README_JA.md) | [한국어](./README_KO.md) | [Español](./README_ES.md)

# Caelo

[![npm version](https://img.shields.io/npm/v/caelo)](https://www.npmjs.com/package/caelo)
[![license](https://img.shields.io/npm/l/caelo)](LICENSE)
[![node](https://img.shields.io/node/v/caelo)](https://nodejs.org)

**面向 AI 编写的软件的确定性安全工程：静态分析、可撤销的代码修复、持续的回归与支出监控，以及带签名的发布验证。**

## 概述

在 AI 编写的软件中，代价高昂的故障大多能顺利编译、通过类型检查，而且从不抛出错误。成本计算漏掉了乘数（`tokens ?? 0 * price`），智能体路由在没有超时或速率限制的情况下运行，某个 Supabase 表或视图绕过了行级安全（RLS），已取消的账号仍保有访问权限，或者供应商账单与应用记录的数据对不上。没有任何东西崩溃，每一次调用都被允许。

Caelo（由 [Irth Labs](https://www.irthlabs.com) 开发）是一个本地优先的 CLI 和 stdio MCP 服务器，在代码库的整个生命周期中检查、修复、监控并验证这些故障模式：

- **静态代码与配置分析：** 使用固定模式和小型状态机，在本地扫描源代码、SQL 迁移和 `.env` 文件。可发现 AI 成本计算错误、缺少模型超时和速率限制、缺少提示缓存、暴露的凭据、未被忽略的 `.env` 文件，以及缺少 Supabase RLS。Guard 和 Pocket（付费方案）还会查找跳过访问规则的 Supabase 视图/函数，以及非恒定时间的密钥比较。只把文件当作数据读取，直接解析 `.git/index`，绝不执行目标代码，绝不上传源代码，也不使用 LLM 来判断发现项。
- **先审查、可撤销的代码修复：** 在改动磁盘文件之前生成已脱敏的行级 diff（`caelo fix`）；以原子方式应用已批准的修改并自动重新扫描，如果某个发现项仍然存在或出现新的发现项，则自动回滚；支持用一条命令还原（`caelo undo`）。预览和撤销免费；应用修复计划需要购买 Quick Fix。
- **持续 CI 门禁与生产监控（Guard 方案）：** 对 pull request 进行 base 与 head 对比（`caelo guard ci`），按严重级别和类别拦截已确认的新增回归；并运行由运维方自行托管的生产检查（`caelo guard watch`、`spend`、`weekly`、`heartbeat`），涵盖计费与访问权限对账、供应商与应用之间请求级的 AI 支出审计、合成用户旅程、配置漂移、备份恢复演练、依赖安全公告、破坏性 SQL 迁移，以及 Ed25519 签名的运行链。
- **带签名的发布记录与绑定到提交的发布审查：** 生成 Ed25519 签名的本地发布历史（`caelo passport`），并固定 SHA-256 指纹；运行绑定到具体提交的发布审查，在执行静态检查的同时检查 GitHub 仓库/分支保护（`caelo pocket release`，Pocket 方案），以文本、JSON 或可打印的 HTML 准确列出哪些通过、哪些失败、哪些仍需证据。

## 快速开始

```bash
npx caelo .
```

在项目目录中运行此命令（点号表示扫描当前目录；要扫描其他目录，请传入 `./my-app`）。本地扫描在 Node.js 18+ 上离线运行，无需账号，并会在报告中隐藏匹配到的密钥。采用 MIT 许可证。

https://github.com/user-attachments/assets/41ed00a5-6dba-40e6-9113-26d0bbb467ab

[功能](#功能一览) | [完整示例](#一个看似完工的路由里的三个-bug) | [判断方式](#它如何判断) | [实测准确率](#在它从未见过的项目上的实测) | [检查项](#检查内容) | [添加到你的 AI 工具](#将-caelo-添加到你的-ai-工具) | [参与贡献](./CONTRIBUTING.md)

## 功能一览

| 功能 | 方案 | 命令 / 接口 | 验证内容 |
| --- | --- | --- | --- |
| 静态代码与配置分析 | 免费 | `caelo <path>`、`--json`、`--mcp` | 成本计算（`accounting.*`），缺少超时/速率限制/提示缓存，暴露的凭据和 `.env` 文件，Supabase RLS。Guard 和 Pocket 增加对跳过访问规则的视图/函数和非时序安全的密钥校验的检查 |
| 脱敏、可撤销的修复 | 预览和撤销免费，应用需要 Quick Fix | `caelo fix`、`caelo undo` | 脱敏 diff 预览，将修改分为安全与需审查两类，原子应用 + 重新扫描，存在残留/新增发现项或覆盖不完整时自动回滚，一条命令撤销 |
| Pull request 回归门禁 | Guard | `caelo guard ci --base` | 对比 base 与 head 的扫描，按类别（`credentials`、`database`、`ai`、`other`）分离出已确认的新增回归，严重级别门禁（`--fail-on-new`、`--fail-on-new-critical`），仅含计数的 Slack/HTTPS 告警 |
| 生产监控与支出审计 | Guard | `caelo guard watch`、`spend`、`weekly`、`heartbeat`、`verify` | 收入与访问权限对账，供应商与应用的 AI 支出对比（`provider.jsonl` 与 `app.jsonl`），合成用户旅程，配置基线漂移，备份恢复演练，依赖安全公告，破坏性迁移，带签名的运行回执 |
| 带签名的发布记录与审查 | 记录免费，发布审查需要 Pocket | `caelo passport`、`caelo pocket release` | Ed25519 签名的本地发布历史，并固定 SHA-256 指纹；绑定到提交的发布审查，涵盖 GitHub 设置、免费和付费检查，以及明确标出通过/失败/未证实的证据报告 |

## 一个看似完工的路由里的三个 bug

这个智能体路由会检查用户是否已登录，把循环限制在 12 步以内，并记录每次调用的用量。它能通过严格模式的类型检查。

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

Caelo 报告了三个问题：

1. **存储的成本是实际值的 66,667 倍。** `??` 的优先级低于 `*`，所以成本那一行的含义是 `usage.output_tokens ?? (0 * USD_PER_OUTPUT_TOKEN)`，单价从未生效。一次 2,000 个 token 的回复会被记为 2,000 美元，而它的输出成本是 3 美分。代码不会报错，类型也正确。
2. **一次卡住的调用可能让请求挂起约 15 分钟。** Anthropic SDK 每次尝试允许十分钟，并会重试两次。在 Node 中，如果服务器一直没有响应，`fetch` 会在五分钟后放弃，因此三次尝试约需 15 分钟，除非你的托管平台先终止请求。如果 Caelo 看到超时设置、中止信号、较短的 `maxDuration` 或 Edge 运行时，就不会报告。
3. **登录不等于速率限制。** 每个请求可以换来 12 次模型调用，而单个用户能发送多少请求没有任何限制。限流器位于处理函数、处理函数导入的辅助函数或中间件中时算数；位于登录路由里的限流器不算。

<details>
<summary><b>这个应用的报告原文</b></summary>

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

完整的测试夹具位于 [`test/demo-app.js`](test/demo-app.js)；如果这里展示的代码或报告与 CLI 输出不一致，CI 就会失败。`[needs review]`（需要审查）标记的是已核实的模式，其风险取决于部署环境（例如上游网关的速率限制）。

## 它如何判断

匹配泄露的密钥是容易的部分。下面这些判断更难：

- **跨文件的支出限制：** 把每个路由与其导入的辅助函数和上游中间件关联起来。`lib/answer.ts` 中的模型调用会在导入它的路由处报告；未使用的辅助函数不会被标记。
- **SQL 迁移重放：** 按版本顺序读取 SQL 文件。由后续迁移启用、由 `format()` 循环启用，或由事件触发器覆盖新表时，行级安全都算已启用。已删除的表会被剔除。只有当浏览器代码带有 Supabase anon 密钥时，才会运行这项检查。
- **提示缓存阈值：** 先估算固定前缀的 token 数（系统提示词、工具列表、导入的常量），与目标模型的缓存下限进行比较，然后才会标记缺少 `cache_control`。
- **本地 JWT 解码：** 在本地解码 Supabase JWT，标记 `service_role` 密钥，同时忽略公开的 `anon` 密钥。
- **二进制 Git 索引解析：** 直接读取 `.git/index`（版本 2 至 4、SHA-1 和 SHA-256、链接工作树）。
- **针对恶意输入的加固：** 把每个被扫描的目录都视为不可信输入。不执行任何内容；每个文件的处理量有上限，并经过模糊测试；控制字符、零宽字符和双向字符会被转义，使文件名无法伪造报告行；存在无法读取的文件时，不给出评分，也不会以 `0` 退出。

## 在它从未见过的项目上的实测

2026 年 12 月 10 日，我们冻结了一个构建版本，并在 300 个公共仓库上对它进行盲测，没有任何规则是根据这些仓库编写的。通过标准事先设定：真实警告至少占 80%，95% Wilson 区间下限至少为 60%，且至少有 10 条已标注的警告（在不阅读扫描器源码的情况下独立审查，每条规则最多 40 条警告，每个仓库最多 5 条）。

| 检查 | 真实警告 | 95% 区间 |
| --- | --- | --- |
| `ai-reliability.no-timeout` | 33/40 | 68% 至 91% |
| `ai-spend.no-rate-limit` | 13/15 | 62% 至 96% |

两项都通过了。其他默认检查在该语料中触发次数太少，不足以证明（上面的 `??` 成本规则一次也没有触发；RLS 检查在较早的一轮中为 36/40，在下一轮中为 5/11）。未达标的规则默认保持关闭。这些数字描述的是那个冻结的构建版本，而不是你安装的版本。

## 检查内容

### 默认规则

| 检查 | 规则 ID | 严重级别 |
| --- | --- | --- |
| AI 成本跟踪：回退值吞掉了算术运算（`tokens ?? 0 * price`） | `accounting.fallback-swallows-math` | 中 |
| AI 可靠性：在面向用户的路径上，OpenAI、Anthropic 或 Gemini 客户端/调用没有超时设置 | `ai-reliability.no-timeout` | 中（`needs review`） |
| AI 支出：没有速率限制的 AI 路由（包括未经身份验证的端点） | `ai-spend.no-rate-limit` | 中（`needs review`） |
| AI 支出：没有 `cache_control` 的 Anthropic 对话或工具循环 | `ai-spend.no-prompt-cache` | 中（`needs review`） |
| 没有任何迁移启用 RLS 的 Supabase 表（当浏览器代码使用 Supabase 时） | `supabase.rls-not-enabled` | 高（`needs review`） |
| 源代码中的 Supabase `service_role` JWT 或 `sb_secret_` 密钥 | `secrets.supabase-service-role`、`secrets.supabase-secret` | 严重 |
| 应用可读取的文件中的供应商凭据（Stripe live、OpenAI、Anthropic、AWS、GitHub、SendGrid、Slack、Google、私钥块） | `secrets.*` | 严重 / 高 |
| 被 Git 跟踪或在工作树中未被忽略的 `.env` 文件 | `env.committed`、`env.not-ignored` | 高 |

### 需手动启用的候选规则（`CAELO_CANDIDATE_RULES`）

盲测精确率未达标或样本数太少的规则默认关闭：

| 检查 | 规则 ID | 最近一次盲测 |
| --- | --- | --- |
| 仅限服务端的密钥使用了对浏览器公开的前缀 | `browser.public-secret-name` | 7/16 |
| `next.config` 的 `env` 中以机密命名或仅限服务端的键 | `browser.next-config-env` | 新增（未测量） |
| 无条件的 Firestore、Storage 或 Realtime Database 规则（`allow write: if true`） | `firebase.open-rule` | 6/15 |
| 使用应用密钥调用模型但没有会话身份验证的路由 | `ai-spend.unauthenticated-route` | 6/12 |
| 条件为字面量 `true` 的 Postgres RLS 策略 | `supabase.permissive-policy`、`supabase.public-read-policy` | 2/8、1/4 |
| 缺少按用户设置的额度、配额或用量上限 | `ai-spend.no-usage-cap` | 5/5（样本太少，不足以证明） |

其他需手动启用的规则族涵盖不安全的 AI 输出（`ai-output`）、提示词与隐私（`ai-prompt`、`ai-privacy`）、智能体与检索（`ai-agent`、`ai-rag`）、MCP 服务器（`mcp`）、CORS（`cors`）、跨用户访问（`idor`、`access`）、成本核算（`accounting`）和评测打分（`evals`）。通过 `CAELO_CANDIDATE_RULES` 启用（以逗号分隔的规则 ID、`firebase` 这样的规则族名称，或用 `1` 表示全部）；发现项会带有 `[experimental]` 标签。

**评分：** 从 100 分开始，每个严重发现项扣 25 分，每个高级别发现项扣 12 分，每个中级别发现项扣 5 分，每个低级别发现项扣 2 分（`90+` Solid（稳固），`70+` Needs work（需要改进），`40+` At risk（有风险），`<40` Critical（严重））。

### 有意不标记的情况与如实说明的限制

- **按设计忽略：** 公开密钥（`anon`、`sb_publishable_`、Stripe 可发布密钥、Firebase Web 配置、PostHog、Sentry、Google Maps/YouTube/reCAPTCHA/JSX `apiKey`），所在文件带有 webhook 签名验证的 AI 路由，被 git 忽略的本地 `.env` 文件，占位符（`sk_live_xxxxxxxx`）和默认的 `supabase start` 密钥，`.md`/`.txt` 中仅在文字叙述里提到的内容，以及被后续编号迁移改写的 SQL 策略。
- **限制：** 静态模式无法证明运行时的身份验证或业务逻辑；仅在控制台中切换的 Supabase RLS 设置在本地不可见；扫描读取的是工作树（而非 Git 历史）；不跟踪后续停用 RLS 的情况，也不跟踪重建表/触发器顺序的边缘情况；提到超时/速率限制的注释，或相隔两层导入的模型调用，都可能掩盖发现项；拆分/稀疏的 Git 索引会退回到使用 `.gitignore`；跳过 `node_modules`、`.git`、构建输出、`vendor`、虚拟环境、锁文件、二进制文件、符号链接和超过 1.5 MB 的文件；扫描上限为 20,000 个文件、16 MB 文本或 30 秒，并会明确报告覆盖缺口。

## 将 Caelo 添加到你的 AI 工具

只需点击一次或运行一行命令，然后让你的助手 *“用 Caelo 扫描这个项目”*。

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Caelo-0098FF?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_Caelo-24bfa5?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Add to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](https://lmstudio.ai/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=caelo&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22caelo%22%2C%22--mcp%22%5D%7D)
[![Install in Goose](https://goose-docs.ai/img/extension-install-dark.svg)](https://goose-docs.ai/extension?cmd=npx&arg=-y&arg=caelo&arg=--mcp&id=caelo&name=Caelo&description=Free%20local%20security%20scanner)

| 工具 | 安装 |
| --- | --- |
| Claude Code | 先运行 `claude plugin marketplace add irthlabs/caelo`，再运行 `claude plugin install caelo@caelo` |
| Codex | 先运行 `codex plugin marketplace add irthlabs/caelo`，再运行 `codex plugin add caelo@caelo` |
| Copilot CLI | 先运行 `copilot plugin marketplace add irthlabs/caelo`，再运行 `copilot plugin install caelo@caelo` |
| Gemini CLI | `gemini extensions install https://github.com/irthlabs/caelo` |
| Claude Desktop | 在设置（Settings）的扩展（Extensions）中打开 [`caelo.mcpb`](desktop-extension/caelo.mcpb) |
| Claude Code 技能 | 将 [`claude-code-skill/caelo`](claude-code-skill/caelo) 复制到 `~/.claude/skills/` |
| 其他所有工具 | 通过 stdio 使用 `npx -y caelo --mcp`（[20+ 种工具的设置](docs/install.md)，或 `caelo connect <client>`） |

[![Caelo MCP server score on Glama](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo/badges/score.svg)](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo)

**只读 MCP 工具（`caelo --mcp`）：**
- `roast_project`：扫描目录并返回完整报告。
- `plan_fixes`：返回带编号、值已脱敏的修复步骤，供编辑器智能体使用。
- `verify_fixes`：在修改后重新扫描（包括在构建目录中查找先前的密钥），并报告已清除、仍存在、不确定和新增的发现项。
- `passport_summary`：返回一次全新扫描的汇总计数，不访问私钥或历史记录。
- `guard_policy`：根据日常英语描述起草 `policy.json` 提案，供人工审查（不会激活任何定时计划或网络目标）。

| 任务 | 本地 CLI | MCP 服务器 |
| --- | --- | --- |
| 开始扫描 | 运行 `npx caelo .` | 在编辑器中批准扫描 |
| 项目访问范围 | 所选目录 | 服务器可访问的目录 |
| 输出 | 纯文本报告或 JSON | 返回给编辑器的工具结果 |
| CI | 有文档说明的退出码 | 批处理任务请使用 CLI |

## 修复、CI 门禁、生产监控与发布记录

### 先审查、可撤销的代码修复

```bash
caelo fix                  # preview masked diffs, then approve once (applying needs Quick Fix)
caelo undo                 # restore files from the last applied repair
npx caelo --fix .          # read-only diff preview; modifies nothing
```

应用修复时作为一个事务执行：Caelo 会确认文件自预览以来没有变化，保存原始文件，写入修改，然后重新扫描。如果目标发现项仍然存在、出现新的发现项或覆盖不完整，所有文件都会自动回滚。源代码中暴露的密钥绝不会被自动移动（请先在供应商处轮换密钥）。参见 [docs/repairs.md](docs/repairs.md)。

### Pull request 门禁与生产监控（Guard 方案）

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

- **CI 门禁（[docs/guard-ci.md](docs/guard-ci.md)）：** 比较 base 与 head 的检出内容，按类别（`credentials`、`database`、`ai`、`other`）分离出已确认的新增回归，执行 `--fail-on-new` / `--fail-on-new-critical`（覆盖不完整时以 `2` 退出），并发送仅含计数的 Slack/HTTPS 告警。
- **生产监控（[docs/guard-watch.md](docs/guard-watch.md)）：** 将计费事件与访问权限进行对账，审计供应商与应用的 AI 支出 JSONL 导出文件，运行合成用户旅程和性能检查，检测环境基线漂移，测试隔离的备份恢复，检查依赖安全公告和破坏性 SQL 迁移，将事故与部署关联起来，并使用 Ed25519 对哈希链式回执签名。

**基础 CI 与 pre-commit：**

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

### 带签名的本地发布记录

```bash
caelo passport ./app --project "Example Shop" --release v1 --out ./v1.json
caelo passport verify ./v1.json --fingerprint <trusted-sha256-hex>
caelo passport export ./app --full-history --out ./history.json
```

Passport 会创建 Ed25519 签名的本地发布记录，其中包含汇总计数，并可选择附上修复、CI 或成本证据，同时不会让私有路径、源代码和签名密钥经网络传出（参见 [docs/passport.md](docs/passport.md)）。

## Caelo Pocket

对于提交级别的发布签核，`caelo pocket release` 会检查仓库的 GitHub 设置，用免费检查和付费检查扫描已检出的提交，并以文本、JSON 或可打印的 HTML 输出哪些通过、哪些失败、哪些仍需证据（[示例报告](https://caelo.sh/reports/pocket-example)）。付费检查会查找跳过访问规则的 Supabase 视图和函数，以及会让攻击者通过计时猜出密钥的密钥比较方式。它不会测试正在运行的应用，审查通过也不能证明应用是安全的。

```sh
# Optional manual summary skill (instructions only; keep raw reports and secrets out of chat)
npx skills@1.12.2 add https://github.com/irthlabs/caelo/tree/master/plugins/caelo/skills/pocket --copy --no-telemetry
```

## CLI 参考、安装与退出码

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

退出码：`0` 表示已完成且没有严重发现项，`1` 表示有严重发现项或触发了策略审查，`2` 表示覆盖不完整或出错，`64` 表示用法错误。输出为纯文本，不含 ANSI 颜色代码。要扫描与子命令同名的目录（例如 `account`、`guard`、`passport`、`fix`、`undo`），请加上 `./` 前缀（例如 `caelo ./account`）。

## 实现方式

- `lib/scan.js` 遍历目录，按文件收集事实，并在读取所有文件后将它们关联起来。规则位于 `lib/rules.js`（密钥、SQL、AI 支出）、`lib/accounting.js`（token/成本计算）、`lib/access-rules.js`、`lib/candidate-rules.js` 和 `lib/recall-rules.js`。`lib/git.js` 解析 `.git/index`；`lib/report.js` 负责格式化输出。以上模块都不会打开网络套接字。
- `lib/account-api.js` 处理可选的登录、带签名模块的下载，以及已配置的 Guard 告警。本地扫描和 MCP 工具不发起任何网络调用。
- `@modelcontextprotocol/sdk` 是唯一的运行时依赖，仅在使用 `--mcp` 时加载。
- 运行 `npm test`：每条规则都包含正例和反例以及恶意输入的耗时上限，另有一次自扫描，验证 Caelo 在自己的仓库上报告零个发现项。

## 成本检查的由来

大多数 token 计数和打分规则（`accounting`、`evals`）源自真实的 bug，这些 bug 由 Caelo 的作者向上游报告，修复已合并到上游：

- token 总数漏算缓存输入：[Pipecat](https://github.com/pipecat-ai/pipecat/pull/5163)、[LiveKit Agents](https://github.com/livekit/agents/pull/6663)、[Haystack](https://github.com/deepset-ai/haystack-core-integrations/pull/3717)、[mcp-use](https://github.com/mcp-use/mcp-use/pull/2127)
- 缓存 token 被重复计算：[OGX](https://github.com/ogx-ai/ogx/pull/6415)
- 没有测量任何内容却把分数报告为 `0.0`：[Inspect Evals](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2230)、[CyberSecEval 4](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2179)、[TruLens](https://github.com/truera/trulens/pull/2738)

这些检查大多默认保持关闭，直到通过语料盲测。上述项目并未为 Caelo 背书。

## 谁在开发 Caelo

Caelo 是一个采用 MIT 许可证的项目，由从事网络安全研究与工程的 [Irth Labs](https://www.irthlabs.com) 开发。

**同一个漏洞，应该只需要被发现一次。**

Irth Labs 还提供人工安全审查和修复服务（[申请 App Health Check](https://www.irthlabs.com/start?service=app-health-check)；打开该链接不会发送任何报告、路径或发现项，该链接也绝不会出现在 `--json` 或 CI 输出中）。

对 Git 的感知仅限于所选的扫描目录之内（根目录的 `.git` 文件可能指向该目录之外的链接工作树元数据；当可以进行修复时，Caelo 还会用固定的只读命令运行已安装的 Git，以核实忽略状态）。不完整的扫描会保留发现项，报告覆盖缺口，省略评分/等级，并以 `2` 退出，除非有严重发现项要求以 `1` 退出。

## 展示徽章

[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)

```md
[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)
```

该徽章表示运行过一次扫描，它不是证书。如果 Caelo 帮你发现了 bug，欢迎 [为仓库点星](https://github.com/irthlabs/caelo)，或按照 [CONTRIBUTING.md](./CONTRIBUTING.md) 提交 issue / PR。

<details>
<summary>账号、可选的托管功能与方案条款</summary>

扫描永远不需要账号。无论是否登录，你都会先在本地看到完整结果。

| 方案 | 价格 | 包含内容 |
| --- | --- | --- |
| Free | 免费 | 不限次数的本地扫描、完整结果和修复建议、JSON 输出、MCP 服务器 |
| Quick Fix | 每个修复计划 US$39（税前） | 针对一个仓库的一个 `caelo fix` 修复计划中所有已批准的修改，在你的机器上应用并检查。每增加一个修复计划需支付 US$39。 |
| Caelo Guard | US$249/月（税前） | 一个 GitHub 仓库。CI 检查、发布规则、修复提示词、Slack 和 HTTPS 告警，以及本地 AI 支出对比。 |
| Caelo Pocket | US$999/月（税前） | 适用于最多五个 GitHub 仓库的 Guard，外加发布审查 `caelo pocket release`。如需从 Guard 转换过来，请在付款前发送邮件至 arthi@caelo.sh。 |

**Caelo Pocket** 的价格为 **税前 US$999/月**，包含适用于最多五个仓库的 Guard。发布工具属于付费方案的一部分，不在本软件包或本仓库中。方案有效期间，Caelo 会从 caelo.sh 下载这些工具，并在运行前检查其签名。你的代码和 GitHub 令牌不会发送到 caelo.sh。[查看方案是否可用](https://caelo.sh/pocket)。

`npx caelo login` 会显示一个一次性代码，请在 <https://caelo.sh/account> 的 **Sign in a terminal** 下批准（有效期 30 天的哈希令牌，以仅所有者可访问的方式存储在 `%LOCALAPPDATA%\caelo\account` 或 `~/.config/caelo/account`；CLI 绝不会看到你的密码）。运行 `caelo prompts off` 或设置 `CAELO_NO_PROMPTS=1` 可关闭终端中的交互式提示。

</details>

## 许可证

MIT 许可证，详见 [LICENSE](LICENSE)。
