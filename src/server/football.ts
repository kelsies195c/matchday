// The one upstream client of this server process, plus pre-warming of the resources most screens read.

import { COMPETITIONS } from "./teams";
import { LIVE_PATH, scorersPath, seasonPath, standingsPath, todayPath, TOOLS, ToolError, type ToolName } from "./tools";
import { rewindClock, rewindFetch } from "./rewind";
import { createUpstream, TTL, type Upstream } from "./upstream";

const g = globalThis as unknown as { __matchdayUp?: Upstream; __matchdayWarm?: number; __matchdayClock?: () => number };

/** Rewind mode replays the recorded evening of 12 Dec 2026 (see rewind.ts); off unless MATCHDAY_REWIND=1. */
export const rewinding = process.env.MATCHDAY_REWIND === "1";
export const rewindSpeed = Number(process.env.MATCHDAY_REWIND_SPEED) || 10;
/** The server's clock: real time, or the rewind's. */
export function clock(): number {
  if (!rewinding) return Date.now();
  g.__matchdayClock ??= rewindClock(rewindSpeed);
  return g.__matchdayClock();
}

export function upstream(): Upstream {
  if (!g.__matchdayUp) {
    const token = process.env.FOOTBALL_DATA_API_KEY;
    if (!token) throw new ToolError("FOOTBALL_DATA_API_KEY is not set on the server", 500);
    // 9 of the key's 10 per minute: one spare for a second client of the same key.
    g.__matchdayUp = createUpstream({
      token,
      limit: Number(process.env.FOOTBALL_DATA_PER_MINUTE) || 9,
      // the cache and the rate limit keep real time: only the data and the tools' "now" are rewound
      ...(rewinding ? { fetchImpl: rewindFetch(clock) } : {}),
    });
  }
  return g.__matchdayUp;
}

/** The big five, the Champions League: their tables and fixture lists back most screens. */
const WARM = ["PL", "PD", "BL1", "SA", "FL1", "CL"];

/**
 * Pre-warm at low priority, at most once a minute: today's matches, then tables and fixture lists of the
 * main competitions. Cached entries cost nothing, so steady state is ~2 calls/min for today plus
 * 12 per 10 min for the rest, leaving the other calls of the budget to fans' own questions.
 */
export function warm(now = clock()) {
  if (g.__matchdayWarm && now - g.__matchdayWarm < 60_000) return;
  g.__matchdayWarm = now;
  const up = upstream();
  const paths: [string, number][] = [[LIVE_PATH, TTL.live], [todayPath(now), TTL.live]];
  // MATCHDAY_WARM=light (serverless, where every instance has its own limiter): today's matches only.
  if (process.env.MATCHDAY_WARM === "light") return void paths.forEach(([p, ttl]) => up.get(p, ttl, "warm").catch(() => {}));
  for (const c of WARM) paths.push([standingsPath(c), TTL.standings]);
  for (const c of WARM) paths.push([seasonPath(c), TTL.season]);
  paths.push([scorersPath("PL"), TTL.scorers]);
  for (const [p, ttl] of paths) up.get(p, ttl, "warm").catch(() => {});
}

export async function runTool(name: string, args: Record<string, unknown>, tz: number) {
  if (!(name in TOOLS)) throw new ToolError(`Unknown tool "${name}". Tools: ${Object.keys(TOOLS).join(", ")}`, 404);
  const fn = TOOLS[name as ToolName] as (a: Record<string, unknown>, c: { up: Upstream; now: number; tz: number }) => Promise<unknown>;
  const needsUpstream = name !== "teams" && name !== "competitions";
  return fn(args, { up: needsUpstream ? upstream() : (null as unknown as Upstream), now: clock(), tz });
}

export const competitionCodes = COMPETITIONS.map((c) => c.code);
