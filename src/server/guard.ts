// Checks every program before it is kept: lang-core's parser and validator, plus Matchday's own rules
// (known tools, real team ids and competition codes). Writes in missing refresh intervals.
// A fatal problem means one repair round with the model, then a safe fallback screen.

import { createParser, split, tokenize, type ASTNode, type LibraryJSONSchema } from "@openuidev/lang-core";
import spec from "../generated/spec.json";
import { refreshFor } from "../lib/tool-specs";
import { COMP, TEAMS } from "./teams";
import { TOOL_NAMES } from "./tools";

const parser = createParser(spec.schema as unknown as LibraryJSONSchema, "Screen");

export interface Problem {
  statement?: string;
  message: string;
  hint?: string;
  fatal: boolean;
}
export interface Guarded {
  program: string;
  problems: Problem[];
  fatal: boolean;
}

/** The program text out of a model reply: fenced block if any, else the whole text. */
export function extractProgram(raw: string): string {
  const fence = raw.match(/```[a-z-]*\s*\n?([\s\S]*?)(```|$)/);
  return (fence && /=/.test(fence[1]) ? fence[1] : raw).trim();
}

/** Top-level statements with their source text, using lang-core's own statement boundaries. */
export function statements(program: string): { id: string; text: string }[] {
  return split(tokenize(program)).map((s) => ({ id: s.id, text: program.slice(s.start ?? 0, s.end ?? program.length).trim() }));
}

const WHEN = new Set(["today", "live", "upcoming", "recent", "matchday"]);
const TEAM_KEYS = new Set(["team", "teamA", "teamB"]);

function literal(node: ASTNode | undefined, state: Record<string, unknown>): unknown {
  if (!node) return undefined;
  if (node.k === "Num" || node.k === "Str" || node.k === "Bool") return node.v;
  if (node.k === "Null") return null;
  if (node.k === "StateRef") return state[node.n];
  return undefined; // a reference to another value: checked by the tool at run time
}

export function guard(raw: string, opts: { final?: boolean } = {}): Guarded {
  const final = opts.final ?? true;
  const source = extractProgram(raw);
  const problems: Problem[] = [];
  const res = parser.parse(source);

  for (const e of res.meta.errors) {
    if (e.severity === "warning") continue;
    if (!final && (e.code === "missing-required" || e.code === "null-required")) continue;
    problems.push({ statement: e.statementId, message: e.message, fatal: e.code === "unknown-component" });
  }
  if (final && !/^\s*root\s*=\s*Screen\(/m.test(source)) problems.push({ message: "There is no `root = Screen(...)` statement.", hint: "Start with root = Screen(title, subtitle, [blocks]).", fatal: true });
  if (final && res.meta.unresolved.length)
    problems.push({ message: `Referenced but never defined: ${res.meta.unresolved.join(", ")}.`, hint: "Define every name you reference, or remove it from the lists.", fatal: false });

  const refresh = new Map<string, number>();
  for (const q of res.queryStatements) {
    if (!q.complete) continue;
    const tool = q.toolAST?.k === "Str" ? q.toolAST.v : null;
    if (!tool || !(TOOL_NAMES as string[]).includes(tool)) {
      problems.push({ statement: q.statementId, message: `Unknown tool ${JSON.stringify(tool)}.`, hint: `Tools: ${TOOL_NAMES.join(", ")}.`, fatal: true });
      continue;
    }
    const args = q.argsAST?.k === "Obj" ? q.argsAST.entries : [];
    let when: unknown;
    for (const [key, node] of args) {
      const v = literal(node, res.stateDeclarations);
      if (TEAM_KEYS.has(key) && v != null && v !== "" && !TEAMS.has(Number(v)))
        problems.push({ statement: q.statementId, message: `${key}: ${JSON.stringify(v)} is not a team id.`, hint: "Use a numeric id from the team list; if the club isn't listed, say so in a Note.", fatal: true });
      if (key === "competition" && typeof v === "string" && !COMP.has(v.toUpperCase()))
        problems.push({ statement: q.statementId, message: `competition: "${v}" is not a competition code.`, hint: `Codes: ${[...COMP.keys()].join(", ")}.`, fatal: true });
      if (key === "when") {
        when = v;
        if (typeof v === "string" && !WHEN.has(v)) problems.push({ statement: q.statementId, message: `when: "${v}" is not valid.`, hint: "when is today, live, upcoming, recent or matchday.", fatal: true });
      }
    }
    const secs = refreshFor(tool, when);
    if (!q.refreshAST && secs) refresh.set(q.statementId, secs);
  }

  // Write in the refresh intervals the model left out, so live screens stay live without it.
  let program = source;
  if (refresh.size && final) {
    program = statements(source)
      .map((s) => (refresh.has(s.id) && s.text.endsWith(")") ? `${s.text.slice(0, -1)}, ${refresh.get(s.id)})` : s.text))
      .join("\n");
  }
  return { program, problems, fatal: problems.some((p) => p.fatal) };
}

/** The message sent back to the model for its one repair round. */
export function repairMessage(problems: Problem[]): string {
  return problems
    .slice(0, 8)
    .map((p) => `- ${p.statement ? `${p.statement}: ` : ""}${p.message}${p.hint ? ` (${p.hint})` : ""}`)
    .join("\n");
}

/** Shown when both attempts fail: a real, live screen, plus the reason. */
export function fallbackProgram(question: string): string {
  const q = JSON.stringify(question.slice(0, 80));
  return [
    `root = Screen("Today's football", "That question didn't turn into a screen, so here is today's live board.", [sorry, live, more])`,
    `sorry = Note("Couldn't build that screen.", ${q})`,
    `today = Query("matches", {when: "today"}, {rows: []}, 60)`,
    `live = Section("Today", [ScoreCards(today.rows, "No matches today.")], true)`,
    `more = FollowUps(["Who plays this weekend in the Premier League?", "Show me the La Liga table", "Today's matches"])`,
  ].join("\n");
}
