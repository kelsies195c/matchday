// Typed-question eval: 25 questions a fan might type, including clubs and leagues the free data doesn't
// have. Each one goes to a running Matchday server's /api/screen (the real model), then every Query in the
// returned program is run once through /api/tools (the server's own cache and 9-a-minute queue).
// Run it against a local `next start`, not the hosted demo (hosted limits are for judges).
//
// Usage: node scripts/eval.mjs [--base http://127.0.0.1:3100] [--out docs/evals] [--only 1,5,20]
// Writes <out>/eval-<date>.md (the table) and <out>/eval-<date>.json (every answer as the model returned it).
import { mkdirSync, writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const base = opt("--base", "http://127.0.0.1:3100");
const outArg = opt("--out", "docs/evals");
const outDir = outArg.startsWith("/") ? `${outArg}/` : new URL(`../${outArg}/`, import.meta.url).pathname;
const only = opt("--only", "")
  .split(",")
  .filter(Boolean)
  .map(Number);

/** kind: club (one club: expects Follow + Calendar), two (two clubs: expects Follow), board (league/day: no actions), not (not covered). */
const QUESTIONS = [
  ["How are Liverpool doing?", "club"],
  ["Is Real Madrid in form?", "club"],
  ["When do Barcelona play next?", "club"],
  ["Napoli's next games", "club"],
  ["PSG this season", "club"],
  ["Galatasaray in the Champions League", "club"],
  ["Ajax results lately", "club"],
  ["Benfica form", "club"],
  ["Inter or Milan, who is better this season?", "two"],
  ["Compare Man City and Chelsea", "two"],
  ["Premier League table", "board"],
  ["Who's top of the Bundesliga?", "board"],
  ["Serie A relegation battle", "board"],
  ["How many goals has Haaland scored?", "board"],
  ["Top scorers in La Liga", "board"],
  ["What's on today?", "board"],
  ["Champions League fixtures this week", "board"],
  ["Ligue 1 matchday 16", "board"],
  ["Brasileirão table", "board"],
  ["How is Celtic doing?", "not"],
  ["MLS standings", "not"],
  ["Süper Lig table", "not"],
  ["Boca Juniors next match", "not"],
  ["Serie B table", "not"],
  ["FA Cup results", "not"],
];

const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + " (Europe/Istanbul)";

async function ask(question) {
  const t0 = Date.now();
  const res = await fetch(`${base}/api/screen`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, today }) });
  if (!res.ok) return { error: `HTTP ${res.status}`, ms: Date.now() - t0 };
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = "";
  let first = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += dec.decode(value, { stream: true });
    if (first == null && /\n/.test(text)) first = Date.now() - t0;
  }
  const line = text.split("\n").find((l) => l.startsWith("#matchday:final "));
  const final = line ? JSON.parse(line.slice("#matchday:final ".length)) : null;
  return { raw: text.split("\n").filter((l) => !l.startsWith("#matchday:final ")).join("\n"), final, firstLineMs: first, ms: Date.now() - t0, repaired: text.includes("#matchday:repair ") };
}

