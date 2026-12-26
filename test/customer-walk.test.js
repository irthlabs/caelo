// What a new user meets when they walk through Caelo: every case here was wrong when a reviewer tried it on 25 December 2026.
// Code under test is assembled at runtime, so Caelo scanning its own repository still finds nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { scanDir } from "../lib/scan.js";

process.env.GIT_CEILING_DIRECTORIES = tmpdir();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = path.join(root, "bin", "caelo.js");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const made = [];
function fixture(files) {
  const dir = mkdtempSync(path.join(tmpdir(), "caelo-walk-"));
  made.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}
test.after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
let settings;
const run = (args, options = {}) => spawnSync(process.execPath, [bin, ...args], { encoding: "utf8", env: { ...process.env, ...ownSettings(settings ??= fixture({})), ...options.env }, cwd: options.cwd, input: options.input ?? "" });
// Settings and a sign-in are kept per person: every run here uses a temporary folder, never this computer's.
const ownSettings = (dir) => ({ LOCALAPPDATA: dir, XDG_CONFIG_HOME: dir, XDG_STATE_HOME: dir });
const j = (...parts) => parts.join("");
// The rate limit check runs in every scan; the sign-in check runs only when a scan asks for it.
const AI_ROUTE = ["ai-spend.no-rate-limit", "ai-spend.unauthenticated-route"];
const open = (files) => {
  const found = scanDir(fixture(files), { candidates: AI_ROUTE }).findings.filter((f) => AI_ROUTE.includes(f.ruleId));
  assert.equal(found.length % 2, 0, "both checks judge the same routes");
  return found.filter((f) => f.ruleId === AI_ROUTE[0]);
};

// ---- AI routes: signed webhooks and request sizes ------------------------------------------------------
const CLIENT = j('import express from "express";\nimport OpenAI from "openai";\nconst openai = new OpenAI({ apiKey: process', ".env.OPENAI_API_KEY });\nconst app = express();\n");
const AI = j("openai.chat.", 'completions.create({ model: "gpt-5-mini", messages: [{ role: "user", content: req.body.prompt }] })');
const HOOK = 'app.post("/hook", async (req, res) => {\n  const event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret);\n  res.json({ ok: event.id });\n});\n';
const CHAT = `app.post("/chat", async (req, res) => {\n  const r = await ${AI};\n  res.json(r);\n});\n`;

test("one signature check in a file counts for all of its routes, so nobody is told that a protected route is open", () => {
  const PY = j("import os\nfrom fastapi import FastAPI, Request\nfrom openai import OpenAI\napp = FastAPI()\nclient = OpenAI(api_key=os.environ", '["OPENAI_API_KEY"])\n');
  const PY_HOOK = '@app.post("/hook")\nasync def hook(request: Request):\n    verify_signature(await request.body())\n    return {}\n\n';
  const PY_CHAT = j('@app.post("/ask")\nasync def ask(request: Request):\n    data = await request.json()\n    GATE    return client.chat.', 'completions.create(model="gpt-5-mini", messages=[{"role": "user", "content": data["q"]}])\n');
  for (const [name, files] of [
    ["a limiter on a line of its own", { "server.js": CLIENT + 'const perMinute = rateLimit({ windowMs: 60000, max: 5 });\napp.post("/chat", perMinute);\n' + HOOK + CHAT }],
    ["a limiter asked in the route", { "server.js": CLIENT + 'import { bucket } from "./bucket.js";\n' + HOOK + CHAT.replace("  const r", "  await bucket.take(req.ip);\n  const r") }],
    ["a signature check inside a body parser", { "server.js": CLIENT + 'import { verifyRequest } from "./slack.js";\napp.use("/chat", express.json({ verify: verifyRequest }));\n' + HOOK + CHAT }],
    ["an app that another file mounts behind a limiter", { "app.js": CLIENT.replace("const app", "export const app") + HOOK + CHAT, "index.js": 'import express from "express";\nimport { app } from "./app.js";\nconst root = express();\nroot.use("/api", perMinute, app);\nroot.listen(3000);\n' }],
    ["a limiter asked in a Python route", { "main.py": PY + PY_HOOK + PY_CHAT.replace("GATE", "await bucket.take(request.client.host)\n") }],
    ["a limiter that another Python file adds", { "main.py": PY + PY_HOOK + PY_CHAT.replace("    GATE", ""), "serve.py": "from main import app\nfrom mw import PerMinute\napp.add_middleware(PerMinute, calls=10)\n" }],
  ]) assert.equal(open(files).length, 0, name);
});


test("turning a token's signature check off is not a signed webhook", () => {
  const py = j("import os, jwt\nfrom flask import Flask, request\nfrom openai import OpenAI\napp = Flask(__name__)\nclient = OpenAI(api_key=os.environ", '["OPENAI_API_KEY"])\n',
    '@app.route("/chat", methods=["POST"])\ndef chat():\n    data = decode_payload(request.json["t"], options={"verify_signature": False})\n',
    "    r = client.chat.", 'completions.create(model="gpt-5-mini", messages=[{"role": "user", "content": data["q"]}])\n    return r.choices[0].message.content\n');
  assert.equal(open({ "app.py": py.replace("import os, jwt", "import os") }).length, 1);
});

test("a model call that only a signed webhook reaches stays quiet", () => {
  const signedCall = HOOK.replace("  res.json", `  await ${AI};\n  res.json`);
  const viaHelper = CLIENT + `async function summarize(req) {\n  return ${AI};\n}\n` + HOOK.replace("  res.json", "  await summarize(req);\n  res.json") + 'app.get("/health", (req, res) => res.send("ok"));\n';
  const checkedInHelper = CLIENT + 'function trusted(req) {\n  return stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret);\n}\n' +
    `app.post("/hook", async (req, res) => {\n  trusted(req);\n  await ${AI};\n  res.json({});\n});\napp.get("/health", (req, res) => res.send("ok"));\n`;
  for (const [name, code] of [["in the webhook", CLIENT + signedCall + 'app.get("/health", (req, res) => res.send("ok"));\n'], ["through a local function", viaHelper], ["signature checked in a local function", checkedInHelper]])
    assert.equal(open({ "server.js": code + "app.listen(3000);\n" }).length, 0, name);
});

