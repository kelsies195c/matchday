// Builds data/teams.json: every team of the European free-tier competitions, with ids, crests and colours.
// Run rarely (squads change only in transfer windows). Paced to stay well under 10 requests/min.
import { readFileSync, writeFileSync } from "node:fs";
const key = process.env.FOOTBALL_DATA_API_KEY ?? readFileSync(new URL("../../secrets/football-data.env", import.meta.url), "utf8").match(/FOOTBALL_DATA_API_KEY=(.*)/)[1].trim();
const COMPS = ["PL", "PD", "BL1", "SA", "FL1", "DED", "PPL", "ELC", "CL"];
const teams = new Map();
for (const c of COMPS) {
  const r = await fetch(`https://api.football-data.org/v4/competitions/${c}/teams`, { headers: { "X-Auth-Token": key } });
  if (!r.ok) { console.log(c, r.status); continue; }
  const j = await r.json();
  for (const t of j.teams) {
    const prev = teams.get(t.id);
    if (prev) { prev.comps.push(c); continue; }
    teams.set(t.id, {
      id: t.id, name: t.name, short: t.shortName || t.name, tla: t.tla, crest: t.crest,
      colors: t.clubColors ?? "", venue: t.venue ?? "", founded: t.founded ?? null,
      coach: t.coach?.name ?? "", area: t.area?.name ?? "", comps: [c],
    });
  }
  console.log(c, j.teams.length);
  await new Promise((r) => setTimeout(r, 8000));
}
writeFileSync(new URL("../data/teams.json", import.meta.url), JSON.stringify({ updated: new Date().toISOString().slice(0, 10), teams: [...teams.values()] }, null, 0) + "\n");
console.log("teams", teams.size);
