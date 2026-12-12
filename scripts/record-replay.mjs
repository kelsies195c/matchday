// Records a live model answer for replay mode: chunk timings + the checked final program.
// Usage: node scripts/record-replay.mjs <slug> "<question>" [--base http://127.0.0.1:3100]
// After a new slug, add it to replays/index.ts. Keeps only clean first-attempt answers that end with FollowUps (tries up to 3 times).
import { writeFileSync } from "node:fs";
const [slug, question] = process.argv.slice(2);
const base = process.argv.includes("--base") ? process.argv[process.argv.indexOf("--base") + 1] : "http://127.0.0.1:3100";
const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + " (Europe/Istanbul)";

for (let attempt = 1; attempt <= 3; attempt++) {
  const res = await fetch(`${base}/api/screen`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, today }) });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const chunks = [];
  let last = Date.now();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const t = dec.decode(value, { stream: true });
    text += t;
    const now = Date.now();
    chunks.push([now - last, t]);
    last = now;
  }
  const finalLine = text.split("\n").find((l) => l.startsWith("#matchday:final "));
  const final = finalLine && JSON.parse(finalLine.slice("#matchday:final ".length));
  if (!final || final.source !== "model" || (!process.argv.includes("--any") && !/FollowUps\(/.test(final.program))) {
    console.log(`attempt ${attempt}: ${final?.source ?? "no final"} ${final?.problems?.join(" | ") ?? ""}`);
    continue;
  }
  // The final (checked, root-first) program, cut into the recorded chunk sizes with the recorded gaps.
  const body = [];
  let at = 0;
  for (const [ms, t] of chunks) {
    const clean = t.split("\n").filter((l) => !l.startsWith("#matchday:")).join("\n");
    if (!clean) continue;
    const piece = final.program.slice(at, at + clean.length);
    at += clean.length;
    if (piece) body.push([ms, piece]);
  }
  if (at < final.program.length) body.push([40, final.program.slice(at)]);
  writeFileSync(new URL(`../replays/${slug}.json`, import.meta.url).pathname, JSON.stringify({ slug, question, recordedAt: new Date().toISOString(), model: "qwen3-next-80b-instruct", chunks: body, program: final.program }, null, 1) + "\n");
  console.log(`saved replays/${slug}.json: ${body.length} chunks, ${body.reduce((s, c) => s + c[0], 0)} ms`);
  console.log(final.program.split("\n").map((l) => l.slice(0, 200)).join("\n"));
  process.exit(0);
}
process.exit(1);
