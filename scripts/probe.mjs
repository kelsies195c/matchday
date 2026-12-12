// Probe football-data.org endpoints. Reads the key from the secrets file; never prints it.
import { readFileSync, writeFileSync } from "node:fs";
const env = readFileSync(new URL("../../secrets/football-data.env", import.meta.url), "utf8");
const key = env.match(/FOOTBALL_DATA_API_KEY=(.*)/)[1].trim();
const paths = process.argv.slice(2);
for (const p of paths) {
  const r = await fetch("https://api.football-data.org/v4" + p, { headers: { "X-Auth-Token": key } });
  const body = await r.text();
  const name = encodeURIComponent(p);
  if (r.ok) writeFileSync(new URL("../fixtures/", import.meta.url).pathname + name + ".json", body);
  console.log(r.status, p, body.length, "avail:", r.headers.get("x-requests-available-minute"), r.ok ? "" : body.slice(0, 200));
}