test("a signature check that may cover every route keeps the file quiet", () => {
  const PY = j("import os\nfrom fastapi import FastAPI, Request, Depends\nfrom openai import OpenAI\napp = FastAPI()\nclient = OpenAI(api_key=os.environ", '["OPENAI_API_KEY"])\n');
  const FLASK = PY.replace("fastapi import FastAPI, Request, Depends", "flask import Flask, request").replace("FastAPI()", "Flask(__name__)");
  const PY_AI = j("client.chat.", 'completions.create(model="gpt-5-mini", messages=[{"role": "user", "content": data["q"]}])');
  const NEXT = j('import OpenAI from "openai";\nconst openai = new OpenAI({ apiKey: process', ".env.OPENAI_API_KEY });\n");
  const CHECK = 'stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], secret)';
  const MIDDLEWARE = 'function checkGithub(req, res, next) {\n  if (!valid(req.headers["x-hub-signature-256"], req.rawBody)) return res.status(400).end();\n  next();\n}\n';
  const HEALTH = 'app.get("/health", (req, res) => res.send("ok"));\n';
  const JOB = `async (req, res) => {\n  res.json(await ${AI});\n});\n`;
  for (const [name, files] of [
    ["middleware named on the route", { "server.js": `${CLIENT}${MIDDLEWARE}app.post("/hook", checkGithub, ${JOB}${HEALTH}` }],
    ["middleware for a path", { "server.js": `${CLIENT}${MIDDLEWARE}app.use("/hooks", checkGithub);\napp.post("/hooks/a", ${JOB}${HEALTH}` }],
    ["middleware written in place", { "server.js": `${CLIENT}app.use((req, res, next) => {\n  req.event = ${CHECK};\n  next();\n});\napp.post("/hooks/a", ${JOB}${HEALTH}` }],
    ["middleware from another file", { "routes/hook.js": `${CLIENT}import { verifySignature } from "../mw.js";\nconst router = express.Router();\nrouter.use(verifySignature);\nrouter.post("/a", ${JOB}router.get("/health", (req, res) => res.send("ok"));\n` }],
    ["two webhooks, one checked by a helper Caelo does not know", { "server.js": `${CLIENT}import { trustGithub } from "./github.js";\n${HOOK}app.post("/webhooks/github", async (req, res) => {\n  await trustGithub(req);\n  res.json(await ${AI});\n});\n` }],
    ["a second check made by hand", { "server.js": `${CLIENT}${HOOK}app.post("/github", async (req, res) => {\n  if (createHmac("sha256", secret).update(req.rawBody).digest("hex") !== req.get("x-sig")) return res.sendStatus(400);\n  res.json(await ${AI});\n});\n` }],
    ["a handler with a name", { "server.js": `${CLIENT}async function handleStripe(req, res) {\n  ${CHECK};\n  res.json(await ${AI});\n}\napp.post("/hook", express.raw({ type: "*/*" }), handleStripe);\n${HEALTH}` }],
    ["a helper that calls a helper", { "server.js": `${CLIENT}function verify(req) {\n  return ${CHECK};\n}\nfunction parse(req) {\n  return verify(req).data;\n}\napp.post("/hook", async (req, res) => {\n  parse(req);\n  res.json(await ${AI});\n});\n${HEALTH}` }],
    ["a method of a class", { "server.js": `${CLIENT}class Hooks {\n  check(req) {\n    return ${CHECK};\n  }\n}\nconst hooks = new Hooks();\napp.post("/hook", async (req, res) => {\n  hooks.check(req);\n  res.json(await ${AI});\n});\n${HEALTH}` }],
    ["text at the left margin before the check", { "server.js": `${CLIENT}app.post("/hook", async (req, res) => {\n  const note = \`\nYou are a helpful\nassistant\n\`;\n  ${CHECK};\n  res.json(await ${AI});\n});\n${HEALTH}` }],
    ["the header's name at the top of a route file", { "app/api/hook/route.ts": `${NEXT}const SIG = "stripe-signature";\nexport async function GET() {\n  return new Response("ok");\n}\nexport async function POST(req) {\n  check(await req.text(), req.headers.get(SIG));\n  return Response.json(await ${AI});\n}\n` }],
    ["a wrapped export", { "app/api/hook/route.ts": `${NEXT}async function handler(req) {\n  return Response.json(await ${AI});\n}\nexport const POST = verifySignatureAppRouter(handler);\nexport async function GET() {\n  return new Response("ok");\n}\n` }],
    ["a FastAPI dependency", { "main.py": `${PY}async def github(request: Request):\n    check(request.headers["x-hub-signature-256"], await request.body())\n\n@app.get("/health")\ndef health():\n    return "ok"\n\n@app.post("/hook")\nasync def hook(data: dict, _=Depends(github)):\n    return ${PY_AI}\n` }],
    ["a FastAPI dependency beside a checked route", { "main.py": `${PY}@app.post("/one")\nasync def one(request: Request):\n    verify_signature(await request.body())\n    return "ok"\n\n@app.post("/two")\nasync def two(data: dict, _=Depends(github)):\n    return ${PY_AI}\n` }],
    ["middleware for a path, next to an ordinary webhook", { "server.js": `${CLIENT}import { requireSlack } from "./slack.js";\napp.use("/slack", requireSlack);\n${HOOK}app.post("/slack/ask", ${JOB}` }],
    ["middleware made by a call", { "server.js": `${CLIENT}app.use("/sms", twilio.webhook());\n${HOOK}app.post("/sms", ${JOB}` }],
    ["a password for the whole app", { "server.js": `${CLIENT}${HOOK}app.use(basicAuth({ users }));\n${CHAT}` }],
    ["a body parser that checks what it reads", { "server.js": `${CLIENT}app.use(express.json({ verify: (req, res, buf) => { if (!fromSlack(req, buf)) throw Error("no"); } }));\n${HOOK}${CHAT}` }],
    ["a parser and a gate in one line", { "server.js": `${CLIENT}app.use("/slack", express.json(), slackOnly);\n${HOOK}app.post("/slack/ask", ${JOB}` }],
    ["a helper that gets the request", { "server.js": `${CLIENT}${HOOK}app.post("/slack/ask", async (req, res) => {\n  if (!fromSlack(req)) return res.sendStatus(400);\n  res.json(await ${AI});\n});\n` }],
    ["a helper that throws", { "server.js": `${CLIENT}${HOOK}app.post("/ask", async (request, res) => {\n  const req = request;\n  assertFromDiscord(request);\n  res.json(await ${AI});\n});\n` }],
    ["a service that decides", { "server.js": `${CLIENT}${HOOK}app.post("/ask", async (req, res) => {\n  const d = await aj.protect(req);\n  if (d.isDenied()) return res.end();\n  res.json(await ${AI});\n});\n` }],
    ["a captcha", { "server.js": `${CLIENT}${HOOK}app.post("/ask", async (req, res) => {\n  if (!(await passedCaptcha(req.body.answer))) return res.end();\n  res.json(await ${AI});\n});\n` }],
    ["a refusal", { "server.js": `${CLIENT}${HOOK}app.post("/ask", async (req, res) => {\n  if (req.body.word !== word) return res.sendStatus(403);\n  res.json(await ${AI});\n});\n` }],
    ["a gate for a group of paths", { "server.js": `${CLIENT}app.all("/slack/*", slackOnly);\n${HOOK}app.post("/slack/ask", ${JOB}` }],
    ["a gate for a parameter", { "server.js": `${CLIENT}app.param("team", slackOnly);\n${HOOK}app.post("/slack/:team", ${JOB}` }],
    ["another file that sets the app up", { "server.js": `${CLIENT}import { setup } from "./setup.js";\nsetup(app);\n${HOOK}${CHAT}` }],
    ["a wrapper around the whole app", { "src/index.ts": `${CLIENT.replace('import express from "express"', 'import { Hono } from "hono"').replace("express()", "new Hono()")}${HOOK.replaceAll("(req, res)", "(c)").replaceAll("req.", "c.req.")}${CHAT.replace("(req, res)", "(c)").replace("req.body", "c.body")}export default { fetch(r, env) { return ok(r, env) ? app.fetch(r, env) : new Response("no"); } };\n` }],
    ["a customer looked up first", { "server.js": `${CLIENT}${HOOK}app.post("/ask", async (req, res) => {\n  const customer = await db.customers.findOne({ code: req.body.code });\n  if (!customer) return res.status(404).end();\n  res.json(await ${AI});\n});\n` }],
    ["a list of known callers", { "server.js": `${CLIENT}${HOOK}app.post("/ask", async (req, res) => {\n  if (!callers.has(req.body.caller)) return res.status(404).end();\n  res.json(await ${AI});\n});\n` }],
    ["a value that must match", { "server.js": `${CLIENT}${HOOK}app.post("/ask", async (req, res) => {\n  const { code } = req.body;\n  if (code !== CODE) return res.status(404).end();\n  res.json(await ${AI});\n});\n` }],
    ["the call only inside a check", { "server.js": `${CLIENT}${HOOK}app.post("/ask", async (req, res) => {\n  const team = await teams.find(req.body.team);\n  if (team) res.json(await ${AI});\n});\n` }],
    ["a Python lookup", { "main.py": `${FLASK}@app.post("/hook")\ndef hook():\n    verify_signature(request.data)\n    return "ok"\n\n@app.post("/ask")\ndef ask():\n    data = request.json\n    team = teams.get(data["team"])\n    if not team:\n        return "no", 404\n    return ${PY_AI}\n` }],
    ["a Flask app set up elsewhere", { "main.py": `${FLASK}from setup import init\ninit(app)\n@app.post("/hook")\ndef hook():\n    verify_signature(request.data)\n    return "ok"\n\n@app.post("/ask")\ndef ask():\n    data = request.json\n    return ${PY_AI}\n` }],
    ["a router, whose gate can be where it is mounted", { "routes/bots.js": `${CLIENT.replace("const app = express();", "const router = express.Router();")}${HOOK.replace("app.", "router.")}${CHAT.replace("app.", "router.")}export default router;\n` }],
    ["a second method of a route file with its own helper", { "app/api/bot/route.ts": `${NEXT}import { fromSlack } from "@/lib/slack";\nexport async function POST(req: Request) {\n  ${CHECK};\n  return Response.json({});\n}\nexport async function PUT(req: Request) {\n  if (!(await fromSlack(req))) return new Response("no");\n  return Response.json(await ${AI});\n}\n` }],
    ["a FastAPI middleware", { "main.py": `${PY}@app.middleware("http")\nasync def gate(request: Request, call_next):\n    if not await ok(request):\n        return None\n    return await call_next(request)\n\n@app.post("/one")\nasync def one(request: Request):\n    verify_signature(await request.body())\n    return "ok"\n\n@app.post("/two")\nasync def two(data: dict):\n    return ${PY_AI}\n` }],
    ["a FastAPI parameter whose type does the checking", { "main.py": `${PY.replace(", Depends", "")}from .deps import FromSlack\n@app.post("/one")\nasync def one(request: Request):\n    verify_signature(await request.body())\n    return "ok"\n\n@app.post("/two")\nasync def two(data: dict, _: FromSlack):\n    return ${PY_AI}\n` }],
    ["a FastAPI router with dependencies", { "main.py": `${PY}slack = APIRouter(dependencies=[Depends(from_slack)])\n@app.post("/one")\nasync def one(request: Request):\n    verify_signature(await request.body())\n    return "ok"\n\n@slack.post("/two")\nasync def two(data: dict):\n    return ${PY_AI}\n` }],
    ["a Flask helper that reads the request itself", { "main.py": `${FLASK}@app.post("/hook")\ndef hook():\n    verify_signature(request.data)\n    return "ok"\n\n@app.post("/ask")\ndef ask():\n    only_from_slack()\n    data = request.json\n    return ${PY_AI}\n` }],
    ["a Flask decorator", { "main.py": `${FLASK}def signed(f):\n    def inner(*a):\n        check(request.headers["X-Hub-Signature-256"])\n        return f(*a)\n    return inner\n\n@app.get("/health")\ndef health():\n    return "ok"\n\n@app.post("/hook")\n@signed\ndef hook():\n    data = request.json\n    return ${PY_AI}\n` }],
    ["a Flask before_request", { "main.py": `${FLASK}@app.before_request\ndef check_sig():\n    check(request.headers["X-Hub-Signature-256"])\n\n@app.get("/health")\ndef health():\n    return "ok"\n\n@app.post("/hook")\ndef hook():\n    data = request.json\n    return ${PY_AI}\n` }],
    ["a helper after an open route, used by the webhook", { "main.py": `${FLASK}@app.post("/hook")\ndef hook():\n    verify_signature(request.data)\n    return ask(request.json)\n\n@app.get("/health")\ndef health():\n    return "ok"\n\ndef ask(data):\n    return ${PY_AI}\n` }],
  ]) assert.equal(open(Object.fromEntries(Object.entries(files).map(([file, code]) => [file, code + (file === "server.js" ? "app.listen(3000);\n" : "")]))).length, 0, name);
});

