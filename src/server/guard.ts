// Checks every program before it is kept: lang-core's parser and validator, plus Matchday's own rules
// (known tools, real team ids and competition codes). Writes in missing refresh intervals.
// A fatal problem means one repair round with the model, then a safe fallback screen.

import { createParser, split, tokenize, type ASTNode, type LibraryJSONSchema } from "@openuidev/lang-core";
import spec from "../generated/spec.json";
import { MUTATION_NAMES, refreshFor } from "../lib/tool-specs";
import { extractProgram } from "../lib/program";
import { COMP, TEAMS } from "./teams";
import { TOOL_NAMES } from "./tools";

const parser = createParser(spec.schema as unknown as LibraryJSONSchema, "Screen");
const DEFS = (spec.schema as unknown as { $defs: Record<string, { required?: string[] }> }).$defs;
/** A wrong type on a required prop drops the whole component (spec 8.2), so it is worth a repair round. */
const requiredProp = (component: string, path: string) => !!DEFS[component]?.required?.includes(path.split("/")[1] ?? "");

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

export { extractProgram };

/** Top-level statements with their source text, using lang-core's own statement boundaries. */
export function statements(program: string): { id: string; text: string }[] {
  return split(tokenize(program)).map((s) => ({ id: s.id, text: program.slice(s.start ?? 0, s.end ?? program.length).trim() }));
}

const WHEN = new Set(["today", "live", "weekend", "upcoming", "recent", "matchday"]);
const TEAM_KEYS = new Set(["team", "teamA", "teamB"]);

function literal(node: ASTNode | undefined, state: Record<string, unknown>): unknown {
  if (!node) return undefined;
  if (node.k === "Num" || node.k === "Str" || node.k === "Bool") return node.v;
  if (node.k === "Null") return null;
  if (node.k === "StateRef") return state[node.n];
  return undefined; // a reference to another value: checked by the tool at run time
}

/**
 * Blocks the model wrote but never placed: a bare `FollowUps([...])` line (no name, so the parser skips it)
 * or a named component nothing references. Both are given a name if needed and appended to root's list.
 */
export function adoptStrays(source: string): string {
  // Bare lines: text at top level that lang-core's statement splitter doesn't cover.
  const covered = split(tokenize(source)).map((st) => [st.start ?? 0, st.end ?? source.length]);
  let n = 0;
  let offset = 0;
  let program = source
    .split("\n")
    .map((l) => {
      const at = offset;
      offset += l.length + 1;
      const inside = covered.some(([a, b]) => at >= a && at < b);
      return !inside && /^[A-Z][A-Za-z]*\(.*\)\s*$/.test(l.trim()) ? `extra${++n} = ${l.trim()}` : l;
    })
    .join("\n");
  const stmts = statements(program);
  const orphans = parser.parse(program).meta.orphaned.filter((id) => {
    const st = stmts.find((s) => s.id === id);
    const used = new RegExp(`\\b${id}\\b`);
    return st && /^\w+\s*=\s*[A-Z]\w*\(/.test(st.text) && !/^\w+\s*=\s*(Query|Mutation)\(/.test(st.text) && !stmts.some((o) => o.id !== id && used.test(o.text.replace(/^\w+\s*=/, "")));
  });
  if (!orphans.length) return program;
  // The last root is the one that counts (spec 2.4).
  const at = stmts.map((s) => s.id).lastIndexOf("root");
  const root = stmts[at];
  if (!root || !/\]\s*\)\s*$/.test(root.text)) return program;
  const fixed = root.text.replace(/\s*\]\s*\)\s*$/, (end) => `${/\[\s*$/.test(root.text.replace(end, "")) ? "" : ", "}${orphans.join(", ")}])`);
  return stmts.map((s, i) => (i === at ? fixed : s.text)).join("\n");
}

/**
 * One statement per name (the later one wins, as in the spec, at the first one's place), and root first,
 * so a replayed or re-streamed screen shows its frame at once. Order doesn't change meaning.
 */
