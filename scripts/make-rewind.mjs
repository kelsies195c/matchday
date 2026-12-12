// Builds data/rewind-2026-12-12.json: the real football-data.org score and status changes logged by
// delay-watch.mjs on the evening of 12 Dec 2026, matched to match ids in fixtures/today.json (the
// /matches response recorded at 19:12 UTC that evening). Rewind mode replays them on that snapshot.
// Usage: node scripts/make-rewind.mjs
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url).pathname;
const base = JSON.parse(readFileSync(`${root}fixtures/today.json`, "utf8"));
const norm = (s) => s.toLowerCase().replace(/\b(fc|afc|cf|ac|sc|as|ss|sv|rc|ud|cd|rcd|ogc|losc|1\.)\b/g, "").replace(/[^a-z]/g, "").slice(0, 6);
const ids = new Map(base.matches.map((m) => [`${norm(m.homeTeam.shortName ?? m.homeTeam.name)}-${norm(m.awayTeam.shortName ?? m.awayTeam.name)}`, m.id]));

const changes = [];
for (const line of readFileSync(`${root}.delay/log.jsonl`, "utf8").trim().split("\n")) {
  const r = JSON.parse(line);
  if (r.src !== "fd" || r.first) continue;
  const id = ids.get(r.name);
  if (!id) {
    console.log("no match id for", r.name);
    continue;
  }
  const [home, away] = r.score.split("-").map(Number);
  // When football-data published it (lastUpdated), not when our poller noticed.
  changes.push({ at: r.lastUpdated, id, home, away, status: r.status });
}
changes.sort((a, b) => a.at.localeCompare(b.at));
const out = { from: "2026-12-12T19:12:00Z", to: "2026-12-12T20:30:00Z", base: "fixtures/today.json", changes };
writeFileSync(`${root}data/rewind-2026-12-12.json`, JSON.stringify(out, null, 1) + "\n");
console.log(`${changes.length} changes, ${out.from} to ${out.to}`);