test("the size of a request is not a rate limit, and a limiter with a limit is one", () => {
  const LISTEN = "app.listen(3000);\n";
  for (const parser of ['express.json({ limit: "1mb" })', "express.json({ limit: BODY_LIMIT })", "express.json({ limit })", "bodyParser.urlencoded({ extended: true, 'limit': config.bodyLimit })", 'express.raw({ type: "*/*", limit: "5mb" })'])
    assert.equal(open({ "server.js": `${CLIENT}app.use(${parser});\n${CHAT}${LISTEN}` }).length, 1, parser);
  for (const other of ["app.use(express.json(), requestSizeLimit);", 'app.use("/upload", express.raw({ type: "*/*" }), uploadLimits);'])
    assert.equal(open({ "server.js": `${CLIENT}${other}\n${CHAT}${LISTEN}` }).length, 1, other);
  for (const limiter of ['app.use("/chat", tokenBucket({ limit: 10, per: "minute" }));', "app.use(slowDown({ windowMs: 60000, delayAfter: 5, limit: 50 }));", 'app.use(express.json({ limit: "1mb" }), limiter);', "app.use(limiter);", "app.use(rateLimit({ windowMs: 60000, limit: 5 }));"])
    assert.equal(open({ "server.js": `${CLIENT}${limiter}\n${CHAT}${LISTEN}` }).length, 0, limiter);
});


test("a hostile or generated file beside a webhook check does not hold up the scan", () => {
  const head = 'import express from "express";\nimport { ask } from "./ai.js";\nconst app = express();\n';
  const hook = (n, body = "") => `app.post("/h${n}", async (req, res) => { stripe.webhooks.constructEvent(a, b, c); ${body} });\n`;
  for (const [name, code] of [
    ["one long line of calls", head + hook(1) + hook(2, "ask();".repeat(130_000))],
    ["calls outside every handler", head + Array.from({ length: 30 }, (_, i) => hook(i)).join("") + `function f() { ${"ask();".repeat(130_000)} }\n`],
    ["an opening that never closes", head + hook(1) + 'app.post("/i", (q, s) => { ask(); });\n' + "Webhook(".repeat(50_000)],
    ["the same with no signature check", head + 'app.post("/i", (q, s) => { ask(); });\n' + "Webhook(".repeat(50_000)],
    ["brackets that never close", head + hook(1) + "const a = async (((((\n".repeat(18_000)],
    ["thousands of small functions", head + hook(1) + hook(2, "ask();") + "function a() {}\n".repeat(20_000) + `function z() { ${"ask();".repeat(100_000)} }\n`],
  ]) {
    const dir = fixture({ "server.js": code }), started = performance.now();
    scanDir(dir);
    assert.ok(performance.now() - started < 6000, `${name}: ${Math.round(performance.now() - started)} ms`);
  }
});

test("long lists of names and long parameters are read to their end", () => {
  const names = (n) => Array.from({ length: n }, (_, i) => `    route_module_number_${i},\n`).join("");
  const chat = j('from fastapi import APIRouter\nfrom openai import OpenAI\nimport os\nrouter = APIRouter()\nclient = OpenAI(api_key=os.environ', '["OPENAI_API_KEY"])\n@router.post("/ask")\ndef ask(q: str):\n    return client.chat.',
    'completions.create(model="gpt-5-mini", messages=[{"role": "user", "content": q}])\n');
  const app = (n) => ({ "app/__init__.py": "", "app/routers/__init__.py": "", "app/routers/chat.py": chat, "main.py": `from fastapi import FastAPI\nfrom app.routers import (\n${names(n)}    chat,\n)\napp = FastAPI()\napp.include_router(chat.router)\n` });
  const rules = (files) => scanDir(fixture(files)).findings.map((f) => `${f.ruleId} ${f.file}:${f.line}`).sort();
  const short = rules(app(5));
  assert.ok(short.some((f) => f.startsWith("ai-reliability.no-timeout")), short.join(", "));
  for (const n of [45, 150]) assert.deepEqual(rules(app(n)), short, `${n} names`);
});