/** The literal args of each Query, with $variables replaced by their declared defaults. Non-literal args are skipped. */
function queries(program) {
  const vars = Object.fromEntries([...program.matchAll(/^\$(\w+)\s*=\s*(.+)$/gm)].map(([, k, v]) => [k, v.trim()]));
  const out = [];
  for (const [, id, tool, args] of program.matchAll(/^(\w+)\s*=\s*Query\(\s*"(\w+)"\s*,\s*(\{[^{}]*\})/gm)) {
    const json = args.replace(/\$(\w+)/g, (_, k) => vars[k] ?? "null").replace(/([{,]\s*)(\w+)\s*:/g, '$1"$2":');
    try {
      out.push({ id, tool, args: JSON.parse(json) });
    } catch {
      out.push({ id, tool, args: null });
    }
  }
  return out;
}

const hasData = (body) => {
  if (!body || typeof body !== "object") return false;
  if (Array.isArray(body.rows)) return body.rows.length > 0;
  if (body.team && typeof body.team === "object") return Boolean(body.team.name);
  return Object.keys(body).length > 0;
};

const PARTS = /\b(TeamHeader|FormStrip|ScoreCards?|FixtureList|TableSlice|Versus|StatBar|H2HRecord|Metric|Tag|Table|Text|Note|NotCovered|Picker|Stepper|FollowButton|CalendarButton|FollowUps)\(/g;

const rows = [];
const answers = [];
const list = QUESTIONS.map((q, i) => [i + 1, ...q]).filter(([n]) => !only.length || only.includes(n));
for (const [n, question, kind] of list) {
  const a = await ask(question);
  const program = a.final?.program ?? "";
  const parts = [...new Set([...program.matchAll(PARTS)].map((m) => m[1]))];
  const qs = queries(program);
  const data = [];
  for (const q of qs) {
    if (!q.args) {
      data.push({ ...q, status: "skipped" });
      continue;
    }
    // A cold cache under the 10-a-minute limit answers 503 "busy" after 8 s; the screen retries by itself,
    // so the eval does too (up to 4 times, 20 s apart) and records how many tries it took.
    let r;
    let tries = 0;
    do {
      if (tries) await new Promise((res) => setTimeout(res, 20_000));
      tries++;
      r = await fetch(`${base}/api/tools/${q.tool}?args=${encodeURIComponent(JSON.stringify(q.args))}&tz=-180`);
    } while (r.status === 503 && tries < 4);
    const body = await r.json().catch(() => null);
    data.push({ id: q.id, tool: q.tool, args: q.args, status: r.status, tries, rows: hasData(body) });
  }
  const follow = /Mutation\(\s*"follow"/.test(program) && parts.includes("FollowButton");
  const calendar = /Mutation\(\s*"calendar"/.test(program) && parts.includes("CalendarButton");
  const notCovered = parts.includes("NotCovered");
  const dataOk = data.every((d) => d.status === 200 || d.status === "skipped");
  const filled = data.filter((d) => d.status === 200).every((d) => d.rows);
  const source = a.final?.source ?? (a.error ? `error ${a.error}` : "no final");
  const usable = ["model", "repaired"].includes(source) || (kind === "not" && notCovered);
  const checks = {
    club: usable && follow && calendar && dataOk && !notCovered,
    two: usable && follow && dataOk && !notCovered && parts.includes("Versus"),
    board: usable && dataOk && !notCovered && qs.length > 0,
    not: usable && notCovered && !qs.some((q) => q.tool === "team" || q.tool === "head2head"),
  };
  const pass = checks[kind];
  rows.push({ n, question, kind, source, ms: a.ms, firstLineMs: a.firstLineMs, parts, queries: qs.length, dataOk, filled, follow, calendar, notCovered, pass });
  answers.push({ n, question, kind, ...a, data });
  console.log(`${pass ? "PASS" : "FAIL"} ${String(n).padStart(2)} [${kind}] ${question} :: ${source}, ${(a.ms / 1000).toFixed(1)} s, ${parts.join(" ")}${dataOk ? "" : " DATA-ERROR"}`);
}

const date = new Date().toISOString().slice(0, 10);
mkdirSync(outDir, { recursive: true });
const sum = (f) => rows.filter(f).length;
const byKind = (k) => rows.filter((r) => r.kind === k);
const med = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const yes = (b) => (b ? "yes" : "no");
const md = [
  `# Typed-question eval, ${date}`,
  "",
  `${rows.length} questions typed into a local \`next start\` with the live model (\`scripts/eval.mjs\`). Every Query in each`,
  "answer was then run once through `/api/tools` against live football-data.org data. Answers are kept as the model",
  `returned them in [eval-${date}.json](eval-${date}.json).`,
  "",
  "What counts as a pass:",
  "",
  "- **club** (one club): a usable screen with both actions, Follow and Calendar, as Mutations, and every Query answering.",
  "- **two** (two clubs): Versus plus a Follow action, every Query answering.",
  "- **board** (a league, a day, a player's goals): a usable screen and every Query answering. Actions are allowed but not",
  "  asked for (the prompt says tables have none; the Follow and Calendar columns show when the model added them anyway).",
  "- **not** (a club or league the free tier doesn't have): the Not covered screen and no guessed team Query.",
  "",
  "## Result",
  "",
  `- **${sum((r) => r.pass)} of ${rows.length} pass.** club ${byKind("club").filter((r) => r.pass).length}/${byKind("club").length}, two ${byKind("two").filter((r) => r.pass).length}/${byKind("two").length}, board ${byKind("board").filter((r) => r.pass).length}/${byKind("board").length}, not covered ${byKind("not").filter((r) => r.pass).length}/${byKind("not").length}.`,
  `- First try ${sum((r) => r.source === "model")}, after the repair round ${sum((r) => r.source === "repaired")}, fallback screen ${sum((r) => r.source === "fallback")}.`,
  `- Every Query answered (HTTP 200) on ${sum((r) => r.dataOk)} of ${rows.length} screens; on ${sum((r) => r.filled)} every answer had rows.`,
  `- Time to the finished program (the model's stream; the data then loads from the Queries): median ${(med(rows.map((r) => r.ms)) / 1000).toFixed(1)} s, slowest ${(Math.max(...rows.map((r) => r.ms)) / 1000).toFixed(1)} s. First finished line: median ${(med(rows.map((r) => r.firstLineMs ?? r.ms)) / 1000).toFixed(1)} s.`,
  "",
  "| # | Question | Kind | Source | Time | Follow | Calendar | Not covered | Queries OK | Parts | Pass |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ...rows.map((r) => `| ${r.n} | ${r.question} | ${r.kind} | ${r.source} | ${(r.ms / 1000).toFixed(1)} s | ${yes(r.follow)} | ${yes(r.calendar)} | ${yes(r.notCovered)} | ${r.dataOk ? `${r.queries}/${r.queries}` : "no"}${r.dataOk && !r.filled ? " (some empty)" : ""} | ${r.parts.join(", ")} | ${r.pass ? "**pass**" : "fail"} |`),
  "",
  "Rerun: start the app (`npm run build && scripts/start-local.sh start`), then `node scripts/eval.mjs`.",
  "",
].join("\n");
writeFileSync(`${outDir}eval-${date}.md`, md);
writeFileSync(`${outDir}eval-${date}.json`, JSON.stringify({ date, base: base.replace(/\/\/[^/]+/, "//local"), today, rows, answers }, null, 1) + "\n");
console.log(`\n${sum((r) => r.pass)}/${rows.length} pass. Wrote ${outDir}eval-${date}.md`);
