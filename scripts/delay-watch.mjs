// Measures football-data.org free-tier score delay: logs when each source first shows a new score.
// football-data polled every 60 s (1 of our 10 req/min), ESPN's public scoreboard every 20 s as reference.
import { readFileSync, appendFileSync } from "node:fs";
const key = readFileSync(new URL("../../secrets/football-data.env", import.meta.url), "utf8").match(/FOOTBALL_DATA_API_KEY=(.*)/)[1].trim();
const out = new URL("../.delay/log.jsonl", import.meta.url);
const LEAGUES = ["eng.1", "esp.1", "ger.1", "ita.1", "fra.1", "ned.1", "por.1", "eng.2"];
const last = new Map();
const log = (src, name, score, extra = {}) => {
  const k = src + name;
  if (last.get(k) === score) return;
  const first = !last.has(k);
  last.set(k, score);
  appendFileSync(out, JSON.stringify({ t: new Date().toISOString(), src, name, score, first, ...extra }) + "\n");
};
const norm = (s) => s.toLowerCase().replace(/\b(fc|afc|cf|ac|sc|as|ss|sv|rc|ud|cd|rcd|ogc|losc|1\.)\b/g, "").replace(/[^a-z]/g, "").slice(0, 6);
async function fd() {
  try {
    const r = await fetch("https://api.football-data.org/v4/matches", { headers: { "X-Auth-Token": key } });
    const j = await r.json();
    for (const m of j.matches ?? []) {
      if (!["IN_PLAY", "PAUSED", "FINISHED"].includes(m.status)) continue;
      const s = `${m.score.fullTime.home ?? 0}-${m.score.fullTime.away ?? 0}`;
      log("fd", norm(m.homeTeam.shortName ?? m.homeTeam.name) + "-" + norm(m.awayTeam.shortName ?? m.awayTeam.name), s, { status: m.status, lastUpdated: m.lastUpdated });
    }
  } catch (e) { appendFileSync(out, JSON.stringify({ t: new Date().toISOString(), err: String(e) }) + "\n"); }
}
async function espn() {
  for (const l of LEAGUES) {
    try {
      const j = await (await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${l}/scoreboard`)).json();
      for (const e of j.events ?? []) {
        if (e.status.type.state === "pre") continue;
        const c = e.competitions[0];
        const h = c.competitors.find((x) => x.homeAway === "home"), a = c.competitors.find((x) => x.homeAway === "away");
        log("espn", norm(h.team.shortDisplayName) + "-" + norm(a.team.shortDisplayName), `${h.score}-${a.score}`, { clock: e.status.displayClock, state: e.status.type.state, names: `${h.team.displayName} v ${a.team.displayName}` });
      }
    } catch {}
  }
}
const end = Date.now() + 4.5 * 3600_000;
fd(); espn();
const a = setInterval(fd, 60_000), b = setInterval(espn, 20_000);
setTimeout(() => { clearInterval(a); clearInterval(b); }, end - Date.now());