// ---- Google Maps browser keys ------------------------------------------------------------------
const KEY = j("AIza", "SyD8xK2mQ7vR4tN9wB3cF6hJ1pL5sZ0yGqE");
const google = (files) => scanDir(fixture(files)).findings.filter((f) => f.ruleId === "secrets.google-api");

const KEY2 = j("AIza", "SyB4nW8rT1yU6iO3pA9sD2fG7hJ5kL0zXcV");

test("no single file holds up a scan, whatever is in it", () => {
  const client = j('import OpenAI from "openai";\nimport Anthropic from "@anthropic-ai/sdk";\nconst openai = new OpenAI({ apiKey: process', ".env.OPENAI_API_KEY });\n");
  const env = j("process", ".env");
  const fill = (unit) => unit.repeat(Math.ceil(1_400_000 / unit.length));
  for (const [file, code] of [
    ["middleware.ts", "export function middleware(req) {}\n" + fill("function a():x ")],
    ["middleware.ts", "export function middleware(req) {}\n" + fill("function a() {x ")],
    ["middleware.ts", "export function middleware(req) {}\n" + fill("const a = [x ")],
    ["middleware.ts", "export function middleware(req) {}\n" + fill("const a:x ")],
    ["app/tools.py", "import anthropic\nclient = anthropic.Anthropic()\nclient.messages.create()\n" + fill("TOOLS = [{\n")],
    ["app/tools.py", "import anthropic\nclient = anthropic.Anthropic()\nclient.messages.create()\n" + "TOOLS = [{\n".repeat(8_500)],
    ["src/tools.ts", client + "const a = new Anthropic();\na.messages.create({})\n" + fill('const tools = [{ name: "a", input_schema: { \n')],
    ["src/prompts.ts", client + fill("const systemPrompt = `a ${x \n")],
    ["app/api/a/route.ts", `${client}const q = ${env}.A_SECRET;\n` + Array.from({ length: 40_000 }, (_, i) => `const s${i} = req.headers.ab;\n`).join("")],
    ["server.js", 'import express from "express";\nconst app = express();\n' + fill("app.use(x, ")],
    ["src/places.tsx", Array.from({ length: 10_000 }, (_, i) => `const mapsKey${i} = "${j("AIza", String(i).padStart(7, "S"), "8xK2mQ7vR4tN9wB3cF6hJ1pL5sZ0")}";\n`).join("")],
  ]) {
    const dir = fixture({ [file]: code }), started = performance.now();
    scanDir(dir);
    assert.ok(performance.now() - started < 9000, `${file} ${JSON.stringify(code.slice(-40))}: ${Math.round(performance.now() - started)} ms`);
  }
});

test("a Google key on the line that loads a map is public by design, and anywhere else the report says what a Maps key needs", () => {
  assert.deepEqual(google({
    "src/Map.tsx": `export const M = () => <APIProvider apiKey="${KEY}" region="US" />;\n`,
    "index.html": `<script src="https://maps.googleapis.com/maps/api/js?key=${KEY}"></script>\n`,
    ".env.production": `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=${KEY}\n`,
  }), []);
  const [found] = google({ "app.json": `{ "expo": { "ios": { "config": {\n  "googleMapsApiKey": "${KEY}"\n} } } }\n` });
  assert.match(found.fix, /only loads Google Maps in a web page or a phone app/);
  assert.match(found.fix, /restrict it to your site or app and to the Maps APIs/);
});

test("a Google key that also goes to Gemini is reported, wherever it stands first", () => {
  const GEMINI = j("new GoogleGenerative", `AI("${KEY}")`);
  const files = {
    "src/App.tsx": `export const M = () => <APIProvider apiKey="${KEY}" />;\nconst ai = ${GEMINI};\n`,
    "src/Two.tsx": `export const M = () => (\n  <APIProvider\n    apiKey="${KEY}">\n  </APIProvider>\n);\nconst ai = ${GEMINI};\n`,
    ".env.production": `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=${KEY}\nGEMINI_API_KEY=${KEY}\n`,
    "web/.env.production": `VITE_GOOGLE_MAPS_API_KEY=${KEY}\nGOOGLE_API_KEY=${KEY}\n`,
    "index.html": `<script src="https://maps.googleapis.com/maps/api/js?key=${KEY}"></script>\n<script>fetch("https://generativelanguage.googleapis.com/v1/models?key=${KEY}")</script>\n`,
    "src/Lines.tsx": `export const M = () => <APIProvider apiKey="${KEY}" />;\nconst ai = ${j("new GoogleGen", "AI({")}\n  apiKey: "${KEY}",\n});\n`,
    "src/firebase.ts": `const app = initializeApp({ apiKey: "${KEY}", authDomain: "a.firebaseapp.com" });\nconst ai = ${GEMINI};\n`,
    "app/.env.production": `NEXT_PUBLIC_GOOGLE_GENERATIVE_AI_API_KEY=${KEY}\n`,
  };
  assert.deepEqual([...new Set(google(files).map((f) => f.file))].sort(), Object.keys(files).sort());
  assert.equal(google({ "src/App.tsx": files["src/App.tsx"] })[0].line, 1, "the first copy of the key");
  assert.match(google({ "src/App.tsx": files["src/App.tsx"] })[0].why, /The same key stands on line 2, next to Gemini or another paid Google service\./);
  assert.equal(google({ "a.js": `const key = "${KEY}";\nconst ai = ${GEMINI};\n` })[0].line, 1, "a key that was reported before keeps its line");
  assert.deepEqual(google({ "c.tsx": `import { GoogleGenAI } from "@google/genai";\nconst ai = new GoogleGenAI({ apiKey: env.AI });\nexport const M = () => <APIProvider apiKey="${KEY}" />;\nexport const N = () => <APIProvider apiKey="${KEY}" />;\n` }), [], "a map key next to code for Gemini");
  const borrowed = `fetch("https://generativelanguage.googleapis.com/v1/models?key=${KEY}", { headers: { referer: "https://explorer.apis.google.com" } });\n`;
  assert.deepEqual(google({ "b.js": borrowed }), [], "Google's own key of its API Explorer");
});


