// POST /api/screen {question, current?, today, replay?}: streams a screen program (text/plain).
// Model text streams as it arrives; control lines (#matchday:...) mark a repair round and the final,
// checked program. With no model configured, preset questions replay recorded answers.
import OpenAI from "openai";
import { CONTROL } from "@/lib/program";
import { guard, fallbackProgram } from "@/server/guard";
import { findReplay, finalLine, replayStream, screenStream, type Complete } from "@/server/screen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOTAL_MS = 90_000;
const IDLE_MS = 25_000;

let client: OpenAI | null = null;
const modelOn = () => Boolean(process.env.OPENUI_LLM_API_KEY);
function getClient() {
  client ??= new OpenAI({ apiKey: process.env.OPENUI_LLM_API_KEY, baseURL: process.env.OPENUI_LLM_API_BASE || undefined });
  return client;
}

const complete: Complete = async function* (messages, signal) {
  const stream = await getClient().chat.completions.create(
    { model: process.env.OPENUI_LLM_MODEL || "qwen3-next-80b-instruct", stream: true, temperature: 0.2, max_tokens: 2400, messages },
    { signal },
  );
  for await (const chunk of stream) {
    const t = chunk.choices?.[0]?.delta?.content;
    if (t) yield t;
  }
};

let calls = 0;

// ponytail: in-memory per-IP limit (per server instance); a shared store if one instance isn't enough.
const PER_IP_HOUR = Number(process.env.MATCHDAY_LIMIT_PER_IP_HOUR) || 40;
const hits = new Map<string, number[]>();
function overLimit(ip: string, now = Date.now()) {
  const recent = (hits.get(ip) ?? []).filter((t) => t > now - 3600_000);
  if (recent.length >= PER_IP_HOUR) return true;
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.delete(hits.keys().next().value!);
  return false;
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 300) : "";
  if (!question) return Response.json({ error: "Ask a question" }, { status: 400 });
  const current = typeof body.current === "string" && body.current.length < 12_000 ? body.current : "";
  const today = typeof body.today === "string" && body.today.length < 80 ? body.today : new Date().toDateString();

  // Presets replay a recorded stream; any question replays when there is no model to ask.
  const replay = !current && (body.replay === true || !modelOn()) ? findReplay(question) : undefined;
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());
  const total = setTimeout(() => abort.abort(), TOTAL_MS);

  let gen: AsyncGenerator<string>;
  if (replay) gen = replayStream(replay);
  else if (!modelOn()) {
    gen = (async function* () {
      yield finalLine({ program: guard(fallbackProgram(question)).program.replace("That question didn't turn into a screen", "The live model is off in this demo; try a preset question"), source: "fallback", problems: ["no model configured"] });
    })();
  } else if (overLimit(req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local")) {
    return Response.json({ error: "That's a lot of questions for one hour. The preset questions still work, and pinned screens keep updating." }, { status: 429 });
  } else {
    const n = ++calls;
    console.log(`[matchday] model call #${n}${current ? " (edit)" : ""}: ${question.slice(0, 80)}`);
    gen = screenStream({ question, current, today, complete, signal: abort.signal });
  }

  const enc = new TextEncoder();
  const out = new ReadableStream<Uint8Array>({
    async start(controller) {
      let idle = setTimeout(() => abort.abort(), IDLE_MS);
      try {
        for await (const t of gen) {
          clearTimeout(idle);
          idle = setTimeout(() => abort.abort(), IDLE_MS);
          controller.enqueue(enc.encode(t));
        }
      } catch (err) {
        const why = abort.signal.aborted ? "timeout" : "provider";
        console.error(`[matchday] screen stream failed: ${why} ${(err as Error).message?.slice(0, 120)}`);
        controller.enqueue(enc.encode(`\n${CONTROL}error ${why}\n`));
      } finally {
        clearTimeout(idle);
        clearTimeout(total);
        controller.close();
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(out, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
