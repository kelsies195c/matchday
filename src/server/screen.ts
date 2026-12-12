// One screen request: stream the model's program to the browser, check it, repair once, fall back.
// Also replays recorded streams with their original timing (their Queries still hit live data).

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { mergeStatements } from "@openuidev/lang-core";
import { CONTROL, extractProgram } from "../lib/program";
import { fallbackProgram, guard, repairMessage } from "./guard";
import { buildSystemPrompt } from "./prompt";

export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}
/** A streaming chat completion: yields text deltas. */
export type Complete = (messages: Message[], signal?: AbortSignal) => AsyncIterable<string>;

export type Source = "model" | "repaired" | "fallback" | "replay";
export interface Final {
  program: string;
  source: Source;
  problems: string[];
}
export const finalLine = (f: Final) => `\n${CONTROL}final ${JSON.stringify(f)}\n`;

export async function* screenStream(opts: { question: string; current?: string; today: string; complete: Complete; signal?: AbortSignal }): AsyncGenerator<string> {
  const { question, current } = opts;
  const system = buildSystemPrompt({ today: opts.today, edit: !!current });
  const user = current ? `CURRENT screen program:\n\`\`\`openui-lang\n${current}\n\`\`\`\n\nRequest: ${question}` : question;
  const messages: Message[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  const check = (reply: string) => {
    const patch = extractProgram(reply);
    return guard(current ? mergeStatements(current, patch) : patch);
  };

  let reply = "";
  for await (const t of opts.complete(messages, opts.signal)) {
    reply += t;
    yield t;
  }
  let g = check(reply);
  if (!g.fatal) return yield finalLine({ program: g.program, source: "model", problems: g.problems.map((p) => p.message) });

  // Self-heal: lang-core's and the guard's messages go back to the model once.
  const why = repairMessage(g.problems);
  console.info(`[matchday] repair round: ${why.replace(/\n/g, " ").slice(0, 300)}`);
  yield `\n${CONTROL}repair ${JSON.stringify(g.problems[0].message)}\n`;
  messages.push(
    { role: "assistant", content: reply },
    { role: "user", content: `Your program can't be shown:\n${why}\nWrite the ${current ? "patch" : "whole program"} again with these fixed, following the rules.` },
  );
  reply = "";
  for await (const t of opts.complete(messages, opts.signal)) {
    reply += t;
    yield t;
  }
  g = check(reply);
  if (!g.fatal) return yield finalLine({ program: g.program, source: "repaired", problems: g.problems.map((p) => p.message) });
  console.warn(`[matchday] fallback after repair: ${repairMessage(g.problems).slice(0, 300)}`);
  yield finalLine({ program: current || guard(fallbackProgram(question)).program, source: "fallback", problems: g.problems.map((p) => p.message) });
}

// ---------- replays ----------
export interface Replay {
  slug: string;
  question: string;
  recordedAt: string;
  model: string;
  /** [ms since the previous chunk, text] */
  chunks: [number, string][];
  program: string;
}

const REPLAY_DIR = join(process.cwd(), "replays");
let replays: Replay[] | null = null;
export function loadReplays(): Replay[] {
  if (!replays || process.env.NODE_ENV !== "production") {
    try {
      replays = readdirSync(REPLAY_DIR)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .map((f) => JSON.parse(readFileSync(join(REPLAY_DIR, f), "utf8")) as Replay);
    } catch {
      replays = [];
    }
  }
  return replays;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const findReplay = (slugOrQuestion: string) => loadReplays().find((r) => r.slug === slugOrQuestion || norm(r.question) === norm(slugOrQuestion));

/** Plays a recorded answer back with its own timing (gaps capped so it never stalls). */
export async function* replayStream(r: Replay, opts: { speed?: number; sleep?: (ms: number) => Promise<void> } = {}): AsyncGenerator<string> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)));
  const speed = opts.speed ?? 1;
  for (const [ms, text] of r.chunks) {
    await sleep(Math.min(ms, 1500) / speed);
    yield text;
  }
  // Re-checked on every play, so a replay follows today's guard rules (refresh intervals included).
  yield finalLine({ program: guard(r.program).program, source: "replay", problems: [] });
}