test("a Google key that a server can use is reported, whatever it is called", () => {
  const SERVER = 'const express = require("express");\nconst app = express();\n';
  const files = {
    "index.js": `${SERVER}const GOOGLE_MAPS_API_KEY = "${KEY}";\napp.listen(3000);\n`,
    "services/geocode.js": `const axios = require("axios");\nconst GOOGLE_MAPS_API_KEY = "${KEY}";\nmodule.exports = (a) => axios.get(BASE, { params: { address: a, key: GOOGLE_MAPS_API_KEY } });\n`,
    "src/lib/geocode.ts": `import { Client } from "@googlemaps/google-maps-services-js";\nconst MAPS_KEY = "${KEY}";\nconst client = new Client({});\n`,
    "src/geo/geo.service.ts": `import { Injectable } from "@nestjs/common";\n@Injectable()\nexport class GeoService {\n  private readonly mapsApiKey = "${KEY}";\n}\n`,
    "routes/places.js": `const router = require("express").Router();\nconst MAPS_API_KEY = "${KEY}";\nmodule.exports = router;\n`,
    "app/actions.ts": `"use server";\nconst GOOGLE_MAPS_API_KEY = "${KEY}";\nexport async function geo(a: string) { return fetch(url(a, GOOGLE_MAPS_API_KEY)); }\n`,
    "app/page.tsx": `const GOOGLE_MAPS_API_KEY = "${KEY}";\nasync function save() {\n  "use server";\n  await geocode(GOOGLE_MAPS_API_KEY);\n}\nexport default () => <form action={save} />;\n`,
    "convex/geo.ts": `import { action } from "./_generated/server";\nconst GOOGLE_MAPS_API_KEY = "${KEY}";\n`,
    "config/index.js": j("module.exports = {\n  dbUrl: process", `.env.DATABASE_URL,\n  googleMapsApiKey: "${KEY}",\n};\n`),
    "server/geo.js": `const GOOGLE_MAPS_API_KEY = "${KEY}";\nfetch(url + GOOGLE_MAPS_API_KEY);\n`,
    "settings.py": `GOOGLE_MAPS_API_KEY = "${KEY}"\n`,
    "src/config.js": `export const mapsKey = "${KEY}";\n`,
    "src/keys.ts": `export const GEMINI_KEY = "${KEY}";\n`,
    "src/Both.tsx": `const keys = { googleMapsKey: "${KEY}", ai: "${KEY2}" };\nexport const B = () => <Map k={keys} />;\n`,
    "src/Ai.tsx": `import { GoogleGenerativeAI } from "@google/generative-ai";\nconst mapsKey = "${KEY}";\nconst ai = new GoogleGenerativeAI(mapsKey);\nexport const A = () => <Chat ai={ai} />;\n`,
    // A word that is common in web pages says nothing about where the key goes.
    "report.py": `import googlemaps\nfrom docx import Document\nGOOGLE_MAPS_API_KEY = "${KEY}"\ngmaps = googlemaps.Client(key=GOOGLE_MAPS_API_KEY)\ndocument = Document()\ndocument.save("a.docx")\n`,
    "src/lib/eta.ts": `const GOOGLE_MAPS_API_KEY = "${KEY}";\nexport async function eta(document: Order) {\n  document.eta = await fetch(URL, { headers: { "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY } });\n}\n`,
    "scrape.js": `const GOOGLE_MAPS_API_KEY = "${KEY}";\nconst t = await page.evaluate(() => document.title);\nawait geocode(t, GOOGLE_MAPS_API_KEY);\n`,
    "src/Loose.js": `const mapsKey = "${KEY}";\nwindow.start(mapsKey);\n`,
    // Server code in files that also hold a page.
    "pages/stores.tsx": `const GOOGLE_MAPS_API_KEY = "${KEY}";\nexport async function getServerSideProps() {\n  const r = await fetch(URL, { headers: { "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY } });\n  return { props: { places: await r.json() } };\n}\nexport default function Page() {\n  return <APIProvider apiKey={GOOGLE_MAPS_API_KEY} />;\n}\n`,
    "src/pages/a.astro": `---\nconst GOOGLE_MAPS_KEY = "${KEY}";\nconst r = await fetch(U, { headers: { "X-Goog-Api-Key": GOOGLE_MAPS_KEY } });\n---\n<script>window.x = 1;</script>\n`,
    "app/routes/geo.tsx": `export async function action({ request }) {\n  return geocode(request, { googleMapsKey: "${KEY}" });\n}\n`,
    "config/production.json": `{ "googleMaps": { "apiKey": "${KEY}" } }\n`,
    "server/config.json": `{ "port": 80, "googleMaps": { "apiKey": "${KEY}" }, "ios": { "config": { "googleMapsApiKey": "${KEY}" } } }\n`,
    // The letters "map" in a longer word, and a key that also goes to a model.
    ".env.production": `VITE_MINDMAP_AI_KEY=${KEY}\n`,
    ".env.local": `REACT_APP_SITEMAP_KEY=${KEY}\n`,
    "src/roadmap.ts": `export const cfg = { VITE_ROADMAP_AI_KEY: "${KEY}" };\n`,
    "src/Mixed.tsx": `import { askAI } from "./ai";\nconst GOOGLE_MAPS_KEY = "${KEY}";\nexport const A = () => <APIProvider apiKey={GOOGLE_MAPS_KEY}><button onClick={() => askAI(GOOGLE_MAPS_KEY, "hi")}>go</button></APIProvider>;\n`,
    // The reviewer's cases of 25 December 2026: a server that only looks like an app's settings, and names that only look like Maps.
    "push/app.js": `const express = require("express");\nconst { Expo } = require("expo-server-sdk");\nconst config = {\n  googleMaps: { apiKey: "${KEY}" },\n};\nexpress().listen(3000);\n`,
    "app/src/main/res/values/keys.xml": `<resources>\n  <string name="mindmaps_ai_key">${KEY}</string>\n</resources>\n`,
    "src/own.ts": `import { Loader as MapsLoader } from "@googlemaps/js-api-loader";\nimport { Loader } from "@acme/llm";\nconst l = new Loader({ apiKey: "${KEY}" });\n`,
    "job.py": `GATSBY_MAPS_API_KEY = "${KEY}"\nclient = googlemaps.Client(key=GATSBY_MAPS_API_KEY)\n`,
    "src/shared.tsx": `export const MAPS_KEY = "${KEY}";\nexport const A = () => <APIProvider apiKey={MAPS_KEY} />;\n`,
    "src/llm.ts": `import { Loader } from "@googlemaps/js-api-loader";\nllm.setOptions({\n  model: "flash",\n  apiKey: "${KEY}",\n});\n`,
    "src/Other.tsx": `export const A = () => (\n  <Chat\n    model="flash"\n    token="${KEY}">\n  </Chat>\n);\n`,
  };
  assert.deepEqual([...new Set(google(files).map((f) => f.file))].sort(), Object.keys(files).sort());
});

// ---- What the report says ------------------------------------------------------------------------
test("the report names what the free scan leaves out, and says a leaked key needs a person", () => {
  const project = fixture({ ".env": j("PAY=sk_", "live_", "51HvK2mQ7vR4tN9wB3cF6hJ1pL5sZ0yGqEaTbUcVd\n") });
  execFileSync("git", ["init", "-q", project]);
  const leaky = run([project]);
  for (const part of ["pages and API routes with no sign-in check", "webhooks with no signature check", "secrets passed to the browser in next.config", "database rules that are open to everyone"])
    assert.ok(leaky.stdout.includes(part), part);
  assert.match(leaky.stdout, /An edit cannot undo a leaked key: replace it yourself with the provider\./);
  assert.doesNotMatch(run([fixture({ "a.js": "export const a = 1;\n" })]).stdout, /leaked key/);
  assert.doesNotMatch(read("desktop-extension/manifest.json"), /missing access controls/);
});

test("a file too large to read is named, and one that Git ignores does not spoil the scan", () => {
  const big = "x".repeat(1_600_000);
  const partial = run([fixture({ "a.js": "1;\n", "data/export.json": big })]);
  assert.equal(partial.status, 2);
  assert.match(partial.stdout, /coverage gap: file_size \(1\)\. Larger than 1\.5 MB, so not read: data\/export\.json/);
  const project = fixture({ "a.js": "1;\n", ".gitignore": "data/\n", "data/export.json": big });
  execFileSync("git", ["init", "-q", project]);
  const ignored = run([project]);
  assert.equal(ignored.status, 0);
  assert.match(ignored.stdout, /note: Git ignores 1 file larger than 1\.5 MB, so Caelo did not read it: data\/export\.json/);
  assert.deepEqual(JSON.parse(run([project, "--json"]).stdout).coverage.ignoredLargeFiles, ["data/export.json"]);
  assert.match(ignored.stdout, /Solid \(100\/100\)/);
});