/** The root's child list: where it starts and ends in the text, and its top-level items. */
function rootList(root: string): { start: number; end: number; items: string[] } | null {
  let paren = 0;
  let bracket = 0;
  let start = -1;
  let item = "";
  const items: string[] = [];
  for (let i = 0; i < root.length; i++) {
    const c = root[i];
    if (c === '"') {
      const close = root.slice(i + 1).search(/(?<!\\)"/);
      if (close < 0) return null;
      if (start >= 0) item += root.slice(i, i + close + 2);
      i += close + 1;
      continue;
    }
    if (c === "(") paren++;
    else if (c === ")") paren--;
    if (start < 0) {
      if (c === "[" && paren === 1) start = i;
      continue;
    }
    if (c === "[" || c === "(") bracket++;
    else if ((c === "]" || c === ")") && bracket > 0) bracket--;
    else if (c === "]") {
      if (item.trim()) items.push(item.trim());
      return { start, end: i, items };
    } else if (c === "," && bracket === 0) {
      items.push(item.trim());
      item = "";
      continue;
    }
    item += c;
  }
  return null;
}

/**
 * Root first (so the screen can stream), then the root's own order fixed: filters on top, where they
 * change what's below them, and follow-up questions at the end, also after an edit appended a block.
 */
export function rootFirst(program: string): string {
  const byId = new Map<string, string>();
  for (const s of statements(program)) byId.set(s.id, s.text);
  const ids = [...byId.keys()];
  if (byId.has("root")) {
    ids.splice(ids.indexOf("root"), 1);
    ids.unshift("root");
    const root = byId.get("root")!;
    const list = rootList(root);
    if (list) {
      const kind = (item: string) => {
        const text = /^\w+$/.test(item) ? (byId.get(item) ?? "").replace(/^\w+\s*=\s*/, "") : item;
        return /^(Picker|Stepper)\(/.test(text) ? 0 : /^FollowUps\(/.test(text) ? 2 : 1;
      };
      const sorted = list.items.map((it, i) => [it, i] as const).sort((a, b) => kind(a[0]) - kind(b[0]) || a[1] - b[1]).map(([it]) => it);
      if (sorted.some((it, i) => it !== list.items[i])) byId.set("root", `${root.slice(0, list.start + 1)}${sorted.join(", ")}${root.slice(list.end)}`);
    }
  }
  return ids.map((id) => byId.get(id)!).join("\n");
}

const COMPONENTS = new Set(Object.keys(DEFS));
/** `FollowUps = ["a", "b"]` names a statement after a component; make it the component call it meant. */
export function fixComponentNamedStatements(program: string): string {
  return program.replace(/^([A-Z][A-Za-z]*)\s*=\s*(?!\1\()(.+)$/gm, (all, name: string, value: string) => (COMPONENTS.has(name) ? `${name.toLowerCase()}Auto = ${name}(${value})` : all));
}

/** Top-level arguments of a call's text "Name(a, b(c, d), [e])" -> ["a", "b(c, d)", "[e]"], or null. */
function callArgs(text: string): { head: string; args: string[] } | null {
  const open = text.indexOf("(");
  if (open < 0 || !text.trimEnd().endsWith(")")) return null;
  const body = text.slice(open + 1, text.trimEnd().length - 1);
  const args: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"') {
      const close = body.slice(i + 1).search(/(?<!\\)"/);
      if (close < 0) return null;
      cur += body.slice(i, i + close + 2);
      i += close + 1;
      continue;
    }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    if (c === "," && depth === 0) {
      args.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) args.push(cur.trim());
  return { head: text.slice(0, open + 1), args };
}

/** Where each layout part takes its list of children. */
const LIST_ARG: Record<string, number> = { Screen: 2, Section: 1, Row: 0, Versus: 2 };

/**
 * `Section("Next", FixtureList(...), true)`: one block where a list belongs. Such a component is dropped
 * by the renderer, so the guard puts the brackets in instead of spending a repair round on it.
 */
export function wrapSingleChildren(program: string): string {
  const stmts = statements(program);
  const byId = new Map(stmts.map((st) => [st.id, st.text.replace(/^\w+\s*=\s*/, "")]));
  const isBlock = (a: string) => /^[A-Z]\w*\(/.test(a) || (/^\w+$/.test(a) && /^[A-Z]\w*\(/.test(byId.get(a) ?? "") && !/^(Query|Mutation)\(/.test(byId.get(a) ?? ""));
  return stmts
    .map((st) => {
      const m = st.text.match(/^(\w+\s*=\s*)([A-Z]\w*)\(/);
      const at = m ? LIST_ARG[m[2]] : undefined;
      if (!m || at == null) return st.text;
      const call = callArgs(st.text.slice(m[1].length));
      if (!call || call.args.length <= at || !isBlock(call.args[at])) return st.text;
      call.args[at] = `[${call.args[at]}]`;
      return `${m[1]}${call.head}${call.args.join(", ")})`;
    })
    .join("\n");
}

const DATEISH = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b\d{1,2}(st|nd|rd|th)\b|\b20\d\d\b|\b\d{1,2}[/.]\d{1,2}\b/i;

/** A literal subtitle with a date in it was typed by the model, and may be wrong: drop it. */
export function dropTypedDates(program: string): string {
  return program.replace(/^(\s*root\s*=\s*Screen\(\s*"(?:[^"\\]|\\.)*"\s*,\s*)("(?:[^"\\]|\\.)*")/m, (all, head, sub) => (DATEISH.test(sub) ? `${head}null` : all));
}

export function guard(raw: string, opts: { final?: boolean } = {}): Guarded {
  const final = opts.final ?? true;
  const source = final ? rootFirst(dropTypedDates(wrapSingleChildren(adoptStrays(fixComponentNamedStatements(extractProgram(raw)))))) : extractProgram(raw);
  const problems: Problem[] = [];
  const res = parser.parse(source);

  for (const e of res.meta.errors) {
    if (e.severity === "warning") continue;
    if (!final && (e.code === "missing-required" || e.code === "null-required")) continue;
    const inline = e.code === "inline-reserved";
    const dropped = e.code === "type-mismatch" && requiredProp(e.component, e.path);
    problems.push({
      statement: e.statementId,
      message: e.message,
      hint: inline ? "Give every Query its own statement (name = Query(...)) and pass the name." : dropped ? "List props always take [...], even for one item." : undefined,
      fatal: e.code === "unknown-component" || inline || dropped,
    });
  }
  if (final && !/^\s*root\s*=\s*Screen\(/m.test(source)) problems.push({ message: "There is no `root = Screen(...)` statement.", hint: "Start with root = Screen(title, subtitle, [blocks]).", fatal: true });
  if (final && res.meta.unresolved.length) {
    // A lowercase name called like a function is an invented call; a missing name in a list just vanishes.
    const called = res.meta.unresolved.filter((n) => new RegExp(`\\b${n}\\(`).test(source));
    problems.push({
      message: `Referenced but never defined: ${res.meta.unresolved.join(", ")}.`,
      hint: called.length ? `${called.join(", ")}(...) is not a function: Query results are statements (x = Query(...)), and the only functions are the @ built-ins.` : "Define every name you reference, or remove it from the lists.",
      fatal: called.length > 0,
    });
  }

  const refresh = new Map<string, number>();
  for (const q of res.queryStatements) {
    if (!q.complete) continue;
    const tool = q.toolAST?.k === "Str" ? q.toolAST.v : null;
    if (!tool || !(TOOL_NAMES as string[]).includes(tool)) {
      const write = MUTATION_NAMES.includes(String(tool));
      problems.push({ statement: q.statementId, message: write ? `"${tool}" is a Mutation tool, not a Query.` : `Unknown tool ${JSON.stringify(tool)}.`, hint: write ? `Write ${q.statementId} = Mutation("${tool}", {team: <id>}) and fire it from a button with @Run(${q.statementId}).` : `Tools: ${TOOL_NAMES.join(", ")}.`, fatal: true });
      continue;
    }
    const args = q.argsAST?.k === "Obj" ? q.argsAST.entries : [];
    let when: unknown;
    for (const [key, node] of args) {
      const v = literal(node, res.stateDeclarations);
      if (TEAM_KEYS.has(key) && v != null && v !== "" && !TEAMS.has(Number(v)))
        problems.push({ statement: q.statementId, message: `${key}: ${JSON.stringify(v)} is not a team id.`, hint: "Use a numeric id from the team list; if the club isn't listed, the whole screen is the not-covered pattern (NotCovered and FollowUps).", fatal: true });
      if (key === "competition" && typeof v === "string" && !COMP.has(v.toUpperCase()))
        problems.push({ statement: q.statementId, message: `competition: "${v}" is not a competition code.`, hint: `Codes: ${[...COMP.keys()].join(", ")}. A competition that isn't on this list is not covered: the whole screen is then the not-covered pattern (NotCovered and FollowUps), never another league's data.`, fatal: true });
      if (key === "when") {
        when = v;
        if (typeof v === "string" && !WHEN.has(v)) problems.push({ statement: q.statementId, message: `when: "${v}" is not valid.`, hint: "when is today, live, weekend, upcoming, recent or matchday.", fatal: true });
      }
    }
    if (tool === "head2head") {
      const [a, b] = ["teamA", "teamB"].map((k) => literal(args.find(([key]) => key === k)?.[1], res.stateDeclarations));
      if (a != null && a === b) problems.push({ statement: q.statementId, message: "head2head needs two different clubs.", hint: "A screen about one club has no head2head Query; use team (form, next match) instead.", fatal: true });
    }
    const secs = refreshFor(tool, when);
    if (!q.refreshAST && secs) refresh.set(q.statementId, secs);
  }

  for (const m of res.mutationStatements ?? []) {
    const tool = m.toolAST?.k === "Str" ? m.toolAST.v : null;
    if (!tool || !MUTATION_NAMES.includes(tool)) {
      problems.push({ statement: m.statementId, message: `Mutation tool ${JSON.stringify(tool)} doesn't exist.`, hint: `The only Mutations are ${MUTATION_NAMES.join(" and ")}; read-only data is a Query.`, fatal: true });
      continue;
    }
    const args = m.argsAST?.k === "Obj" ? m.argsAST.entries : [];
    const team = args.find(([k]) => k === "team")?.[1];
    const v = literal(team, res.stateDeclarations);
    if (!team || (v != null && !TEAMS.has(Number(v))))
      problems.push({ statement: m.statementId, message: `${m.statementId}: ${tool} needs {team: <id>} with an id from the team list.`, hint: "Use the same numeric id as the club's team Query.", fatal: true });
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

/** A failed screen whose problem was a club or competition off the lists: answer "not covered". */
export const offList = (problems: { message: string }[]) => problems.some((p) => /is not a team id|is not a competition code/.test(p.message));

/** Shown when both attempts fail: a real, live screen, plus the reason. */
export function fallbackProgram(question: string, opts: { notCovered?: boolean } = {}): string {
  if (opts.notCovered)
    return [
      `root = Screen("Not covered", null, [nc, today, more])`,
      `nc = NotCovered("That club or competition", ${JSON.stringify(`You asked: “${question.slice(0, 80)}”.`)})`,
      `m = Query("matches", {when: "today"}, {rows: []}, 60)`,
      `today = Section("Today in what is covered", [ScoreCards(m.rows, "No matches today.")], true)`,
      `more = FollowUps(["Today's matches", "Show me the Premier League table", "Who plays this weekend in the Premier League?"])`,
    ].join("\n");
  const q = JSON.stringify(question.slice(0, 80));
  return [
    `root = Screen("Today's football", "That question didn't turn into a screen, so here is today's live board.", [sorry, live, more])`,
    `sorry = Note("Couldn't build that screen.", ${q})`,
    `today = Query("matches", {when: "today"}, {rows: []}, 60)`,
    `live = Section("Today", [ScoreCards(today.rows, "No matches today.")], true)`,
    `more = FollowUps(["Who plays this weekend in the Premier League?", "Show me the La Liga table", "Today's matches"])`,
  ].join("\n");
}
