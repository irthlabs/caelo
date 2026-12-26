// A small, deliberately leaky app used for the sample output in the README. Every key-shaped value
// is synthetic and assembled at runtime, so this file itself contains nothing a scanner would flag.
const j = (...parts) => parts.join("");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const serviceRole = j(b64({ alg: "HS256", typ: "JWT" }), ".", b64({ role: "service_role", ref: "xyzcompany" }), ".", "c2lnbmF0dXJlX3BsYWNlaG9sZGVy");
const stripe = j("sk_live_", "51H8xWpackedQ7rLkeyR4n9w2Tz6Mb8vC3dEF");
const V = "VITE_";

/** Map of relative path -> file content. */
export const demoApp = {
  "package.json": '{ "name": "my-app", "dependencies": { "@supabase/supabase-js": "^2.0.0" } }\n',
  ".gitignore": "node_modules\ndist\n",
  ".env": `VITE_SUPABASE_URL=https://xyzcompany.supabase.co\nSTRIPE_SECRET_KEY=${stripe}\n`,
  "src/lib/admin.ts": `import { createClient } from "@supabase/supabase-js";\n\nexport const admin = createClient(url, "${serviceRole}");\n`,
  "src/lib/ai.ts": `export const openaiKey = import.meta.env.${V}OPENAI_API_KEY;\n`,
  "supabase/migrations/001_init.sql": [
    "create table public.profiles (id uuid primary key, user_id uuid, bio text);",
    "alter table public.profiles enable row level security;",
    'create policy "Users manage profiles" on public.profiles for all to authenticated using (true) with check (true);',
    "",
    "create table public.invoices (id uuid primary key, user_id uuid, amount int);",
    "",
  ].join("\n"),
};

/**
 * The app the README opens with. It type-checks, signs the user in, caps its loop and records usage, and it still has
 * three real problems. The README shows these two files word for word, and a test holds both to this source.
 */
export const quietApp = {
  "package.json": '{ "name": "my-app", "dependencies": { "next": "15.1.0", "@anthropic-ai/sdk": "0.60.0", "@supabase/supabase-js": "2.47.0" } }\n',
  "app/api/agent/route.ts": `import Anthropic from "@anthropic-ai/sdk";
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
`,
  "lib/usage.ts": `import { db } from "./db";

const USD_PER_OUTPUT_TOKEN = 15 / 1_000_000;

export async function recordUsage(userId: string, usage: { output_tokens?: number }) {
  const cost = usage.output_tokens ?? 0 * USD_PER_OUTPUT_TOKEN;
  await db.from("usage").insert({ user_id: userId, cost });
}
`,
  "lib/auth.ts": `import { db } from "./db";

export async function requireUser(req: Request) {
  const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
  const { data } = await db.auth.getUser(token);
  if (!data.user) throw new Response("Unauthorized", { status: 401 });
  return data.user;
}
`,
  "lib/db.ts": `import "server-only";
import { createClient } from "@supabase/supabase-js";

export const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
`,
  "lib/tools.ts": `import type Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.ANTHROPIC_MODEL!;
export const tools: Anthropic.Tool[] = [
  { name: "lookup_invoice", description: "Read one invoice", input_schema: { type: "object", properties: { id: { type: "string" } } } },
];

export async function runTools(content: Anthropic.ContentBlock[]) {
  const calls = content.filter((block) => block.type === "tool_use");
  return calls.map((call) => ({ type: "tool_result" as const, tool_use_id: call.id, content: "No such invoice" }));
}
`,
};