test("code that was not read always leaves the scan incomplete, ignored by Git or not", () => {
  const code = j('const k = "sk_', "live_", '51HvK2mQ7vR4tN9wB3cF6hJ1pL5sZ0yGqEaTbUcVd";\n') + "// x\n".repeat(320_000);
  for (const [name, files, git] of [
    ["a list of ignored files but no repository", { ".gitignore": "server.js\n", "a.js": "1;\n", "server.js": code }, false],
    ["ignored data but no repository", { ".gitignore": "data/\n", "a.js": "1;\n", "data/export.json": code }, false],
    ["ignored code in a repository", { ".gitignore": "public/js/\n", "a.js": "1;\n", "public/js/app.js": code }, true],
    ["ignored server code in a repository", { ".gitignore": "main.py\n", "a.js": "1;\n", "main.py": code }, true],
  ]) {
    const dir = fixture(files);
    if (git) execFileSync("git", ["init", "-q", dir]);
    const r = run([dir]);
    assert.equal(r.status, 2, name);
    assert.match(r.stdout, /coverage gap: file_size \(1\)/, name);
    assert.doesNotMatch(r.stdout, /Solid|badge/i, name);
  }
});

test("a large data file is passed over only when Git itself would ignore it", () => {
  const big = '{"a":1}\n'.repeat(200_000);
  const repo = (files, ...options) => { const dir = fixture({ "a.js": "1;\n", ...files }); execFileSync("git", ["init", "-q", ...options, dir]); return dir; };
  const add = (dir, ...files) => { execFileSync("git", ["-C", dir, "-c", "core.autocrlf=false", "add", "-f", ...files], { stdio: "ignore" }); return dir; };
  const status = (dir) => scanDir(dir).status;
  assert.equal(status(repo({ ".gitignore": "data.json\n", "data.json": big })), "completed");
  assert.equal(status(repo({ ".gitignore": "\uFEFFdata.json  \r\n", "data.json": big })), "completed", "a byte order mark, trailing spaces and a Windows line end are not part of a rule");
  assert.equal(status(add(repo({ ".gitignore": "logs/\n", "logs/b.json": big }), "a.js")), "completed");
  assert.equal(status(repo({ ".gitignore": " data.json\n", "data.json": big })), "partial", "a space before a name is part of the name");
  const sha256 = add(repo({ ".gitignore": "data.json\nlogs/\n", "data.json": big }, "--object-format=sha256"), "data.json", "a.js");
  assert.equal(status(sha256), "partial", "tracked in a repository with longer hashes");
  assert.equal(status(add(repo({ ".gitignore": "logs/\n", "logs/b.json": big }, "--object-format=sha256"), "a.js", ".gitignore")), "completed");
  assert.equal(status(repo({ ".gitignore": "run.txt\n", "run.txt": "#!/usr/bin/env node\n" + big })), "partial", "a script is code whatever its name");
  const empty = fixture({ "a.js": "1;\n", ".gitignore": "data.json\n", "data.json": big });
  mkdirSync(path.join(empty, ".git"));
  assert.equal(status(empty), "partial", "an empty .git folder is no repository");
  const renamed = add(repo({ ".gitignore": "*.json\n", "Export.json": big }), "Export.json");
  renameSync(path.join(renamed, "Export.json"), path.join(renamed, "x"));
  renameSync(path.join(renamed, "x"), path.join(renamed, "export.json"));
  // Where names differ by case, Git no longer knows this file; everywhere else it is the tracked one.
  assert.equal(status(renamed), /^.D /.test(execFileSync("git", ["-C", renamed, "status", "--porcelain", "-uno"], { encoding: "utf8" })) ? "completed" : "partial");
});

test("a .env file that Git tracks or does not ignore is reported", () => {
  const env = `STRIPE_SECRET_KEY=${j("sk", "_live_", "51HvK2mQ7vR4tN9wB3cF6hJ1pL5sZ0yGqEaTbUcVd")}\n`;
  for (const [name, ignore, options, tracked] of [["tracked", ".env\n", [], true], ["tracked, longer hashes", ".env\n", ["--object-format=sha256"], true], ["a space before the rule", " .env\n", [], false]]) {
    const dir = fixture({ ".gitignore": ignore, ".env": env, "a.js": "1;\n" });
    execFileSync("git", ["init", "-q", ...options, dir]);
    if (tracked) execFileSync("git", ["-C", dir, "add", "-f", ".env", "a.js"], { stdio: "ignore" });
    assert.ok(scanDir(dir).findings.some((f) => f.file === ".env" && f.severity !== "info" && f.severity !== "low"), name);
  }
});

test("the command that takes an env file out of Git runs no code from the folder's name", () => {
  const env = `STRIPE_SECRET_KEY=${j("sk", "_live_", "51HvK2mQ7vR4tN9wB3cF6hJ1pL5sZ0yGqEaTbUcVd")}\n`;
  for (const [name, want] of [["app", "git rm --cached -- app/.env"], ["my app", 'git rm --cached -- "my app/.env"'], ["a$(Write-Output INJECTED)", "git rm --cached -- <path>"], ["b\u201c;Write-Output INJECTED;\u201c", "git rm --cached -- <path>"]]) {
    const dir = fixture({ "a.js": "1;\n", [`${name}/.env`]: env });
    execFileSync("git", ["init", "-q", dir]);
    execFileSync("git", ["-C", dir, "add", "-f", "."], { stdio: "ignore" });
    assert.equal(/git rm --cached -- .*/.exec(run(["--fix", dir], { env: ownSettings(fixture({})) }).stdout)?.[0], want, name);
  }
});

test("a repair preview and a Passport mention the large file that Git ignores", () => {
  const project = fixture({ "a.js": "1;\n", ".gitignore": "data/\n", "data/export.json": "x".repeat(1_600_000) }), env = ownSettings(fixture({}));
  execFileSync("git", ["init", "-q", project]);
  const preview = run(["--fix", project], { env });
  assert.equal(preview.status, 0, `status ${preview.status}, signal ${preview.signal}, ${preview.error ?? preview.stderr}`);
  assert.match(preview.stdout, /Git ignores 1 file larger than 1\.5 MB, so Caelo did not read it: data\/export\.json/);
  assert.match(run(["passport", project, "--project", "Shop", "--out", path.join(fixture({}), "p.json")], { env }).stdout, /Git ignores 1 file larger than 1\.5 MB, so Caelo did not read it: data\/export\.json/);
});

test("a linked home folder can keep repair plans and Passports, and a linked Caelo folder cannot", () => {
  const link = (target, at) => { symlinkSync(target, at, process.platform === "win32" ? "junction" : "dir"); return at; };
  const project = fixture({ "a.js": "1;\n" }), refused = /cannot be applied or used by its identifier/;
  const passport = (env) => run(["passport", project, "--project", "Shop", "--out", path.join(fixture({}), "p.json")], { env });
  const linked = link(fixture({}), path.join(fixture({}), "home"));
  // The second one does not exist yet, as on a new computer.
  for (const base of [linked, path.join(linked, ".local", "state")]) {
    const env = ownSettings(base), preview = run(["--fix", project], { env });
    assert.equal(preview.status, 0, preview.stderr);
    assert.doesNotMatch(preview.stdout, refused, base);
    const made = passport(env);
    assert.equal(made.status, 0, made.stderr);
  }
  const outside = fixture({});
  link(fixture({}), path.join(outside, "caelo"));
  assert.match(run(["--fix", project], { env: ownSettings(outside) }).stdout, refused);
  assert.notEqual(passport(ownSettings(outside)).status, 0);
});

test("applying the ignore rule without an activation code says that none arrived", () => {
  const project = fixture({ ".env": "A=1\n", "a.js": "1;\n" }), r = run(["--apply-fix", project], { env: ownSettings(fixture({})) });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /No activation code arrived on standard input, so nothing was changed/);
});

