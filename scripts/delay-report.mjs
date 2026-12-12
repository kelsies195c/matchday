// Reads .delay/log.jsonl (from delay-watch.mjs) and prints, per score change, when ESPN's public
// scoreboard showed it and when football-data.org did. Usage: node scripts/delay-report.mjs
import { readFileSync } from "node:fs";
const rows = readFileSync(new URL("../.delay/log.jsonl", import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const seen = {};
for (const r of rows) if (!r.first) (seen[`${r.name} ${r.score}`] ??= {})[r.src] ??= r.t;
const out = [];
for (const [k, v] of Object.entries(seen))
  if (v.espn && v.fd) out.push({ change: k, espn: v.espn.slice(11, 19), fd: v.fd.slice(11, 19), lagMin: +((Date.parse(v.fd) - Date.parse(v.espn)) / 60000).toFixed(1) });
console.table(out);
const lags = out.map((o) => o.lagMin).sort((a, b) => a - b);
if (lags.length) console.log(`n=${lags.length} min=${lags[0]} median=${lags[lags.length >> 1]} max=${lags.at(-1)} (minutes, UTC times; fd polled every 60 s, ESPN every 20 s)`);
