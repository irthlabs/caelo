[English](./README.md) | [简体中文](./README_ZH.md) | [日本語](./README_JA.md) | [한국어](./README_KO.md) | [Español](./README_ES.md)

# Caelo

[![npm version](https://img.shields.io/npm/v/caelo)](https://www.npmjs.com/package/caelo)
[![license](https://img.shields.io/npm/l/caelo)](LICENSE)
[![node](https://img.shields.io/node/v/caelo)](https://nodejs.org)

**Ingeniería de seguridad determinista para software escrito con IA: análisis estático, reparaciones de código reversibles, supervisión continua de regresiones y gasto, y verificación firmada de lanzamientos.**

## Resumen

La mayoría de los fallos costosos del software escrito con IA compilan sin problemas, pasan la comprobación de tipos y nunca lanzan un error. Un cálculo de coste pierde un multiplicador (`tokens ?? 0 * price`), una ruta de agente se ejecuta sin tiempo de espera ni límite de solicitudes, una tabla o vista de Supabase elude la seguridad a nivel de fila, una cuenta cancelada conserva el acceso o la factura de un proveedor no coincide con lo que registró la aplicación. No se cayó nada; todas las llamadas estaban permitidas.

Caelo (de [Irth Labs](https://www.irthlabs.com)) es un CLI local-first y servidor MCP por stdio que comprueba, repara, supervisa y verifica estos tipos de fallo a lo largo del ciclo de vida de una base de código:

- **Análisis estático de código y configuración:** analiza localmente el código fuente, las migraciones SQL y los archivos `.env` con patrones fijos y pequeñas máquinas de estados. Detecta errores aritméticos en el coste de IA, llamadas a modelos sin tiempo de espera o sin límite de solicitudes, falta de caché de prompts, credenciales expuestas, archivos `.env` no ignorados y falta de seguridad a nivel de fila (RLS) en Supabase. Guard y Pocket (planes de pago) también buscan vistas y funciones de Supabase que se saltan las reglas de acceso y comparaciones de secretos que no se hacen en tiempo constante. Lee los archivos estrictamente como datos, interpreta `.git/index` directamente, nunca ejecuta el código analizado, nunca sube el código fuente y no usa ningún LLM para juzgar los hallazgos.
- **Reparaciones de código revisadas y reversibles:** genera diffs línea a línea con los valores enmascarados antes de modificar el disco (`caelo fix`), aplica de forma atómica las ediciones aprobadas, con un nuevo análisis automático y reversión si un hallazgo persiste o aparece uno nuevo, y permite revertir con un solo comando (`caelo undo`). La vista previa y la opción de deshacer son gratuitas; aplicar un plan requiere comprar Quick Fix.
- **Controles continuos de CI y supervisión de producción (plan Guard):** compara la base y el head de cada pull request (`caelo guard ci`) para bloquear regresiones nuevas confirmadas según su gravedad y categoría, y ejecuta comprobaciones de producción alojadas por el operador (`caelo guard watch`, `spend`, `weekly`, `heartbeat`) que abarcan la conciliación entre facturación y acceso, auditorías del gasto en IA a nivel de solicitud entre el proveedor y la aplicación, recorridos de usuario sintéticos, desviaciones de configuración, simulacros de restauración de copias de seguridad, avisos de seguridad de dependencias, migraciones SQL destructivas y cadenas de ejecuciones firmadas con Ed25519.
- **Registros de lanzamiento firmados y revisiones de lanzamiento ancladas a un commit:** genera historiales de lanzamientos locales firmados con Ed25519 (`caelo passport`) con fijación de la huella SHA-256, y ejecuta revisiones de lanzamiento ancladas a un commit que inspeccionan las protecciones del repositorio y de las ramas en GitHub junto con las comprobaciones estáticas (`caelo pocket release`, plan Pocket) para mostrar exactamente qué se superó, qué falló y qué necesita aún evidencia, como texto, JSON o HTML imprimible.

## Inicio rápido

```bash
npx caelo .
```

Ejecuta esto desde la carpeta de tu proyecto (el punto analiza el directorio actual; indica `./my-app` para analizar otra carpeta). Los análisis locales funcionan sin conexión en Node.js 18+, no requieren cuenta y ocultan en los informes los secretos detectados. Licencia MIT.

https://github.com/user-attachments/assets/41ed00a5-6dba-40e6-9113-26d0bbb467ab

[Capacidades](#capacidades-de-un-vistazo) | [Ejemplo práctico](#tres-errores-en-una-ruta-que-parece-terminada) | [Cómo decide](#cómo-decide) | [Precisión medida](#medido-en-proyectos-que-no-había-visto) | [Comprobaciones](#qué-comprueba) | [Añadir a tu herramienta de IA](#añade-caelo-a-tu-herramienta-de-ia) | [Contribuir](./CONTRIBUTING.md)

## Capacidades de un vistazo

| Capacidad | Plan | Comandos / Interfaces | Qué verifica |
| --- | --- | --- | --- |
| Análisis estático de código y configuración | Gratis | `caelo <path>`, `--json`, `--mcp` | Aritmética de costes (`accounting.*`), falta de tiempos de espera, límites de solicitudes o caché de prompts, credenciales expuestas y archivos `.env`, RLS de Supabase. Guard y Pocket añaden vistas y funciones que se saltan las reglas de acceso y comprobaciones de secretos vulnerables a ataques de temporización |
| Reparaciones enmascaradas y reversibles | Vista previa y deshacer gratis; aplicar requiere Quick Fix | `caelo fix`, `caelo undo` | Vista previa del diff enmascarado, separación entre ediciones seguras y ediciones que requieren revisión, aplicación atómica + nuevo análisis, reversión automática si quedan hallazgos, aparecen otros nuevos o la cobertura es incompleta, deshacer con un solo comando |
| Controles de regresiones en pull requests | Guard | `caelo guard ci --base` | Análisis de la base frente al head que aísla las regresiones nuevas confirmadas por categoría (`credentials`, `database`, `ai`, `other`), controles por gravedad (`--fail-on-new`, `--fail-on-new-critical`), alertas de Slack/HTTPS que solo contienen recuentos |
| Supervisión de producción y auditorías de gasto | Guard | `caelo guard watch`, `spend`, `weekly`, `heartbeat`, `verify` | Conciliación entre ingresos y accesos, comparación del gasto en IA entre el proveedor y la aplicación (`provider.jsonl` frente a `app.jsonl`), recorridos sintéticos, desviaciones respecto a la configuración de referencia, simulacros de restauración de copias de seguridad, avisos de seguridad de dependencias, migraciones destructivas, recibos de ejecución firmados |
| Registros de lanzamiento firmados y revisiones de lanzamiento | Registros gratis; la revisión de lanzamiento requiere Pocket | `caelo passport`, `caelo pocket release` | Historial de lanzamientos local firmado con Ed25519 con fijación de la huella SHA-256; revisiones de lanzamiento ancladas a un commit que abarcan la configuración de GitHub, las comprobaciones gratuitas y de pago, e informes de evidencia con estado explícito: superado, fallido o sin demostrar |

## Tres errores en una ruta que parece terminada

Esta ruta de agente comprueba que el usuario haya iniciado sesión, limita su bucle a 12 pasos y registra lo que
consumió cada llamada. Pasa la comprobación de tipos en modo estricto.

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

Caelo informa de tres problemas:

1. **El coste guardado multiplica por 66.667 el real.** `??` tiene menos precedencia que `*`, así que la línea del coste
   significa `usage.output_tokens ?? (0 * USD_PER_OUTPUT_TOKEN)` y el precio nunca se aplica. Una respuesta de 2.000 tokens
   se guarda como 2.000 dólares. Su salida costó 3 centavos. No se lanza ningún error y los tipos son correctos.
2. **Una sola llamada atascada puede retener la solicitud unos 15 minutos.** El SDK de Anthropic permite diez minutos por
   intento y reintenta dos veces. En Node, `fetch` deja de esperar a los cinco minutos si el servidor no responde, así que
   tres intentos tardan unos 15 minutos, a menos que tu proveedor de alojamiento termine antes la solicitud. Caelo no avisa
   cuando ve un tiempo de espera, una señal de cancelación, un `maxDuration` corto o el runtime Edge.
3. **Iniciar sesión no es un límite de solicitudes.** Cada solicitud puede consumir 12 llamadas al modelo, y nada limita
   cuántas solicitudes envía un mismo usuario. Un limitador se tiene en cuenta si está en el handler, en un helper que el
   handler importa o en el middleware. Un limitador situado dentro de la ruta de inicio de sesión, no.

<details>
<summary><b>El informe exacto de esta aplicación</b></summary>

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

El fixture completo está en [`test/demo-app.js`](test/demo-app.js); la CI falla si el código o el informe que se muestran aquí dejan de coincidir con la salida del CLI. `[needs review]` marca un patrón verificado cuyo riesgo depende del contexto de despliegue (por ejemplo, un límite de solicitudes en un gateway previo).

## Cómo decide

Encontrar una clave filtrada es la parte fácil. Estas decisiones son más difíciles:

- **Límites de gasto entre archivos:** relaciona cada ruta con los helpers que importa y con el middleware previo. Una llamada a un modelo dentro de `lib/answer.ts` se notifica en la ruta que lo importa; un helper sin usar no se marca.
- **Reproducción de migraciones SQL:** lee los archivos SQL por orden de versión. La seguridad a nivel de fila se da por activada cuando la activa una migración posterior, cuando la activa un bucle con `format()` o cuando un event trigger cubre las tablas nuevas. Las tablas eliminadas se descartan. La comprobación solo se ejecuta cuando el código del navegador incluye la clave anon de Supabase.
- **Umbrales de la caché de prompts:** estima los tokens del prefijo fijo (prompt del sistema, lista de herramientas, constantes importadas) y los compara con el mínimo de caché del modelo de destino antes de señalar la falta de `cache_control`.
- **Decodificación local de JWT:** decodifica localmente los JWT de Supabase para marcar las claves `service_role` e ignorar las claves públicas `anon`.
- **Lectura del índice binario de Git:** lee `.git/index` directamente (versiones 2 a 4, SHA-1 y SHA-256, worktrees vinculados).
- **Protección frente a entradas hostiles:** trata cada directorio analizado como una entrada no confiable. No se ejecuta nada; el trabajo por archivo está acotado y probado con fuzzing; los caracteres de control, de ancho cero y bidireccionales se escapan para que los nombres de archivo no puedan falsificar líneas del informe; si hay archivos ilegibles, se omite la puntuación y el código de salida no puede ser `0`.

## Medido en proyectos que no había visto

El 10 de diciembre de 2026 congelamos una compilación y la evaluamos a ciegas en 300 repositorios públicos a partir de los cuales no se había escrito ninguna regla. Los criterios de aprobación se fijaron de antemano: al menos un 80% de avisos reales, un límite inferior de Wilson al 95% de al menos el 60% y al menos 10 avisos etiquetados (revisados de forma independiente sin leer el código fuente del analizador, hasta 40 avisos por regla y 5 por repositorio).

| Comprobación | Avisos reales | Intervalo del 95% |
| --- | --- | --- |
| `ai-reliability.no-timeout` | 33 de 40 | 68% a 91% |
| `ai-spend.no-rate-limit` | 13 de 15 | 62% a 96% |

Ambas cumplieron los criterios. Otras comprobaciones predeterminadas se activaron demasiado pocas veces en ese corpus para demostrar su precisión (la regla de coste de `??` mencionada arriba no se activó ni una vez; la comprobación de RLS obtuvo 36/40 en una ejecución anterior y 5/11 en la siguiente). Las reglas que no alcanzaron el listón siguen desactivadas por defecto. Las cifras describen esa compilación congelada, no la versión que instalas.

## Qué comprueba

### Reglas predeterminadas

| Comprobación | ID de la regla | Gravedad |
| --- | --- | --- |
| Seguimiento de costes de IA: un valor de respaldo absorbe la aritmética (`tokens ?? 0 * price`) | `accounting.fallback-swallows-math` | media |
| Fiabilidad de IA: cliente o llamada de OpenAI, Anthropic o Gemini sin tiempo de espera en rutas de cara al usuario | `ai-reliability.no-timeout` | media (`needs review`) |
| Gasto en IA: rutas de IA sin límite de solicitudes (incluidos los endpoints sin autenticación) | `ai-spend.no-rate-limit` | media (`needs review`) |
| Gasto en IA: conversación o bucle de herramientas de Anthropic sin `cache_control` | `ai-spend.no-prompt-cache` | media (`needs review`) |
| Tablas de Supabase en las que ninguna migración activa RLS (cuando el código del navegador usa Supabase) | `supabase.rls-not-enabled` | alta (`needs review`) |
| JWT `service_role` de Supabase o clave `sb_secret_` en el código fuente | `secrets.supabase-service-role`, `secrets.supabase-secret` | crítica |
| Credenciales de proveedores en archivos que la aplicación puede leer (Stripe live, OpenAI, Anthropic, AWS, GitHub, SendGrid, Slack, Google, bloques de clave privada) | `secrets.*` | crítica / alta |
| Archivos `.env` seguidos por Git o no ignorados en el árbol de trabajo | `env.committed`, `env.not-ignored` | alta |

### Reglas candidatas opcionales (`CAELO_CANDIDATE_RULES`)

Desactivadas por defecto cuando la precisión en la prueba ciega quedó por debajo del listón o las muestras fueron demasiado pequeñas:

| Comprobación | ID de la regla | Última prueba ciega |
| --- | --- | --- |
| Clave exclusiva del servidor con un prefijo público para el navegador | `browser.public-secret-name` | 7 de 16 |
| Clave con nombre de secreto o exclusiva del servidor en `env` de `next.config` | `browser.next-config-env` | Nueva (sin medir) |
| Reglas incondicionales de Firestore, Storage o Realtime Database (`allow write: if true`) | `firebase.open-rule` | 6 de 15 |
| Ruta que llama a un modelo con la clave de la aplicación sin autenticación de sesión | `ai-spend.unauthenticated-route` | 6 de 12 |
| Políticas RLS de Postgres con condiciones `true` literales | `supabase.permissive-policy`, `supabase.public-read-policy` | 2 de 8, 1 de 4 |
| Falta de un tope de créditos, cuota o uso por usuario | `ai-spend.no-usage-cap` | 5 de 5 (demasiado pocos para demostrarlo) |

Otras familias de reglas opcionales cubren salidas de IA inseguras (`ai-output`), prompts y privacidad (`ai-prompt`, `ai-privacy`), agentes y recuperación de información (`ai-agent`, `ai-rag`), servidores MCP (`mcp`), CORS (`cors`), acceso entre usuarios (`idor`, `access`), contabilidad de costes (`accounting`) y puntuación de evaluaciones (`evals`). Actívalas con `CAELO_CANDIDATE_RULES` (ID de reglas separados por comas, un nombre de familia como `firebase` o `1` para todas); los hallazgos se etiquetan con `[experimental]`.

**Puntuación:** empieza en 100 y resta por cada hallazgo 25 puntos si es crítico, 12 si es alto, 5 si es medio y 2 si es bajo (`90+` Solid, `70+` Needs work, `40+` At risk, `<40` Critical).

### Omisiones deliberadas y limitaciones reales

- **Ignorado por diseño:** claves públicas (`anon`, `sb_publishable_`, clave publicable de Stripe, configuración web de Firebase, PostHog, Sentry, `apiKey` de Google Maps/YouTube/reCAPTCHA/JSX), rutas de IA en archivos con verificación de firma de webhooks, archivos `.env` locales ignorados por Git, valores de ejemplo (`sk_live_xxxxxxxx`) y la clave predeterminada de `supabase start`, menciones que solo aparecen en prosa en `.md`/`.txt` y políticas SQL reescritas por migraciones numeradas posteriores.
- **Límites:** los patrones estáticos no pueden demostrar la autenticación en tiempo de ejecución ni la lógica de negocio; los cambios de RLS hechos solo en el panel de Supabase no son visibles localmente; los análisis leen el árbol de trabajo (no el historial de Git); no se rastrean la desactivación posterior de RLS ni los casos límite de recreación de tablas u orden de los triggers; los comentarios que mencionan tiempos de espera o límites de solicitudes, o las llamadas a modelos situadas a dos importaciones de distancia, pueden ocultar hallazgos; con índices de Git divididos (split) o dispersos (sparse) se recurre a `.gitignore`; se omiten `node_modules`, `.git`, los resultados de compilación, `vendor`, los entornos virtuales, los lockfiles, los binarios, los enlaces simbólicos y los archivos de más de 1,5 MB, y cada análisis se limita a 20.000 archivos, 16 MB de texto o 30 segundos, con un informe explícito de los huecos de cobertura.

## Añade Caelo a tu herramienta de IA

Un clic o una línea, y luego pídele a tu asistente: *"analiza este proyecto con Caelo"*.

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Caelo-0098FF?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_Caelo-24bfa5?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522caelo%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522caelo%2522%252C%2522--mcp%2522%255D%257D)
[![Add to LM Studio](https://files.lmstudio.ai/deeplink/mcp-install-light.svg)](https://lmstudio.ai/install-mcp?name=caelo&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNhZWxvIiwiLS1tY3AiXX0%3D)
[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=caelo&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22caelo%22%2C%22--mcp%22%5D%7D)
[![Install in Goose](https://goose-docs.ai/img/extension-install-dark.svg)](https://goose-docs.ai/extension?cmd=npx&arg=-y&arg=caelo&arg=--mcp&id=caelo&name=Caelo&description=Free%20local%20security%20scanner)

| Herramienta | Instalación |
| --- | --- |
| Claude Code | `claude plugin marketplace add irthlabs/caelo` y luego `claude plugin install caelo@caelo` |
| Codex | `codex plugin marketplace add irthlabs/caelo` y luego `codex plugin add caelo@caelo` |
| Copilot CLI | `copilot plugin marketplace add irthlabs/caelo` y luego `copilot plugin install caelo@caelo` |
| Gemini CLI | `gemini extensions install https://github.com/irthlabs/caelo` |
| Claude Desktop | Abre [`caelo.mcpb`](desktop-extension/caelo.mcpb) desde Configuración, Extensiones |
| Skill de Claude Code | Copia [`claude-code-skill/caelo`](claude-code-skill/caelo) en `~/.claude/skills/` |
| Todo lo demás | `npx -y caelo --mcp` por stdio ([configuración para 20 o más herramientas](docs/install.md), o `caelo connect <client>`) |

[![Caelo MCP server score on Glama](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo/badges/score.svg)](https://glama.ai/mcp/servers/arthi-arumugam-git/caelo)

**Herramientas MCP de solo lectura (`caelo --mcp`):**
- `roast_project`: analiza una carpeta y devuelve el informe completo.
- `plan_fixes`: devuelve pasos de reparación numerados, con los valores enmascarados, para un agente del editor.
- `verify_fixes`: vuelve a analizar después de las ediciones (incluidos los directorios de compilación, en busca de claves anteriores) e informa de los hallazgos resueltos, pendientes, inciertos y nuevos.
- `passport_summary`: devuelve recuentos agregados de un análisis nuevo sin acceder a las claves privadas ni al historial.
- `guard_policy`: redacta una propuesta de `policy.json` a partir de una descripción en inglés sencillo para que la revise una persona (no activa ninguna programación ni ningún destino de red).

| Tarea | CLI local | Servidor MCP |
| --- | --- | --- |
| Iniciar un análisis | Ejecuta `npx caelo .` | Aprueba el análisis en tu editor |
| Acceso al proyecto | Directorio seleccionado | Directorio disponible para el servidor |
| Salida | Informe en texto plano o JSON | Resultado de la herramienta devuelto al editor |
| CI | Códigos de salida documentados | Usa el CLI para trabajos por lotes |

## Reparaciones, controles de CI, supervisión de producción y registros de lanzamiento

### Reparaciones de código revisadas y reversibles

```bash
caelo fix                  # preview masked diffs, then approve once (applying needs Quick Fix)
caelo undo                 # restore files from the last applied repair
npx caelo --fix .          # read-only diff preview; modifies nothing
```

Los cambios se aplican en una sola transacción: Caelo verifica que los archivos no hayan cambiado desde la vista previa, guarda los originales, escribe y vuelve a analizar. Si un hallazgo que se quería corregir persiste, aparece uno nuevo o la cobertura es incompleta, todos los archivos se revierten automáticamente. Las claves expuestas en el código fuente nunca se mueven automáticamente (primero rótalas en el proveedor). Consulta [docs/repairs.md](docs/repairs.md).

### Controles de pull requests y supervisión de producción (plan Guard)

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

- **Controles de CI ([docs/guard-ci.md](docs/guard-ci.md)):** compara los checkouts de la base y del head para aislar las regresiones nuevas confirmadas por categoría (`credentials`, `database`, `ai`, `other`), aplica `--fail-on-new` / `--fail-on-new-critical` (con código de salida `2` si la cobertura es incompleta) y envía alertas de Slack/HTTPS que solo contienen recuentos.
- **Supervisión de producción ([docs/guard-watch.md](docs/guard-watch.md)):** concilia los eventos de facturación con los derechos de acceso, audita las exportaciones JSONL del gasto en IA del proveedor frente a las de la aplicación, ejecuta recorridos de usuario sintéticos y comprobaciones de rendimiento, detecta desviaciones respecto a la configuración de referencia del entorno, prueba restauraciones aisladas de copias de seguridad, comprueba avisos de seguridad de dependencias y migraciones SQL destructivas, correlaciona incidentes con despliegues y firma con Ed25519 recibos encadenados mediante hash.

**CI básica y pre-commit:**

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

### Registros de lanzamiento locales firmados

```bash
caelo passport ./app --project "Example Shop" --release v1 --out ./v1.json
caelo passport verify ./v1.json --fingerprint <trusted-sha256-hex>
caelo passport export ./app --full-history --out ./history.json
```

Los Passports crean registros de lanzamiento locales firmados con Ed25519, con recuentos agregados y evidencia adjunta opcional de reparaciones, CI o costes, sin enviar por la red las rutas privadas, el código fuente ni las claves de firma (consulta [docs/passport.md](docs/passport.md)).

## Caelo Pocket

Para aprobar lanzamientos a nivel de commit, `caelo pocket release` inspecciona la configuración del repositorio en GitHub, analiza el commit del checkout con las comprobaciones gratuitas y las de pago, y muestra qué se superó, qué falló y qué necesita aún evidencia, como texto, JSON o HTML imprimible ([informe de ejemplo](https://caelo.sh/reports/pocket-example)). Las comprobaciones de pago buscan vistas y funciones de Supabase que se saltan las reglas de acceso, y secretos que se comparan de una forma que permite a un atacante adivinarlos midiendo los tiempos. La revisión no prueba una aplicación en ejecución, y superarla no demuestra que la aplicación sea segura.

```sh
# Optional manual summary skill (instructions only; keep raw reports and secrets out of chat)
npx skills@1.12.2 add https://github.com/irthlabs/caelo/tree/master/plugins/caelo/skills/pocket --copy --no-telemetry
```

## Referencia del CLI, instalación y códigos de salida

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

Códigos de salida: `0` completado sin hallazgos críticos, `1` hallazgo crítico o revisión activada por una política, `2` cobertura incompleta o error, `64` uso no válido. La salida es texto plano sin códigos de color ANSI. Para analizar una carpeta que se llama igual que un subcomando (como `account`, `guard`, `passport`, `fix`, `undo`), antepón `./` (p. ej., `caelo ./account`).

## Cómo está construido

- `lib/scan.js` recorre la carpeta, recopila datos de cada archivo y los relaciona cuando ya se han leído todos. Las reglas están en `lib/rules.js` (secretos, SQL, gasto en IA), `lib/accounting.js` (cálculo de tokens y costes), `lib/access-rules.js`, `lib/candidate-rules.js` y `lib/recall-rules.js`. `lib/git.js` interpreta `.git/index`; `lib/report.js` da formato a la salida. Ninguno de estos archivos abre un socket de red.
- `lib/account-api.js` gestiona el inicio de sesión opcional, las descargas de módulos firmados y las alertas de Guard configuradas. Los análisis locales y las herramientas MCP no hacen ninguna llamada de red.
- `@modelcontextprotocol/sdk` es la única dependencia en tiempo de ejecución y solo se carga con `--mcp`.
- Ejecuta `npm test`: cada regla incluye casos positivos y negativos, límites de latencia con entradas hostiles y un autoanálisis que verifica que Caelo no notifica ningún hallazgo en su propio repositorio.

## De dónde vienen las comprobaciones de costes

La mayoría de las reglas de recuento de tokens y puntuación (`accounting`, `evals`) empezaron como errores reales que notificó quien creó Caelo y cuya corrección se integró en los proyectos originales:

- Totales de tokens que no incluían la entrada en caché: [Pipecat](https://github.com/pipecat-ai/pipecat/pull/5163), [LiveKit Agents](https://github.com/livekit/agents/pull/6663), [Haystack](https://github.com/deepset-ai/haystack-core-integrations/pull/3717), [mcp-use](https://github.com/mcp-use/mcp-use/pull/2127)
- Tokens en caché contados dos veces: [OGX](https://github.com/ogx-ai/ogx/pull/6415)
- Puntuaciones presentadas como `0.0` cuando no se había medido nada: [Inspect Evals](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2230), [CyberSecEval 4](https://github.com/UKGovernmentBEIS/inspect_evals/pull/2179), [TruLens](https://github.com/truera/trulens/pull/2738)

La mayoría de estas comprobaciones siguen desactivadas por defecto hasta que superen una evaluación ciega con un corpus. Estos proyectos no avalan a Caelo.

## Quién lo hace

Caelo es un proyecto con licencia MIT de [Irth Labs](https://www.irthlabs.com), que se dedica a la investigación y la ingeniería en ciberseguridad.

**Una vulnerabilidad solo debería tener que descubrirse una vez.**

Irth Labs también ofrece revisiones de seguridad y reparaciones hechas por personas ([solicita un App Health Check](https://www.irthlabs.com/start?service=app-health-check); abrir el enlace no envía ningún informe, ruta ni hallazgo, y nunca aparece en la salida de `--json` ni en la de CI).

La lectura de datos de Git no sale de la carpeta seleccionada para el análisis (un archivo `.git` en la raíz puede apuntar a metadatos de un worktree vinculado fuera de esa carpeta; cuando es posible una reparación, Caelo también ejecuta el Git instalado con comandos fijos de solo lectura para verificar qué archivos se ignoran). Los análisis incompletos conservan los hallazgos, informan de los huecos de cobertura, omiten la puntuación y la calificación, y terminan con el código `2`, salvo que un hallazgo crítico exija `1`.

## Muéstralo

[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)

```md
[![Scanned with Caelo](https://img.shields.io/badge/scanned%20with-Caelo-c8e630?labelColor=111111)](https://caelo.sh)
```

La insignia indica que se ejecutó un análisis; no es un certificado. Si Caelo te ayudó a detectar un error, [dale una estrella al repositorio](https://github.com/irthlabs/caelo) o abre una incidencia o un PR siguiendo [CONTRIBUTING.md](./CONTRIBUTING.md).

<details>
<summary>Cuentas, funciones alojadas opcionales y condiciones de los planes</summary>

Para analizar nunca necesitas una cuenta. Primero ves los resultados completos localmente, hayas iniciado sesión o no.

| Plan | Precio | Qué incluye |
| --- | --- | --- |
| Gratis | Gratis | Análisis locales ilimitados, resultados completos con instrucciones para corregirlos, salida en JSON, el servidor MCP |
| Quick Fix | US$39 por plan antes de impuestos | Todos los cambios aprobados de un plan de `caelo fix` para un repositorio, aplicados y comprobados en tu equipo. Cada plan adicional cuesta US$39. |
| Caelo Guard | US$249/mes antes de impuestos | Un repositorio de GitHub. Comprobaciones de CI, reglas de lanzamiento, prompts de corrección, alertas de Slack y HTTPS, y comparaciones locales del gasto en IA. |
| Caelo Pocket | US$999/mes antes de impuestos | Guard para hasta cinco repositorios de GitHub, más la revisión de lanzamiento `caelo pocket release`. Para cambiar desde Guard, escribe a arthi@caelo.sh antes de pagar. |

**Caelo Pocket** cuesta **US$999/mes antes de impuestos** e incluye Guard para hasta cinco repositorios. Las herramientas de lanzamiento forman parte del plan de pago. No están en este paquete ni en este repositorio. Caelo las descarga de caelo.sh mientras el plan está activo y comprueba su firma antes de ejecutarlas. Tu código y tu token de GitHub no se envían a caelo.sh. [Consulta la disponibilidad del plan](https://caelo.sh/pocket).

`npx caelo login` muestra un código de un solo uso que apruebas en <https://caelo.sh/account>, en **Sign in a terminal** (token de 30 días con hash, guardado con acceso exclusivo para el propietario en `%LOCALAPPDATA%\caelo\account` o `~/.config/caelo/account`; el CLI nunca ve tu contraseña). Ejecuta `caelo prompts off` o define `CAELO_NO_PROMPTS=1` para suprimir los avisos interactivos en la terminal.

</details>

## Licencia

MIT. Consulta [LICENSE](LICENSE).