test("a long list of unread files is counted in full", () => {
  const big = "x".repeat(1_600_000), logs = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`logs/${i}.log`, big]));
  assert.match(run([fixture({ "a.js": "1;\n", ...logs })]).stdout, /file_size \(60\)\. Larger than 1\.5 MB, so not read: [^\n]* and 55 more/);
  const ignored = fixture({ "a.js": "1;\n", ".gitignore": "logs/\n", ...logs });
  execFileSync("git", ["init", "-q", ignored]);
  assert.match(run([ignored]).stdout, /Git ignores 60 files larger than 1\.5 MB/);
});

test("a folder with nothing to read says so and what to do", () => {
  const empty = run([fixture({})]);
  assert.equal(empty.status, 0);
  assert.match(empty.stdout, /Nothing was checked\. Point Caelo at the folder that holds your code\./);
});

test("an experimental check is marked, and a misspelled one is reported", () => {
  const dir = fixture({ "firestore.rules": "service cloud.firestore {\n  match /databases/{d}/documents {\n    match /{doc=**} { allow read, write: if true; }\n  }\n}\n", "firebase.json": '{"firestore":{"rules":"firestore.rules"}}\n', "a.js": 'import { getFirestore } from "firebase/firestore";\nconst db = getFirestore();\n' });
  const marked = run([dir], { env: { CAELO_CANDIDATE_RULES: "firebase.open-rule" } });
  assert.match(marked.stdout, /^- Firebase rule lets anyone write \[experimental\]$/m);
  const typo = run([dir], { env: { CAELO_CANDIDATE_RULES: "firebase.open-rules" } });
  assert.match(typo.stderr, /CAELO_CANDIDATE_RULES: no check is called firebase\.open-rules\. This was an ordinary scan\./);
  assert.equal(run([dir, "--json"], { env: { CAELO_CANDIDATE_RULES: "firebase.open-rules" } }).stdout.trimStart()[0], "{");
  assert.match(run([dir], { env: { CAELO_CANDIDATE_RULES: "secrets.publik-key" } }).stderr, /no check is called secrets\.publik-key/);
  // Every name the README gives, every family of checks and every check that already runs is a name we know.
  for (const known of ["accounting", "idor", "evals", "ai-spend.no-rate-limit", "ai-spend", "secrets.google-api", "secrets.public-key"])
    assert.doesNotMatch(run([dir], { env: { CAELO_CANDIDATE_RULES: known } }).stderr, /no check is called/, known);
});

// ---- Commands a new user tries --------------------------------------------------------------------
test("help words and near misses get help, not a missing folder", () => {
  assert.match(run(["help"]).stdout, /^usage:/);
  assert.equal(run(["help"]).status, 0);
  const prompts = run(["prompts"]);
  assert.equal(prompts.status, 64);
  assert.match(prompts.stderr, /caelo prompts on, or caelo prompts off/);
  const unknown = run(["--bogus"]);
  assert.equal(unknown.status, 64);
  assert.ok(unknown.stderr.split("\n").length < 6, "the mistake is not buried under the whole help");
  assert.match(unknown.stderr, /unknown option: --bogus[\s\S]*caelo --help/);
  for (const name of ["claude-code", "vs-code", "gemini-cli"]) assert.equal(JSON.parse(run(["connect", name]).stdout) && 0, 0, name);
  const holder = fixture({ "help/a.js": "1;\n" });
  assert.match(run(["help"], { cwd: holder }).stdout, /1 file examined/, "a real folder with that name is still scanned");
});

test("caelo prompts changes the setting only when it is asked to, and nothing else", () => {
  const dir = fixture({ "prompts/a.js": "1;\n" }), home = fixture({}), env = ownSettings(home);
  const extra = run(["prompts", "on", "x"], { env });
  assert.equal(extra.status, 64);
  assert.deepEqual(readdirSync(home), [], "a mistyped command writes nothing");
  assert.equal(JSON.parse(run(["prompts", "--json"], { cwd: dir, env }).stdout).examined, 1, "a folder called prompts is still scanned");
  assert.equal(run(["prompts", "off"], { cwd: dir, env }).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(path.join(home, "caelo", "account", "settings.json"), "utf8")), { prompts: false });
});

test("a suggested command is safe to paste in Bash and in PowerShell, or leaves the folder to the reader", async () => {
  const { folder } = await import("../lib/command.js");
  assert.equal(folder("my app"), '"my app"');
  // PowerShell reads curly quotes as quotes, and a backslash before the last quote hides it from Bash.
  for (const name of ["a\u201c; echo X #b", "a\u201d; echo X", "a\u201e; echo X", "my app\\", 'a"b', "a$(x)", "a`x`", "%PATH%", "a!b", "a\nb"]) assert.equal(folder(name), "<path>", name);
  assert.equal(folder("C:\\my app\\src"), '"C:\\my app\\src"');
  assert.equal(folder("~"), '"~"', "a folder with this name, not the home folder");
  // In Bash two backslashes in quotes become one, and then this is no network folder.
  if (process.platform === "win32") assert.equal(folder("\\\\srv\\my share"), '"//srv/my share"');
});

