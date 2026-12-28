[English](./README.md) | [简体中文](./README_ZH.md) | [日本語](./README_JA.md) | [한국어](./README_KO.md) | [Español](./README_ES.md)

# Caelo

[![npm version](https://img.shields.io/npm/v/caelo)](https://www.npmjs.com/package/caelo)
[![license](https://img.shields.io/npm/l/caelo)](LICENSE)
[![node](https://img.shields.io/node/v/caelo)](https://nodejs.org)

**AI が書いたソフトウェアのための決定論的なセキュリティエンジニアリング。静的解析、元に戻せるコード修正、リグレッションと支出の継続的な監視、署名付きのリリース検証を行います。**

## 概要

AI が書いたソフトウェアで高くつく不具合の大半は、問題なくコンパイルされ、型チェックを通り、エラーを一度も投げません。費用計算から乗数が抜け落ちる（`tokens ?? 0 * price`）、エージェントのルートがタイムアウトやレート制限なしで動く、Supabase のテーブルやビューが行レベルセキュリティを迂回する、解約済みのアカウントがアクセス権を持ち続ける、プロバイダーの請求額がアプリの記録と食い違う、といったものです。何もクラッシュしておらず、どの呼び出しも許可されていました。

Caelo（開発元: [Irth Labs](https://www.irthlabs.com)）は、ローカルファーストの CLI 兼 stdio MCP サーバーです。コードベースのライフサイクル全体にわたって、こうした不具合のパターンを検査、修正、監視、検証します。

- **コードと設定の静的解析:** ソース、SQL マイグレーション、`.env` ファイルを、固定パターンと小さなステートマシンを使ってローカルでスキャンします。AI の費用計算のバグ、モデル呼び出しのタイムアウトやレート制限の欠落、プロンプトキャッシュの欠落、露出した認証情報、ignore されていない `.env` ファイル、Supabase の RLS の欠落を検出します。Guard と Pocket（有料プラン）では、アクセスルールをスキップする Supabase のビューや関数と、定数時間で行われていない秘密情報の比較も探します。ファイルはあくまでデータとして読み取り、`.git/index` を直接解析します。対象のコードは決して実行せず、ソースは決してアップロードせず、検出結果の判定に LLM は使いません。
- **確認してから適用し、元に戻せるコード修正:** ディスクを変更する前に、値を伏せた行単位の差分を生成します（`caelo fix`）。承認された編集はアトミックに適用して自動で再スキャンし、検出項目が残っている場合や新しい検出項目が現れた場合は自動でロールバックします。コマンド一つで元に戻すこともできます（`caelo undo`）。プレビューと取り消しは無料です。修正計画の適用には Quick Fix の購入が必要です。
- **継続的な CI ゲートと本番監視（Guard プラン）:** プルリクエストのベースとヘッドを比較し（`caelo guard ci`）、確認された新しいリグレッションを重大度とカテゴリーに応じてブロックします。また、運用者自身がホストする本番チェック（`caelo guard watch`、`spend`、`weekly`、`heartbeat`）を実行します。対象は、請求とアクセス権の突き合わせ、プロバイダー側とアプリケーション側の AI 支出のリクエスト単位の監査、合成ユーザージャーニー、設定のドリフト、バックアップのリストア訓練、依存関係のアドバイザリー、破壊的な SQL マイグレーション、Ed25519 で署名された実行チェーンです。
- **署名付きのリリース記録と、コミットを固定したリリースレビュー:** SHA-256 フィンガープリントのピン留めを備えた、Ed25519 署名付きのローカルなリリース履歴を生成します（`caelo passport`）。また、コミットを固定したリリースレビューを実行し、静的チェックとあわせて GitHub のリポジトリとブランチの保護設定を調べます（`caelo pocket release`、Pocket プラン）。何が合格し、何が不合格で、何にまだ証拠が必要かを、テキスト、JSON、または印刷可能な HTML で正確に出力します。

## クイックスタート

```bash
npx caelo .
```

プロジェクトのフォルダーで実行します（ドットは現在のディレクトリをスキャンします。別のフォルダーを調べるには `./my-app` を渡してください）。ローカルスキャンは Node.js 18 以降で動作し、オフラインで実行され、アカウントは不要です。一致した秘密情報はレポート内で伏せられます。MIT ライセンスです。

https://github.com/user-attachments/assets/41ed00a5-6dba-40e6-9113-26d0bbb467ab

[機能](#機能一覧) | [実例](#完成しているように見えるルートにある三つのバグ) | [判定のしくみ](#判定のしくみ) | [測定した精度](#未見のプロジェクトでの測定) | [チェック項目](#チェック項目) | [AI ツールに追加](#ai-ツールに-caelo-を追加する) | [貢献する](./CONTRIBUTING.md)

## 機能一覧

| 機能 | プラン | コマンド / インターフェース | 検証内容 |
| --- | --- | --- | --- |
| コードと設定の静的解析 | 無料 | `caelo <path>`、`--json`、`--mcp` | 費用計算（`accounting.*`）、タイムアウト/レート制限/プロンプトキャッシュの欠落、露出した認証情報と `.env` ファイル、Supabase の RLS。Guard と Pocket では、アクセスルールをスキップするビューや関数と、タイミングセーフでない秘密情報の照合も対象になります |
| 値を伏せた、元に戻せる修正 | プレビューと取り消しは無料、適用には Quick Fix が必要 | `caelo fix`、`caelo undo` | 値を伏せた差分のプレビュー、安全な編集とレビューが必要な編集の区分、アトミックな適用と再スキャン、検出項目の残存、新しい検出項目、または不完全なカバレッジがある場合の自動ロールバック、コマンド一つでの取り消し |
| プルリクエストのリグレッションゲート | Guard | `caelo guard ci --base` | ベースとヘッドの比較スキャンによる、確認された新しいリグレッションのカテゴリー別（`credentials`、`database`、`ai`、`other`）の切り分け、重大度ゲート（`--fail-on-new`、`--fail-on-new-critical`）、件数のみの Slack/HTTPS アラート |
| 本番監視と支出監査 | Guard | `caelo guard watch`、`spend`、`weekly`、`heartbeat`、`verify` | 売上とアクセス権の突き合わせ、プロバイダー側とアプリ側の AI 支出の比較（`provider.jsonl` と `app.jsonl`）、合成ジャーニー、設定のベースラインからのドリフト、バックアップのリストア訓練、依存関係のアドバイザリー、破壊的なマイグレーション、署名付きの実行レシート |
| 署名付きのリリース記録とレビュー | 記録は無料、リリースレビューには Pocket が必要 | `caelo passport`、`caelo pocket release` | SHA-256 フィンガープリントのピン留めを備えた、Ed25519 署名付きのローカルなリリース履歴。GitHub の設定、無料と有料のチェックを確認し、合格/不合格/未証明を明示した証拠レポートを出す、コミットを固定したリリースレビュー |

## 完成しているように見えるルートにある三つのバグ

このエージェントのルートは、ユーザーがサインインしていることを確認し、ループを 12 ステップに制限し、各呼び出しの使用量を記録します。strict モードの型チェックも通ります。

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

Caelo は三つの問題を報告します。

1. **保存される費用が実際の 66,667 倍になっています。** `??` は `*` より優先順位が低いため、費用の行は `usage.output_tokens ?? (0 * USD_PER_OUTPUT_TOKEN)` という意味になり、単価は一度も適用されません。2,000 トークンの応答は 2,000 ドルとして保存されます。その出力の実際の費用は 3 セントでした。例外は投げられず、型も正しいままです。
2. **応答の止まった呼び出しが一つあるだけで、リクエストが約 15 分間止まることがあります。** Anthropic SDK は試行ごとに 10 分まで許容し、2 回再試行します。Node の `fetch` は応答のないサーバーを 5 分で打ち切るため、ホスティング環境が先にリクエストを終了しない限り、3 回の試行で約 15 分かかります。タイムアウト、abort シグナル、短い `maxDuration`、または Edge ランタイムを確認できた場合、Caelo は報告しません。
3. **サインインはレート制限ではありません。** 各リクエストで 12 回のモデル呼び出しが可能で、一人のユーザーが送るリクエスト数を制限するものがありません。レート制限は、ハンドラー内、ハンドラーがインポートするヘルパー内、またはミドルウェア内にあれば有効とみなします。ログインルート内のレート制限は有効とみなしません。

<details>
<summary><b>このアプリに対する実際のレポート</b></summary>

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

完全なフィクスチャは [`test/demo-app.js`](test/demo-app.js) にあります。ここに示したコードやレポートが CLI の出力と食い違うと、CI は失敗します。`[needs review]` は、パターンは確認済みで、そのリスクがデプロイ環境の状況（上流のゲートウェイでのレート制限など）に左右されるものを示します。

## 判定のしくみ

漏えいしたキーの照合は簡単な部分です。より難しいのは次の判定です。

- **ファイルをまたぐ支出の制限:** 各ルートを、インポートされたヘルパーおよび上流のミドルウェアと結び付けます。`lib/answer.ts` 内のモデル呼び出しは、それをインポートするルートの位置で報告します。使われていないヘルパーは報告しません。
- **SQL マイグレーションの再現:** SQL ファイルをバージョン順に読み取ります。後のマイグレーションで有効化される場合、`format()` のループで有効化される場合、またはイベントトリガーが新しいテーブルを対象とする場合は、行レベルセキュリティが有効とみなします。削除されたテーブルは除外します。このチェックは、ブラウザー側のコードに Supabase の anon キーが含まれる場合にのみ実行します。
- **プロンプトキャッシュのしきい値:** 固定プレフィックス（システムプロンプト、ツール一覧、インポートされた定数）のトークン数を見積もり、対象モデルのキャッシュ最小値と比べたうえで、`cache_control` の欠落を報告します。
- **JWT のローカルデコード:** Supabase の JWT をローカルでデコードし、`service_role` キーを報告する一方で、公開用の `anon` キーは無視します。
- **バイナリ形式の Git インデックスの解析:** `.git/index` を直接読み取ります（バージョン 2 から 4、SHA-1 と SHA-256、リンクされたワークツリー）。
- **悪意ある入力への耐性強化:** スキャンするディレクトリはすべて信頼できない入力として扱います。何も実行しません。ファイルごとの処理量には上限があり、ファズテスト済みです。制御文字、ゼロ幅文字、双方向（bidi）文字はエスケープするため、ファイル名でレポートの行を偽造することはできません。読み取れないファイルがある場合はスコアを表示せず、終了コード `0` にもなりません。

## 未見のプロジェクトでの測定

2026 年 12 月 10 日にビルドを凍結し、ルールの作成元になっていない公開リポジトリ 300 件でブラインド評価を行いました。合格基準は事前に定めました。妥当な警告が 80% 以上、95% Wilson 区間の下限が 60% 以上、ラベル付けした警告が 10 件以上です（スキャナーのソースを読まずに独立してレビューし、警告はルールごとに最大 40 件、リポジトリごとに最大 5 件）。

| チェック | 妥当な警告 | 95% 区間 |
| --- | --- | --- |
| `ai-reliability.no-timeout` | 40 件中 33 件 | 68% から 91% |
| `ai-spend.no-rate-limit` | 15 件中 13 件 | 62% から 96% |

どちらも合格しました。その他の既定のチェックは、このコーパスでの検出が少なすぎて証明できませんでした（上記の `??` の費用ルールは一度も検出がなく、RLS のチェックは以前の測定で 36/40、次の測定で 5/11 でした）。基準に達しなかったルールは既定で無効のままです。数値は凍結したそのビルドのものであり、インストールされるバージョンのものではありません。

## チェック項目

### 既定のルール

| チェック | ルール ID | 重大度 |
| --- | --- | --- |
| AI の費用記録: フォールバックが計算をのみ込む（`tokens ?? 0 * price`） | `accounting.fallback-swallows-math` | medium |
| AI の信頼性: ユーザー向けの経路にある、タイムアウトのない OpenAI、Anthropic、または Gemini のクライアント/呼び出し | `ai-reliability.no-timeout` | medium（`needs review`） |
| AI の支出: レート制限のない AI ルート（認証のないエンドポイントを含む） | `ai-spend.no-rate-limit` | medium（`needs review`） |
| AI の支出: `cache_control` のない Anthropic の会話ループまたはツールループ | `ai-spend.no-prompt-cache` | medium（`needs review`） |
| どのマイグレーションでも RLS が有効化されていない Supabase テーブル（ブラウザー側のコードが Supabase を使う場合） | `supabase.rls-not-enabled` | high（`needs review`） |
| ソース内の Supabase `service_role` JWT または `sb_secret_` キー | `secrets.supabase-service-role`、`secrets.supabase-secret` | critical |
| アプリから読み取れるファイル内のプロバイダー認証情報（Stripe の本番キー、OpenAI、Anthropic、AWS、GitHub、SendGrid、Slack、Google、秘密鍵ブロック） | `secrets.*` | critical / high |
| Git で追跡されている、またはワーキングツリーで ignore されていない `.env` ファイル | `env.committed`、`env.not-ignored` | high |

### 任意で有効にする候補ルール（`CAELO_CANDIDATE_RULES`）

ブラインドテストの適合率が基準を下回った場合や、サンプル数が少なすぎた場合は、既定で無効にしています。

| チェック | ルール ID | 最新のブラインドテスト |
| --- | --- | --- |
| ブラウザーに公開されるプレフィックスが付いたサーバー専用キー | `browser.public-secret-name` | 16 件中 7 件 |
| `next.config` の `env` にある、秘密情報を示す名前のキーまたはサーバー専用キー | `browser.next-config-env` | 新規（未測定） |
| 無条件の Firestore、Storage、または Realtime Database のルール（`allow write: if true`） | `firebase.open-rule` | 15 件中 6 件 |
| セッション認証なしでアプリのキーを使い、モデルを呼び出すルート | `ai-spend.unauthenticated-route` | 12 件中 6 件 |
| 条件がリテラルの `true` になっている Postgres の RLS ポリシー | `supabase.permissive-policy`、`supabase.public-read-policy` | 8 件中 2 件、4 件中 1 件 |
| ユーザーごとのクレジット、クォータ、または使用量上限の欠落 | `ai-spend.no-usage-cap` | 5 件中 5 件（少なすぎて証明できない） |

このほか、任意で有効にするルールファミリーが、安全でない AI 出力（`ai-output`）、プロンプトとプライバシー（`ai-prompt`、`ai-privacy`）、エージェントとリトリーバル（`ai-agent`、`ai-rag`）、MCP サーバー（`mcp`）、CORS（`cors`）、ユーザーをまたぐアクセス（`idor`、`access`）、費用の計上（`accounting`）、評価のスコアリング（`evals`）を対象とします。`CAELO_CANDIDATE_RULES` で有効にします（カンマ区切りのルール ID、`firebase` のようなファミリー名、またはすべてを有効にする `1`）。検出項目には `[experimental]` タグが付きます。

**スコア:** 100 点から始め、検出項目ごとに critical は 25 点、high は 12 点、medium は 5 点、low は 2 点を差し引きます（`90+` は Solid、`70+` は Needs work、`40+` は At risk、`<40` は Critical）。

### 意図的に報告しないものと、率直に示す限界

- **設計上無視するもの:** 公開キー（`anon`、`sb_publishable_`、Stripe の公開可能キー、Firebase の Web 設定、PostHog、Sentry、Google Maps/YouTube/reCAPTCHA/JSX の `apiKey`）、Webhook の署名検証があるファイル内の AI ルート、git で ignore されているローカルの `.env` ファイル、プレースホルダー（`sk_live_xxxxxxxx`）と `supabase start` の既定のキー、`.md`/`.txt` の文章中で言及されているだけのもの、後の番号のマイグレーションで書き換えられた SQL ポリシー。
- **限界:** 静的パターンでは、実行時の認証やビジネスロジックを証明できません。ダッシュボードだけで切り替えた Supabase の RLS は、ローカルからは見えません。スキャンはワーキングツリーを読み取ります（Git の履歴は読み取りません）。後から RLS が無効化される場合や、テーブルの再作成とトリガーの順序に関するエッジケースは追跡しません。タイムアウトやレート制限に言及するコメントがある場合や、モデル呼び出しが二つ先のインポートにある場合は、検出項目が隠れることがあります。分割またはスパースの Git インデックスでは `.gitignore` にフォールバックします。`node_modules`、`.git`、ビルド出力、`vendor`、virtualenv、ロックファイル、バイナリ、シンボリックリンク、1.5 MB を超えるファイルはスキップします。スキャンの上限は 20,000 ファイル、テキスト 16 MB、または 30 秒で、カバレッジの不足は明示的に報告します。

## AI ツールに Caelo を追加する

ワンクリックまたは一行で追加し、アシスタントに *「このプロジェクトを Caelo でスキャンして」* と頼んでください。

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Caelo-0098FF?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_Caelo-24bfa5?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Add to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](https://lmstudio.ai/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=caelo&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22caelo%22%2C%22--mcp%22%5D%7D)
[![Install in Goose](https://goose-docs.ai/img/extension-install-dark.svg)](https://goose-docs.ai/extension?cmd=npx&arg=-y&arg=caelo&arg=--mcp&id=caelo&name=Caelo&description=Free%20local%20security%20scanner)

| ツール | インストール方法 |
| --- | --- |
| Claude Code | `claude plugin marketplace add irthlabs/caelo`、続けて `claude plugin install caelo@caelo` |
| Codex | `codex plugin marketplace add irthlabs/caelo`、続けて `codex plugin add caelo@caelo` |
| Copilot CLI | `copilot plugin marketplace add irthlabs/caelo`、続けて `copilot plugin install caelo@caelo` |
| Gemini CLI | `gemini extensions install https://github.com/irthlabs/caelo` |
| Claude Desktop | 「設定」の「拡張機能」から [`caelo.mcpb`](desktop-extension/caelo.mcpb) を開く |
| Claude Code スキル | [`claude-code-skill/caelo`](claude-code-skill/caelo) を `~/.claude/skills/` にコピー |
| その他すべて | stdio 経由の `npx -y caelo --mcp`（[20 以上のツールの設定](docs/install.md)、または `caelo connect <client>`） |

[![Caelo MCP server score on Glama](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo/badges/score.svg)](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo)

**読み取り専用の MCP ツール（`caelo --mcp`）:**
- `roast_project`: フォルダーをスキャンし、完全なレポートを返します。
- `plan_fixes`: 番号付きで値を伏せた修正手順を、エディターのエージェント向けに返します。
- `verify_fixes`: 編集後に再スキャンし（以前のキーについてはビルドディレクトリも含む）、解消済み、未解消、不確実、新規の検出項目を報告します。
- `passport_summary`: 新たに実行したスキャンの集計件数を返します。秘密鍵や履歴にはアクセスしません。
- `guard_policy`: 平易な英語の文章から、人がレビューするための `policy.json` の案を作成します（スケジュールやネットワークの接続先は一切有効にしません）。

| タスク | ローカル CLI | MCP サーバー |
| --- | --- | --- |
| スキャンの開始 | `npx caelo .` を実行 | エディターでスキャンを承認 |
| プロジェクトへのアクセス | 選択したディレクトリ | サーバーが利用できるディレクトリ |
| 出力 | プレーンテキストのレポートまたは JSON | エディターに返されるツールの結果 |
| CI | 文書化された終了コード | バッチジョブには CLI を使用 |

## 修正、CI ゲート、本番監視、リリース記録

### 確認してから適用し、元に戻せるコード修正

```bash
caelo fix                  # preview masked diffs, then approve once (applying needs Quick Fix)
caelo undo                 # restore files from the last applied repair
npx caelo --fix .          # read-only diff preview; modifies nothing
```

適用は一つのトランザクションとして実行されます。Caelo は、プレビュー以降にファイルが変更されていないことを確認し、元のファイルを保存してから書き込み、再スキャンします。対象の検出項目が残っている場合、新しい検出項目が現れた場合、またはカバレッジが不完全な場合は、すべてのファイルが自動でロールバックされます。ソース内に露出したキーが自動で移動されることはありません（先にプロバイダー側でローテーションしてください）。[docs/repairs.md](docs/repairs.md) を参照してください。

### プルリクエストのゲートと本番監視（Guard プラン）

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

- **CI ゲート（[docs/guard-ci.md](docs/guard-ci.md)）:** ベースとヘッドのチェックアウトを比較して、確認された新しいリグレッションをカテゴリー別（`credentials`、`database`、`ai`、`other`）に切り分け、`--fail-on-new` / `--fail-on-new-critical` を適用し（カバレッジが不完全な場合は終了コード `2`）、件数のみの Slack/HTTPS アラートを送信します。
- **本番監視（[docs/guard-watch.md](docs/guard-watch.md)）:** 請求イベントとアクセス権を突き合わせ、プロバイダー側とアプリ側の AI 支出の JSONL エクスポートを監査し、合成ユーザージャーニーとパフォーマンスチェックを実行し、環境のベースラインからのドリフトを検出します。さらに、隔離した環境でバックアップのリストアをテストし、依存関係のアドバイザリーと破壊的な SQL マイグレーションを確認し、インシデントをデプロイと関連付け、ハッシュチェーンでつないだレシートに Ed25519 で署名します。

**基本的な CI と pre-commit:**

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

### 署名付きのローカルなリリース記録

```bash
caelo passport ./app --project "Example Shop" --release v1 --out ./v1.json
caelo passport verify ./v1.json --fingerprint <trusted-sha256-hex>
caelo passport export ./app --full-history --out ./history.json
```

パスポートは、集計件数と、任意で添付する修正、CI、または費用の証拠を含む、Ed25519 署名付きのローカルなリリース記録を作成します。非公開のパス、ソース、署名鍵はネットワークに送信しません（[docs/passport.md](docs/passport.md) を参照）。

## Caelo Pocket

コミット単位でのリリース承認のために、`caelo pocket release` はリポジトリの GitHub 設定を調べ、チェックアウトされたコミットを無料のチェックと有料のチェックでスキャンし、何が合格し、何が不合格で、何にまだ証拠が必要かを、テキスト、JSON、または印刷可能な HTML で出力します（[サンプルレポート](https://caelo.sh/reports/pocket-example)）。有料のチェックは、アクセスルールをスキップする Supabase のビューや関数と、攻撃者が処理時間から推測できる方法で比較されている秘密情報を探します。実行中のアプリはテストしません。また、レビューに合格しても、アプリケーションが安全であることの証明にはなりません。

```sh
# Optional manual summary skill (instructions only; keep raw reports and secrets out of chat)
npx skills@1.12.2 add https://github.com/irthlabs/caelo/tree/master/plugins/caelo/skills/pocket --copy --no-telemetry
```

## CLI リファレンス、インストール、終了コード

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

終了コード: `0` は critical の検出なしで完了、`1` は critical の検出またはポリシーによるレビューの発動、`2` はカバレッジ不足またはエラー、`64` は使用方法の誤りです。出力は ANSI カラーコードを含まないプレーンテキストです。サブコマンドと同じ名前のフォルダー（`account`、`guard`、`passport`、`fix`、`undo` など）をスキャンするには、先頭に `./` を付けてください（例: `caelo ./account`）。

## 内部のしくみ

- `lib/scan.js` はフォルダーを走査し、ファイルごとに事実を収集し、すべてのファイルを読み終えてから結合します。ルールは `lib/rules.js`（秘密情報、SQL、AI の支出）、`lib/accounting.js`（トークンと費用の計算）、`lib/access-rules.js`、`lib/candidate-rules.js`、`lib/recall-rules.js` にあります。`lib/git.js` は `.git/index` を解析し、`lib/report.js` は出力を整形します。いずれもネットワークソケットを開きません。
- `lib/account-api.js` は、任意のサインイン、署名付きモジュールのダウンロード、設定済みの Guard アラートを処理します。ローカルスキャンと MCP ツールはネットワーク呼び出しを一切行いません。
- `@modelcontextprotocol/sdk` は唯一のランタイム依存関係で、`--mcp` の場合にのみ読み込まれます。
- `npm test` を実行してください。すべてのルールに陽性と陰性のケースがあり、悪意ある入力に対する処理時間の上限と、Caelo が自身のリポジトリで検出ゼロを報告することを確かめるセルフスキャンも含まれます。

## 費用チェックの由来

トークン集計とスコアリングのルール（`accounting`、`evals`）の大半は、Caelo の作者がアップストリームに報告し、修正がマージされた実際のバグから始まりました。

- キャッシュ済み入力が抜けているトークン合計: [Pipecat](https://github.com/pipecat-ai/pipecat/pull/5163)、[LiveKit Agents](https://github.com/livekit/agents/pull/6663)、[Haystack](https://github.com/deepset-ai/haystack-core-integrations/pull/3717)、[mcp-use](https://github.com/mcp-use/mcp-use/pull/2127)
- 二重に数えられたキャッシュ済みトークン: [OGX](https://github.com/ogx-ai/ogx/pull/6415)
- 何も測定していないのに `0.0` と報告されたスコア: [Inspect Evals](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2230)、[CyberSecEval 4](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2179)、[TruLens](https://github.com/truera/trulens/pull/2738)

これらのチェックの大半は、ブラインドのコーパス評価に合格するまで既定で無効のままです。これらのプロジェクトが Caelo を推奨しているわけではありません。

## 開発元

Caelo は、サイバーセキュリティの研究とエンジニアリングを手がける [Irth Labs](https://www.irthlabs.com) による、MIT ライセンスのプロジェクトです。

**脆弱性の発見は、一度だけで済むべきです。**

Irth Labs は、人によるセキュリティレビューと修正も提供しています（[App Health Check を依頼する](https://www.irthlabs.com/start?service=app-health-check)。リンクを開いても、レポート、パス、検出項目は送信されません。また、このリンクが `--json` や CI の出力に表示されることはありません）。

Git に関する情報の参照は、選択したスキャンフォルダー内にとどまります（ルートの `.git` ファイルは、そのフォルダーの外にあるリンクされたワークツリーのメタデータを指す場合があります。また、修正が可能な場合、Caelo は ignore の状態を確認するために、インストール済みの Git を固定の読み取り専用コマンドで実行します）。不完全なスキャンでは、検出項目を保持し、カバレッジの不足を報告し、スコアと評価を省略します。終了コードは、critical の検出により `1` が必要な場合を除き、`2` です。

## バッジで示す

[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)

```md
[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)
```

このバッジはスキャンを実行したことを示すもので、証明書ではありません。Caelo がバグの発見に役立ったら、[リポジトリにスターを付ける](https://github.com/irthlabs/caelo)か、[CONTRIBUTING.md](./CONTRIBUTING.md) に従って Issue や PR を作成してください。

<details>
<summary>アカウント、任意のホスト型機能、プランの条件</summary>

スキャンにアカウントが必要になることはありません。サインインの有無にかかわらず、まずローカルで完全な結果を確認できます。

| プラン | 価格 | 含まれる内容 |
| --- | --- | --- |
| 無料 | 無料 | 無制限のローカルスキャン、完全な結果と修正内容、JSON 出力、MCP サーバー |
| Quick Fix | 修正計画ごとに US$39（税別） | 一つのリポジトリに対する一つの `caelo fix` の修正計画で承認されたすべての変更を、お使いのマシン上で適用し、確認します。修正計画を追加するごとに US$39 かかります。 |
| Caelo Guard | US$249/月（税別） | 一つの GitHub リポジトリ。CI チェック、リリースルール、修正用プロンプト、Slack と HTTPS のアラート、ローカルでの AI 支出の比較。 |
| Caelo Pocket | US$999/月（税別） | 最大五つの GitHub リポジトリに対する Guard と、リリースレビュー `caelo pocket release`。Guard から移行する場合は、お支払いの前に arthi@caelo.sh までメールでご連絡ください。 |

**Caelo Pocket** の価格は **US$999/月（税別）** で、最大五つのリポジトリに対する Guard を含みます。リリースツールは有料プランの一部です。このパッケージにも、このリポジトリにも含まれていません。Caelo は、プランが有効な間、caelo.sh からリリースツールをダウンロードし、実行する前に署名を確認します。お客様のコードと GitHub トークンは caelo.sh に送信されません。[プランの提供状況を確認する](https://caelo.sh/pocket)。

`npx caelo login` を実行すると、ワンタイムコードが表示されます。<https://caelo.sh/account> の **Sign in a terminal** で承認してください（30 日間有効なハッシュ化されたトークンが、所有者のみがアクセスできる形で `%LOCALAPPDATA%\caelo\account` または `~/.config/caelo/account` に保存されます。CLI がパスワードを見ることはありません）。対話型のターミナルプロンプトを表示しないようにするには、`caelo prompts off` を実行するか、`CAELO_NO_PROMPTS=1` を設定してください。

</details>

## ライセンス

MIT。[LICENSE](LICENSE) を参照してください。
