// Recorded football-data.org responses (fixtures/), served through a real upstream with no network.
import { readdirSync, readFileSync } from "node:fs";
import { createUpstream } from "@/server/upstream";
import { LIVE_PATH, todayPath, type ToolCtx } from "@/server/tools";

const dir = new URL("../fixtures/", import.meta.url).pathname;
/** When today.json was recorded: matches were in play. */
export const NOW = Date.parse("2026-12-12T19:12:00Z");

export function fixtureUpstream(now = NOW) {
  const up = createUpstream({
    token: "test",
    now: () => now,
    fetchImpl: (async (url: string) => {
      throw new Error(`test tried the network: ${url}`);
    }) as unknown as typeof fetch,
  });
  for (const f of readdirSync(dir)) {
    const body = JSON.parse(readFileSync(dir + f, "utf8"));
    if (f === "today.json") up.seed(LIVE_PATH, body, now);
    up.seed(f === "today.json" ? todayPath(now) : decodeURIComponent(f.replace(/\.json$/, "")), body, now);
  }
  return up;
}

export const ctx = (): ToolCtx => ({ up: fixtureUpstream(), now: NOW, tz: 0 });