test("no message shows the code that should have filled it in", () => {
  for (const file of readdirSync(path.join(root, "lib"), { recursive: true }).map(String).filter((f) => f.endsWith(".js")))
    assert.doesNotMatch(read(path.join("lib", file)), /[?:(,=+]\s*"(?:[^"\\`\n]|\\.)*\$\{(?:CAELO|folder)/, file);
});

test("under npx every usage text starts its commands with npx", () => {
  const env = { npm_command: "exec", CAELO_GUARD_TOKEN: "", GITHUB_REPOSITORY: "" };
  for (const args of [["connect", "nope"], ["pocket"], ["passport"], ["guard", "verify"], ["guard", "heartbeat"], ["guard", "draft", "--help"], ["guard", "ci", "--nope"], ["guard", "spend", "--nope"], ["--fix", "--nope"], ["prompts"]]) {
    const r = run(args, { env }), text = r.stdout + r.stderr;
    for (const [, before] of text.matchAll(/^(?:usage:)?(.*?)\bcaelo (?:connect|pocket|passport|guard|prompts|login|--fix|--badge)\b/gm)) assert.match(before, /npx $/, args.join(" ") + ": " + text.slice(0, 300));
    assert.match(text, /npx caelo/, args.join(" "));
  }
});

test("under npx the next command to type starts with npx", () => {
  const dir = fixture({ "a.js": "1;\n" });
  assert.match(run(["account"], { env: { npm_command: "exec", ...ownSettings(dir) } }).stdout, /Run npx caelo login/);
  assert.match(run(["account"], { env: { npm_command: "", ...ownSettings(dir) } }).stdout, /Run caelo login/);
  assert.match(run(["--help"]).stdout, /With npx, start each command with npx caelo/);
});

test("commands that need Guard say so, with the price and where to get it", () => {
  const env = { CAELO_GUARD_TOKEN: "", GITHUB_REPOSITORY: "" };
  for (const args of [["guard", "watch"], ["guard", "weekly"], ["guard", "baseline"], ["guard", "init"], ["guard", "spend"]]) {
    const r = run(args, { env });
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /Caelo Guard is US\$249\/month before tax for one GitHub repository: https:\/\/caelo\.sh\/features#guard/, args.join(" "));
  }
  for (const args of [["guard", "verify"], ["guard", "heartbeat"]]) {
    const r = run(args, { env });
    assert.equal(r.status, 64);
    assert.match(r.stderr, new RegExp(`usage: caelo guard ${args[1]} <receipt file> <signer fingerprint>`));
  }
  const missing = run(["guard", "ci", fixture({ "a.js": "1;\n" }), "--summary", path.join(tmpdir(), "caelo-no-such-folder", "x.md")], { env });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /The summary file could not be written\. Create its folder first/);
});

test("the paid step of a repair says what it costs, and a run without a grant says why nothing changed", () => {
  const dir = fixture({ ".env": j("PAY=sk_", "live_", "51HvK2mQ7vR4tN9wB3cF6hJ1pL5sZ0yGqEaTbUcVd\n"), "a.js": "1;\n" });
  execFileSync("git", ["init", "-q", dir]);
  const preview = run(["--fix", dir]);
  assert.match(preview.stdout, /Quick Fix, US\$39 once for this whole plan: https:\/\/caelo\.sh\/fix#/);
  assert.doesNotMatch(preview.stdout, /<path>/, "every command shown can be pasted");
  const apply = run(["--fix", dir, "--apply"]);
  assert.equal(apply.status, 2);
  assert.match(apply.stderr, /No activation code arrived on standard input, so nothing was changed\.[\s\S]*https:\/\/caelo\.sh\/fix/);
  const machine = run(["--fix", dir, "--apply", "--json"]);
  assert.equal(machine.status, 2);
  assert.deepEqual([JSON.parse(machine.stdout).applied, JSON.parse(machine.stdout).error], [[], "grant_required"]);
});

// ---- Assistants -----------------------------------------------------------------------------------
test("an assistant is told which tools only read and that running a Guard policy needs Guard", async () => {
  const requests = [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/list" }];
  const out = run(["--mcp"], { input: requests.map((r) => JSON.stringify(r)).join("\n") + "\n" }).stdout.trim().split("\n").map((l) => JSON.parse(l));
  const tools = out.find((m) => m.id === 2).result.tools;
  for (const tool of tools) assert.equal(tool.annotations?.readOnlyHint, true, tool.name);
  assert.match(tools.find((t) => t.name === "guard_policy").description, /Running a policy needs Caelo Guard \(US\$249\/month before tax\)/);
  assert.match(tools.find((t) => t.name === "passport_summary").description, /Free\./);
});

// ---- Plans ------------------------------------------------------------------------------------------
test("plan notes: Pocket's price is before tax, nothing unbuyable is offered and a Guard customer is told how to move", async () => {
  const { guardNote, pocketNote } = await import("../lib/after-scan.js");
  const { planNote } = await import("../lib/account-cli.js");
  const { POCKET_ABOUT } = await import("../lib/pocket-cli.js");
  const move = pocketNote({ tier: "guard", guard: { maxRepos: 1 }, pocket: { available: true } });
  assert.match(move, /US\$999\/month before tax/);
  assert.match(move, /Email arthi@caelo\.sh to move from Guard\. Do not pay for Pocket before we reply\./);
  assert.match(POCKET_ABOUT, /US\$999\/month before tax/);
  for (const ruleId of ["supabase.rls-not-enabled", "secrets.x"])
    assert.match(guardNote({ status: "completed", findings: [{ severity: "high", ruleId }] }), /Caelo Pocket covers up to five\./);
  assert.match(planNote({ state: "refunded" }, "Pocket"), /Your Pocket payment was refunded, so Pocket is off/);
  const late = planNote({ state: "active", renews: false, paidUntil: 1893456000, paymentDue: true }, "Guard");
  assert.match(late, /Your latest payment is not confirmed yet\. Guard stays on until 2030-01-01/);
  for (const file of ["README.md", "docs/guard-ci.md", "lib/after-scan.js", "lib/account-cli.js"])
    assert.doesNotMatch(read(file), /planned and not on sale/, file);
});

test("a file name that cannot be used for a receipt or a Passport says which rule it broke", () => {
  const project = fixture({ "a.js": "export const a = 1;\n" }), out = fixture({ "taken.json": "{}\n" });
  const tried = (file) => run(["passport", project, "--release", "v1", "--project", "Example", "--out", file], { env: { LOCALAPPDATA: out, XDG_STATE_HOME: out } });
  assert.match(tried(path.join(out, "taken.json")).stderr, /already exists\. Choose a new file name/);
  assert.match(tried(path.join(out, "missing", "a.json")).stderr, /folder does not exist/);
  assert.match(tried(path.join(project, "a.json")).stderr, /outside the project/);
});

test("the Claude Desktop extension holds exactly the files of this version", () => {
  const zip = readFileSync(path.join(root, "desktop-extension", "caelo.mcpb"));
  const packed = new Map();
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  for (let i = 0, at = zip.readUInt32LE(end + 16); i < zip.readUInt16LE(end + 10); i++) {
    const [method, size, nameSize, extra, note, local] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const name = zip.toString("utf8", at + 46, at + 46 + nameSize);
    at += 46 + nameSize + extra + note;
    if (name !== "manifest.json" && !(name.startsWith("node_modules/caelo/") && !name.endsWith("/"))) continue;
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    packed.set(name.replace("node_modules/caelo/", ""), (method === 8 ? inflateRawSync(data) : data).toString("utf8").replaceAll("\r\n", "\n"));
  }
  const { files } = JSON.parse(read("package.json"));
  const left = new Set(files.filter((f) => f.startsWith("!")).map((f) => f.slice(1)));
  const own = ["bin", "lib", "docs"].flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => path.relative(root, path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join("/")))
    .filter((f) => !left.has(f) && (!f.startsWith("docs/") || /^docs\/(?:guard-[^/]*\.(?:md|mjs|yml)|caelo-guard\.yml)$/.test(f)));
  assert.deepEqual([...packed.keys()].filter((f) => f !== "manifest.json").sort(), [...own, "README.md", "LICENSE", "package.json"].sort());
  // The README on GitHub can get new wording without a new build. The plans and their prices cannot.
  const plans = (text) => text.split("\n").filter((line) => /^\|.*US\$\d/.test(line));
  assert.equal(plans(packed.get("README.md")).length, 3);
  assert.deepEqual(plans(packed.get("README.md")), plans(read("README.md").replaceAll("\r\n", "\n")));
  packed.delete("README.md");
  for (const [name, text] of packed)
    assert.ok(text === read(name === "manifest.json" ? "desktop-extension/manifest.json" : name).replaceAll("\r\n", "\n"), `${name} in caelo.mcpb is from another build: repack it`);
});

test("an assistant hears about a file that was not read, in every tool that scans", async () => {
  const { planFixes, checkFixes, passportSummary, roast } = await import("../lib/mcp.js");
  const project = fixture({ "a.js": "1;\n", ".gitignore": "data/\n", "data/export.json": "x".repeat(1_600_000) }), dir = fixture({});
  execFileSync("git", ["init", "-q", project]);
  const answer = (result) => result.content.at(-1).text;
  assert.match(answer(roast(project)), /data\/export\.json/);
  assert.deepEqual(JSON.parse(answer(planFixes(project, { dir }))).notReadBecauseGitIgnoresThem, ["data/export.json"]);
  assert.deepEqual(JSON.parse(answer(checkFixes(project, { findings: [{ ruleId: "secrets.google-api", file: "a.js" }] }, { dir }))).notReadBecauseGitIgnoresThem, ["data/export.json"]);
  assert.equal(JSON.parse(answer(passportSummary(project))).largeFilesNotReadBecauseGitIgnoresThem, 1);
});

test("every price in the tool and its documents says it is before tax, for all three plans", () => {
  const files = ["README.md", "bin/caelo.js", ...["docs", "lib", "plugins"].flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true })
    .map((file) => dir + "/" + String(file).replaceAll("\\", "/")).filter((file) => /\.(js|md|json)$/.test(file)))];
  const wrong = files.flatMap((file) => read(file).split("\n").filter((line) => /US\$(39|249|999)(?!\d)/.test(line))
    .filter((line) => !/before tax/.test(line) || /US\$(249|999)(?!\/month before tax)/.test(line)).map((line) => file + ": " + line.trim().slice(0, 120)));
  assert.deepEqual(wrong, []);
  assert.deepEqual(files.filter((file) => /Tax may be added/.test(read(file))), []);
});
