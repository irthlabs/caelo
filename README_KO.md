[English](./README.md) | [简体中文](./README_ZH.md) | [日本語](./README_JA.md) | [한국어](./README_KO.md) | [Español](./README_ES.md)

# Caelo

[![npm version](https://img.shields.io/npm/v/caelo)](https://www.npmjs.com/package/caelo)
[![license](https://img.shields.io/npm/l/caelo)](LICENSE)
[![node](https://img.shields.io/node/v/caelo)](https://nodejs.org)

**AI가 작성한 소프트웨어를 위한 결정론적 보안 엔지니어링: 정적 분석, 되돌릴 수 있는 코드 수정, 지속적인 회귀 및 지출 모니터링, 서명된 릴리스 검증.**

## 요약

AI가 작성한 소프트웨어에서 큰 비용을 초래하는 장애는 대부분 문제없이 컴파일되고, 타입 검사를 통과하며, 오류를 전혀 던지지 않습니다. 비용 계산에서 곱하는 값이 빠지거나(`tokens ?? 0 * price`), 에이전트 라우트가 시간 제한이나 속도 제한 없이 실행되거나, Supabase 테이블이나 뷰가 행 수준 보안을 우회하거나, 해지된 계정이 접근 권한을 유지하거나, 공급자 청구 금액이 앱의 기록과 어긋납니다. 비정상 종료는 없었고, 모든 호출은 허용된 호출이었습니다.

Caelo([Irth Labs](https://www.irthlabs.com) 제작)는 이러한 장애 유형을 코드베이스의 수명 주기 전반에 걸쳐 검사, 수정, 모니터링, 검증하는 로컬 우선 CLI이자 stdio MCP 서버입니다.

- **정적 코드 및 설정 분석:** 소스, SQL 마이그레이션, `.env` 파일을 고정 패턴과 작은 상태 기계로 로컬에서 검사합니다. AI 비용 계산 버그, 모델 호출의 시간 제한 및 속도 제한 누락, 프롬프트 캐시 누락, 노출된 자격 증명, Git에서 무시 처리되지 않은 `.env` 파일, Supabase RLS 누락을 찾아냅니다. Guard와 Pocket(유료 플랜)은 접근 규칙을 건너뛰는 Supabase 뷰/함수와 상수 시간이 아닌 비밀 값 비교가 있는지도 살펴봅니다. 파일은 오직 데이터로만 읽고, `.git/index`를 직접 파싱하며, 대상 코드를 절대 실행하지 않고, 소스를 절대 업로드하지 않으며, 발견 사항을 판단하는 데 LLM을 사용하지 않습니다.
- **검토를 거치고 되돌릴 수 있는 코드 수정:** 디스크를 변경하기 전에 값을 가린 줄 단위 diff를 생성하고(`caelo fix`), 승인된 편집을 원자적으로 적용한 뒤 자동으로 다시 검사하여 발견 사항이 남아 있거나 새로 생기면 롤백하며, 명령 하나로 되돌리는 기능을 지원합니다(`caelo undo`). 미리보기와 되돌리기는 무료이며, 수정 계획을 적용하려면 Quick Fix를 구매해야 합니다.
- **지속적인 CI 게이트와 프로덕션 감시(Guard 플랜):** 풀 리퀘스트의 base와 head를 비교하여(`caelo guard ci`) 확인된 새 회귀를 심각도와 범주에 따라 차단하고, 운영자가 직접 호스팅하는 프로덕션 검사(`caelo guard watch`, `spend`, `weekly`, `heartbeat`)를 실행합니다. 이 검사는 결제와 접근 권한의 대조, 요청 수준의 공급자 대 애플리케이션 AI 지출 감사, 합성 사용자 여정, 설정 드리프트, 백업 복원 훈련, 의존성 보안 권고, 파괴적인 SQL 마이그레이션, Ed25519로 서명된 실행 체인을 다룹니다.
- **서명된 릴리스 기록과 커밋 고정 릴리스 검토:** SHA-256 지문 고정을 적용한 Ed25519 서명 로컬 릴리스 이력을 생성하고(`caelo passport`), 정적 검사와 함께 GitHub 저장소/브랜치 보호 설정을 점검하는 커밋 고정 릴리스 검토를 실행하여(`caelo pocket release`, Pocket 플랜) 무엇이 통과했고, 무엇이 실패했으며, 무엇에 아직 증거가 필요한지를 텍스트, JSON 또는 인쇄 가능한 HTML로 정확히 출력합니다.

## 빠른 시작

```bash
npx caelo .
```

프로젝트 폴더에서 실행하세요(점은 현재 디렉터리를 검사하며, 다른 폴더를 검사하려면 `./my-app`을 전달합니다). 로컬 검사는 Node.js 18+에서 오프라인으로 실행되고, 계정이 필요 없으며, 일치한 비밀 값을 보고서에서 가립니다. MIT 라이선스입니다.

https://github.com/user-attachments/assets/41ed00a5-6dba-40e6-9113-26d0bbb467ab

[기능](#기능-한눈에-보기) | [실제 예시](#완성된-것처럼-보이는-라우트에-숨은-세-가지-버그) | [판단 방식](#판단-방식) | [측정된 정확도](#처음-보는-프로젝트에서-측정한-결과) | [검사 항목](#검사-항목) | [AI 도구에 추가](#ai-도구에-caelo-추가하기) | [기여하기](./CONTRIBUTING.md)

## 기능 한눈에 보기

| 기능 | 플랜 | 명령 / 인터페이스 | 검증 내용 |
| --- | --- | --- | --- |
| 정적 코드 및 설정 분석 | 무료 | `caelo <path>`, `--json`, `--mcp` | 비용 계산(`accounting.*`), 시간 제한/속도 제한/프롬프트 캐시 누락, 노출된 자격 증명 및 `.env` 파일, Supabase RLS. Guard와 Pocket에는 접근 규칙을 건너뛰는 뷰/함수와 타이밍 공격에 취약한 비밀 값 비교에 대한 검사가 추가됩니다 |
| 값을 가리고 되돌릴 수 있는 수정 | 미리보기와 되돌리기는 무료, 적용에는 Quick Fix 필요 | `caelo fix`, `caelo undo` | 값을 가린 diff 미리보기, 안전한 편집과 검토가 필요한 편집의 구분, 원자적 적용 + 재검사, 발견 사항이 남아 있거나 새로 생기거나 검사 범위가 불완전할 때 자동 롤백, 명령 하나로 되돌리기 |
| 풀 리퀘스트 회귀 게이트 | Guard | `caelo guard ci --base` | 확인된 새 회귀를 범주별(`credentials`, `database`, `ai`, `other`)로 분리하는 base 대 head 검사, 심각도 게이트(`--fail-on-new`, `--fail-on-new-critical`), 개수만 담은 Slack/HTTPS 알림 |
| 프로덕션 감시 및 지출 감사 | Guard | `caelo guard watch`, `spend`, `weekly`, `heartbeat`, `verify` | 매출과 접근 권한의 대조, 공급자 대 앱 AI 지출 비교(`provider.jsonl` 대 `app.jsonl`), 합성 사용자 여정, 설정 기준선 드리프트, 백업 복원 훈련, 의존성 보안 권고, 파괴적인 마이그레이션, 서명된 실행 영수증 |
| 서명된 릴리스 기록 및 검토 | 기록은 무료, 릴리스 검토에는 Pocket 필요 | `caelo passport`, `caelo pocket release` | SHA-256 지문 고정을 적용한 Ed25519 서명 로컬 릴리스 이력, GitHub 설정과 무료 및 유료 검사를 확인하는 커밋 고정 릴리스 검토, 통과/실패/미입증을 명시하는 증거 보고서 |

## 완성된 것처럼 보이는 라우트에 숨은 세 가지 버그

이 에이전트 라우트는 사용자가 로그인했는지 확인하고, 반복을 12단계로 제한하며, 각 호출의 사용량을
기록합니다. strict 모드에서 타입 검사를 통과합니다.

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

Caelo는 다음 세 가지 문제를 보고합니다.

1. **저장된 비용이 실제보다 66,667배 높습니다.** `??`는 `*`보다 우선순위가 낮으므로 비용을 계산하는 줄은
   `usage.output_tokens ?? (0 * USD_PER_OUTPUT_TOKEN)`을 뜻하게 되고, 단가는 한 번도 적용되지 않습니다. 2,000토큰 응답이
   2,000달러로 저장됩니다. 실제 출력 비용은 3센트였습니다. 오류는 발생하지 않고 타입도 맞습니다.
2. **멈춘 호출 하나가 요청을 약 15분 동안 붙잡아 둘 수 있습니다.** Anthropic SDK는 시도당 10분을 허용하고
   두 번 재시도합니다. Node에서는 `fetch`가 응답 없는 서버를 5분 뒤에 포기하므로, 호스트가 요청을 먼저 끝내지 않는 한
   세 번의 시도에 약 15분이 걸립니다. 시간 제한, 중단 신호(abort signal), 짧은 `maxDuration` 또는 Edge 런타임이 보이면
   Caelo는 보고하지 않습니다.
3. **로그인은 속도 제한이 아닙니다.** 요청 하나로 모델을 12번 호출할 수 있고, 사용자 한 명이 보내는 요청 수를
   제한하는 장치가 없습니다. 속도 제한기는 핸들러, 핸들러가 가져오는 헬퍼 또는 미들웨어에 있을 때 인정됩니다.
   로그인 라우트 안에 있는 제한기는 인정되지 않습니다.

<details>
<summary><b>이 앱에 대한 보고서 원문</b></summary>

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

전체 픽스처는 [`test/demo-app.js`](test/demo-app.js)에 있으며, 여기에 표시된 코드나 보고서가 CLI 출력과 달라지면 CI가 실패합니다. `[needs review]`는 패턴 자체는 확인되었지만 위험 여부가 배포 환경(예: 상위 게이트웨이의 속도 제한)에 따라 달라지는 항목을 표시합니다.

## 판단 방식

유출된 키를 패턴과 대조하는 일은 쉬운 부분입니다. 다음 판단이 더 어렵습니다.

- **여러 파일에 걸친 지출 제한:** 각 라우트를 라우트가 가져오는 헬퍼 및 상위 미들웨어와 연결합니다. `lib/answer.ts` 안의 모델 호출은 이 파일을 가져오는 라우트에서 보고되며, 사용되지 않는 헬퍼는 보고되지 않습니다.
- **SQL 마이그레이션 재현:** SQL 파일을 버전 순서대로 읽습니다. 이후 마이그레이션이 활성화하는 경우, `format()` 반복문이 활성화하는 경우, 또는 이벤트 트리거가 새 테이블에 적용되는 경우에 행 수준 보안이 있는 것으로 인정합니다. 삭제된 테이블은 제외합니다. 이 검사는 브라우저 코드에 Supabase anon 키가 포함된 경우에만 실행됩니다.
- **프롬프트 캐시 임계값:** `cache_control` 누락을 보고하기 전에 고정 접두부(시스템 프롬프트, 도구 목록, 가져온 상수)의 토큰 수를 추정하여 대상 모델의 캐시 최소 토큰 수와 비교합니다.
- **로컬 JWT 디코딩:** Supabase JWT를 로컬에서 디코딩하여 `service_role` 키는 보고하고 공개 `anon` 키는 무시합니다.
- **바이너리 Git 인덱스 파싱:** `.git/index`를 직접 읽습니다(버전 2부터 4까지, SHA-1 및 SHA-256, 연결된 워크트리).
- **악의적 입력에 대한 강화:** 검사하는 모든 디렉터리를 신뢰할 수 없는 입력으로 취급합니다. 아무것도 실행하지 않습니다. 파일별 작업량에는 상한이 있으며 퍼즈 테스트를 거쳤습니다. 제어 문자, 폭 없는(zero-width) 문자, 양방향(bidi) 문자는 이스케이프되므로 파일 이름으로 보고서 줄을 위조할 수 없습니다. 읽을 수 없는 파일이 있으면 점수를 표시하지 않으며 종료 코드 `0`으로 끝나지 않습니다.

## 처음 보는 프로젝트에서 측정한 결과

2026년 12월 10일에 빌드를 동결하고, 규칙 작성에 한 번도 사용하지 않은 공개 저장소 300개에서 블라인드 방식으로 평가했습니다. 통과 기준은 미리 정했습니다. 타당한 경고 80% 이상, 95% Wilson 하한 60% 이상, 라벨이 지정된 경고 10개 이상입니다(스캐너 소스를 읽지 않고 독립적으로 검토했으며, 규칙당 최대 40개, 저장소당 최대 5개의 경고를 검토했습니다).

| 검사 | 타당한 경고 | 95% 구간 |
| --- | --- | --- |
| `ai-reliability.no-timeout` | 40개 중 33개 | 68%에서 91% |
| `ai-spend.no-rate-limit` | 15개 중 13개 | 62%에서 96% |

두 검사 모두 통과했습니다. 다른 기본 검사는 이 코퍼스에서 경고가 너무 드물게 발생하여 입증할 수 없었습니다(위의 `??` 비용 규칙은 한 번도 경고를 내지 않았고, RLS 검사는 앞선 실행에서 36/40, 그다음 실행에서 5/11로 측정되었습니다). 기준을 통과하지 못한 규칙은 기본적으로 꺼져 있습니다. 이 수치는 동결된 해당 빌드를 설명하는 것이며, 설치하는 버전을 설명하는 것이 아닙니다.

## 검사 항목

### 기본 규칙

| 검사 | 규칙 ID | 심각도 |
| --- | --- | --- |
| AI 비용 추적: 대체값(fallback)이 산술식을 삼키는 경우(`tokens ?? 0 * price`) | `accounting.fallback-swallows-math` | medium |
| AI 안정성: 사용자 대상 경로에서 시간 제한이 없는 OpenAI, Anthropic 또는 Gemini 클라이언트/호출 | `ai-reliability.no-timeout` | medium (`needs review`) |
| AI 지출: 속도 제한이 없는 AI 라우트(인증되지 않은 엔드포인트 포함) | `ai-spend.no-rate-limit` | medium (`needs review`) |
| AI 지출: `cache_control`이 없는 Anthropic 대화 또는 도구 반복문 | `ai-spend.no-prompt-cache` | medium (`needs review`) |
| RLS를 활성화하는 마이그레이션이 없는 Supabase 테이블(브라우저 코드가 Supabase를 사용하는 경우) | `supabase.rls-not-enabled` | high (`needs review`) |
| 소스에 있는 Supabase `service_role` JWT 또는 `sb_secret_` 키 | `secrets.supabase-service-role`, `secrets.supabase-secret` | critical |
| 앱이 읽을 수 있는 파일에 있는 공급자 자격 증명(Stripe live, OpenAI, Anthropic, AWS, GitHub, SendGrid, Slack, Google, 개인 키 블록) | `secrets.*` | critical / high |
| Git이 추적하거나 작업 트리에서 무시 처리되지 않은 `.env` 파일 | `env.committed`, `env.not-ignored` | high |

### 선택적으로 켜는 후보 규칙(`CAELO_CANDIDATE_RULES`)

블라인드 테스트의 정밀도가 기준에 미달했거나 표본 수가 너무 적은 규칙은 기본적으로 꺼져 있습니다.

| 검사 | 규칙 ID | 최근 블라인드 테스트 |
| --- | --- | --- |
| 브라우저 공개 접두사가 붙은 서버 전용 키 | `browser.public-secret-name` | 16개 중 7개 |
| `next.config`의 `env`에 있는, 이름이 비밀 값을 나타내는 키 또는 서버 전용 키 | `browser.next-config-env` | 신규(미측정) |
| 조건 없이 허용하는 Firestore, Storage 또는 Realtime Database 규칙(`allow write: if true`) | `firebase.open-rule` | 15개 중 6개 |
| 세션 인증 없이 앱 키로 모델을 호출하는 라우트 | `ai-spend.unauthenticated-route` | 12개 중 6개 |
| 조건이 리터럴 `true`인 Postgres RLS 정책 | `supabase.permissive-policy`, `supabase.public-read-policy` | 8개 중 2개, 4개 중 1개 |
| 사용자별 크레딧, 할당량 또는 사용량 상한 누락 | `ai-spend.no-usage-cap` | 5개 중 5개(입증하기에는 너무 적음) |

그 밖에 선택적으로 켤 수 있는 규칙 계열은 안전하지 않은 AI 출력(`ai-output`), 프롬프트와 개인정보(`ai-prompt`, `ai-privacy`), 에이전트와 검색(`ai-agent`, `ai-rag`), MCP 서버(`mcp`), CORS(`cors`), 다른 사용자의 데이터에 대한 접근(`idor`, `access`), 비용 집계(`accounting`), 평가 채점(`evals`)을 다룹니다. `CAELO_CANDIDATE_RULES`로 활성화하세요(쉼표로 구분한 규칙 ID, `firebase` 같은 계열 이름, 또는 전체를 뜻하는 `1`). 발견 사항에는 `[experimental]` 태그가 붙습니다.

**점수 계산:** 100점에서 시작하여 발견 사항 하나당 critical은 25점, high는 12점, medium은 5점, low는 2점을 뺍니다. 등급은 `90+` Solid(양호), `70+` Needs work(개선 필요), `40+` At risk(위험), `<40` Critical(심각)입니다.

### 의도적으로 보고하지 않는 항목과 솔직한 한계

- **설계상 무시하는 항목:** 공개 키(`anon`, `sb_publishable_`, Stripe publishable, Firebase 웹 설정, PostHog, Sentry, Google Maps/YouTube/reCAPTCHA/JSX `apiKey`), 웹훅 서명 검증이 있는 파일의 AI 라우트, Git에서 무시되는 로컬 `.env` 파일, 자리표시자(`sk_live_xxxxxxxx`)와 기본 `supabase start` 키, `.md`/`.txt`에서 설명 글로만 언급된 내용, 이후 번호의 마이그레이션이 다시 작성한 SQL 정책입니다.
- **한계:** 정적 패턴으로는 런타임 인증이나 비즈니스 로직을 입증할 수 없습니다. 대시보드에서만 변경한 Supabase RLS 설정은 로컬에서 보이지 않습니다. 검사는 작업 트리를 읽습니다(Git 이력은 읽지 않음). 이후의 RLS 비활성화나 테이블 재생성/트리거 순서와 관련된 예외 사례는 추적하지 않습니다. 시간 제한/속도 제한을 언급하는 주석이나 import를 두 단계 거친 모델 호출 때문에 발견 사항이 가려질 수 있습니다. 분할/희소 Git 인덱스에서는 `.gitignore`를 대신 사용합니다. `node_modules`, `.git`, 빌드 출력, `vendor`, 가상 환경, 잠금 파일, 바이너리, 심볼릭 링크, 1.5 MB를 초과하는 파일은 건너뛰며, 검사는 파일 20,000개, 텍스트 16 MB 또는 30초로 제한되고 검사하지 못한 범위를 명시적으로 보고합니다.

## AI 도구에 Caelo 추가하기

클릭 한 번 또는 명령 한 줄로 추가한 다음, 어시스턴트에게 이렇게 요청하세요: *"Caelo로 이 프로젝트를 검사해 줘"*.

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Caelo-0098FF?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_Caelo-24bfa5?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Add to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](https://lmstudio.ai/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=caelo&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22caelo%22%2C%22--mcp%22%5D%7D)
[![Install in Goose](https://goose-docs.ai/img/extension-install-dark.svg)](https://goose-docs.ai/extension?cmd=npx&arg=-y&arg=caelo&arg=--mcp&id=caelo&name=Caelo&description=Free%20local%20security%20scanner)

| 도구 | 설치 |
| --- | --- |
| Claude Code | `claude plugin marketplace add irthlabs/caelo` 실행 후 `claude plugin install caelo@caelo` 실행 |
| Codex | `codex plugin marketplace add irthlabs/caelo` 실행 후 `codex plugin add caelo@caelo` 실행 |
| Copilot CLI | `copilot plugin marketplace add irthlabs/caelo` 실행 후 `copilot plugin install caelo@caelo` 실행 |
| Gemini CLI | `gemini extensions install https://github.com/irthlabs/caelo` |
| Claude Desktop | 설정(Settings)의 확장 프로그램(Extensions)에서 [`caelo.mcpb`](desktop-extension/caelo.mcpb) 열기 |
| Claude Code 스킬 | [`claude-code-skill/caelo`](claude-code-skill/caelo)를 `~/.claude/skills/`에 복사 |
| 그 밖의 모든 도구 | stdio로 `npx -y caelo --mcp` 실행([20개 이상의 도구별 설정](docs/install.md) 또는 `caelo connect <client>`) |

[![Caelo MCP server score on Glama](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo/badges/score.svg)](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo)

**읽기 전용 MCP 도구(`caelo --mcp`):**
- `roast_project`: 폴더를 검사하고 전체 보고서를 반환합니다.
- `plan_fixes`: 번호를 매기고 값을 가린 수정 단계를 에디터 에이전트용으로 반환합니다.
- `verify_fixes`: 편집 후 다시 검사하고(이전에 발견된 키가 남아 있는지 빌드 디렉터리도 포함하여 확인) 해결됨, 남아 있음, 불확실함, 새로 생김으로 나누어 발견 사항을 보고합니다.
- `passport_summary`: 개인 키나 이력에 접근하지 않고 새로 실행한 검사의 집계 수치를 반환합니다.
- `guard_policy`: 일상적인 영어 설명을 바탕으로 사람이 검토할 `policy.json` 제안 초안을 작성합니다(일정이나 네트워크 대상을 활성화하지 않음).

| 작업 | 로컬 CLI | MCP 서버 |
| --- | --- | --- |
| 검사 시작 | `npx caelo .` 실행 | 에디터에서 검사 승인 |
| 프로젝트 접근 | 선택한 디렉터리 | 서버가 접근할 수 있는 디렉터리 |
| 출력 | 일반 텍스트 보고서 또는 JSON | 에디터로 반환되는 도구 결과 |
| CI | 문서화된 종료 코드 | 일괄 작업에는 CLI 사용 |

## 수정, CI 게이트, 프로덕션 감시, 릴리스 기록

### 검토를 거치고 되돌릴 수 있는 코드 수정

```bash
caelo fix                  # preview masked diffs, then approve once (applying needs Quick Fix)
caelo undo                 # restore files from the last applied repair
npx caelo --fix .          # read-only diff preview; modifies nothing
```

적용은 하나의 트랜잭션으로 실행됩니다. Caelo는 미리보기 이후 파일이 변경되지 않았는지 확인하고, 원본을 저장하고, 파일을 쓴 다음 다시 검사합니다. 수정 대상 발견 사항이 남아 있거나, 새로운 발견 사항이 생기거나, 검사 범위가 불완전하면 모든 파일이 자동으로 롤백됩니다. 소스에 노출된 키는 절대 자동으로 옮기지 않습니다(먼저 공급자에서 키를 교체하세요). [docs/repairs.md](docs/repairs.md)를 참조하세요.

### 풀 리퀘스트 게이트와 프로덕션 감시(Guard 플랜)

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

- **CI 게이트([docs/guard-ci.md](docs/guard-ci.md)):** base와 head 체크아웃을 비교하여 확인된 새 회귀를 범주별(`credentials`, `database`, `ai`, `other`)로 분리하고, `--fail-on-new` / `--fail-on-new-critical`을 적용하며(검사 범위가 불완전하면 종료 코드 `2`), 개수만 담은 Slack/HTTPS 알림을 전송합니다.
- **프로덕션 감시([docs/guard-watch.md](docs/guard-watch.md)):** 결제 이벤트를 접근 권한과 대조하고, 공급자와 앱의 AI 지출 JSONL 내보내기를 비교하여 감사하며, 합성 사용자 여정과 성능 검사를 실행하고, 환경 기준선 드리프트를 감지하며, 격리된 백업 복원을 테스트하고, 의존성 보안 권고와 파괴적인 SQL 마이그레이션을 확인하며, 인시던트를 배포와 연관 짓고, 해시 체인으로 연결된 영수증에 Ed25519로 서명합니다.

**기본 CI 및 pre-commit:**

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

### 서명된 로컬 릴리스 기록

```bash
caelo passport ./app --project "Example Shop" --release v1 --out ./v1.json
caelo passport verify ./v1.json --fingerprint <trusted-sha256-hex>
caelo passport export ./app --full-history --out ./history.json
```

Passport는 집계 수치와 선택적으로 첨부하는 수정, CI 또는 비용 증거를 담아 Ed25519로 서명된 로컬 릴리스 기록을 생성하며, 비공개 경로, 소스, 서명 키는 네트워크로 전송하지 않습니다([docs/passport.md](docs/passport.md) 참조).

## Caelo Pocket

커밋 단위의 릴리스 승인을 위해 `caelo pocket release`는 저장소의 GitHub 설정을 점검하고, 체크아웃된 커밋을 무료 검사와 유료 검사로 검사하며, 무엇이 통과했고, 무엇이 실패했으며, 무엇에 아직 증거가 필요한지를 텍스트, JSON 또는 인쇄 가능한 HTML로 출력합니다([샘플 보고서](https://caelo.sh/reports/pocket-example)). 유료 검사는 접근 규칙을 건너뛰는 Supabase 뷰와 함수가 있는지, 그리고 공격자가 처리 시간의 차이로 추측할 수 있는 방식으로 비교되는 비밀 값이 있는지 살펴봅니다. 실행 중인 앱은 테스트하지 않으며, 검토를 통과했다고 해서 애플리케이션이 안전하다는 사실이 입증되는 것은 아닙니다.

```sh
# Optional manual summary skill (instructions only; keep raw reports and secrets out of chat)
npx skills@1.12.2 add https://github.com/irthlabs/caelo/tree/master/plugins/caelo/skills/pocket --copy --no-telemetry
```

## CLI 참조, 설치, 종료 코드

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

종료 코드: `0`은 critical 발견 사항 없이 완료됨, `1`은 critical 발견 사항이 있거나 정책 검토가 발생함, `2`는 검사 범위가 불완전하거나 오류가 발생함, `64`는 잘못된 사용법을 뜻합니다. 출력은 ANSI 색상 코드가 없는 일반 텍스트입니다. 하위 명령과 이름이 같은 폴더(예: `account`, `guard`, `passport`, `fix`, `undo`)를 검사하려면 앞에 `./`를 붙이세요(예: `caelo ./account`).

## 구현 방식

- `lib/scan.js`는 폴더를 순회하며 파일별로 사실을 수집하고, 모든 파일을 읽은 뒤 이를 결합합니다. 규칙은 `lib/rules.js`(비밀 값, SQL, AI 지출), `lib/accounting.js`(토큰/비용 계산), `lib/access-rules.js`, `lib/candidate-rules.js`, `lib/recall-rules.js`에 있습니다. `lib/git.js`는 `.git/index`를 파싱하고, `lib/report.js`는 출력 형식을 구성합니다. 이 가운데 어느 것도 네트워크 소켓을 열지 않습니다.
- `lib/account-api.js`는 선택 사항인 로그인, 서명된 모듈 다운로드, 설정된 Guard 알림을 처리합니다. 로컬 검사와 MCP 도구는 네트워크 호출을 전혀 하지 않습니다.
- `@modelcontextprotocol/sdk`는 유일한 런타임 의존성이며 `--mcp`에서만 로드됩니다.
- `npm test`를 실행하세요. 모든 규칙에 양성 및 음성 사례와 악의적 입력에 대한 지연 시간 상한이 있으며, Caelo가 자체 저장소에서 발견 사항을 하나도 보고하지 않는지 확인하는 자체 검사도 포함됩니다.

## 비용 검사의 출처

토큰 집계 및 채점 규칙(`accounting`, `evals`)은 대부분 Caelo 작성자가 업스트림에 보고하고 수정이 병합된 실제 버그에서 출발했습니다.

- 캐시된 입력이 빠진 토큰 합계: [Pipecat](https://github.com/pipecat-ai/pipecat/pull/5163), [LiveKit Agents](https://github.com/livekit/agents/pull/6663), [Haystack](https://github.com/deepset-ai/haystack-core-integrations/pull/3717), [mcp-use](https://github.com/mcp-use/mcp-use/pull/2127)
- 이중으로 집계된 캐시 토큰: [OGX](https://github.com/ogx-ai/ogx/pull/6415)
- 아무것도 측정하지 않았는데 `0.0`으로 보고된 점수: [Inspect Evals](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2230), [CyberSecEval 4](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2179), [TruLens](https://github.com/truera/trulens/pull/2738)

이러한 검사는 대부분 블라인드 코퍼스 평가를 통과할 때까지 기본적으로 꺼져 있습니다. 위 프로젝트들이 Caelo를 보증하는 것은 아닙니다.

## 제작자

Caelo는 사이버 보안 연구와 엔지니어링을 수행하는 [Irth Labs](https://www.irthlabs.com)의 MIT 라이선스 프로젝트입니다.

**취약점은 단 한 번만 발견되면 충분해야 합니다.**

Irth Labs는 사람이 직접 수행하는 보안 검토와 수정도 제공합니다([App Health Check 요청](https://www.irthlabs.com/start?service=app-health-check), 링크를 열어도 보고서, 경로, 발견 사항은 전송되지 않으며 이 링크는 `--json`이나 CI 출력에 절대 나타나지 않습니다).

Git 관련 확인은 선택한 검사 폴더 안에서만 이루어집니다(루트의 `.git` 파일이 해당 폴더 밖에 있는 연결된 워크트리의 메타데이터를 가리킬 수 있습니다. 수정이 가능한 경우 Caelo는 무시 상태를 확인하기 위해 설치된 Git을 고정된 읽기 전용 명령으로도 실행합니다). 불완전한 검사는 발견 사항을 유지하고, 검사하지 못한 범위를 보고하고, 점수/등급을 생략하며, critical 발견 사항 때문에 `1`이 필요한 경우가 아니면 종료 코드 `2`로 끝납니다.

## 배지로 자랑하기

[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)

```md
[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)
```

이 배지는 검사를 실행했다는 뜻이며, 인증서가 아닙니다. Caelo가 버그를 찾는 데 도움이 되었다면 [저장소에 스타를 남기거나](https://github.com/irthlabs/caelo) [CONTRIBUTING.md](./CONTRIBUTING.md)에 따라 Issue / PR을 열어 주세요.

<details>
<summary>계정, 선택적 호스팅 기능, 플랜 조건</summary>

검사에는 계정이 전혀 필요하지 않습니다. 로그인 여부와 관계없이 전체 결과를 먼저 로컬에서 확인할 수 있습니다.

| 플랜 | 가격 | 포함 내용 |
| --- | --- | --- |
| Free | 무료 | 무제한 로컬 검사, 전체 결과와 수정 방법, JSON 출력, MCP 서버 |
| Quick Fix | 수정 계획당 US$39(세전) | 저장소 하나에 대한 `caelo fix` 수정 계획 하나에서 승인된 모든 변경 사항을 사용자의 컴퓨터에서 적용하고 확인합니다. 수정 계획을 추가할 때마다 US$39입니다. |
| Caelo Guard | 월 US$249(세전) | GitHub 저장소 하나. CI 검사, 릴리스 규칙, 수정 프롬프트, Slack 및 HTTPS 알림, 로컬 AI 지출 비교. |
| Caelo Pocket | 월 US$999(세전) | 최대 다섯 개의 GitHub 저장소에 대한 Guard와 릴리스 검토 `caelo pocket release`. Guard에서 전환하려면 결제하기 전에 arthi@caelo.sh 주소로 이메일을 보내 주세요. |

**Caelo Pocket**은 **세전 월 US$999**이며 최대 다섯 개의 저장소에 대한 Guard를 포함합니다. 릴리스 도구는 유료 플랜의 일부입니다. 이 패키지나 이 저장소에는 들어 있지 않습니다. Caelo는 플랜이 활성 상태인 동안 caelo.sh에서 릴리스 도구를 내려받고, 실행하기 전에 서명을 확인합니다. 사용자의 코드와 GitHub 토큰은 caelo.sh로 전송되지 않습니다. [플랜 이용 가능 여부 확인](https://caelo.sh/pocket).

`npx caelo login`은 <https://caelo.sh/account>의 **Sign in a terminal**에서 승인할 일회용 코드를 표시합니다(30일 동안 유효한 해시된 토큰을 `%LOCALAPPDATA%\caelo\account` 또는 `~/.config/caelo/account`에 소유자만 접근할 수 있게 저장하며, CLI가 비밀번호를 보는 일은 없습니다). 대화형 터미널 프롬프트를 표시하지 않으려면 `caelo prompts off`를 실행하거나 `CAELO_NO_PROMPTS=1`을 설정하세요.

</details>

## 라이선스

MIT. [LICENSE](LICENSE)를 참조하세요.
