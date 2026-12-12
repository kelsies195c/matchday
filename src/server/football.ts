// The one upstream client of this server process, plus pre-warming of the resources most screens read.

import { COMPETITIONS } from "./teams";
import { LIVE_PATH, scorersPath, seasonPath, standingsPath, todayPath, TOOLS, ToolError, type ToolName } from "./tools";
import { createUpstream, TTL, type Upstream } from "./upstream";

const g = globalThis as unknown as { __matchdayUp?: Upstream; __matchdayWarm?: number };

export function upstream(): Upstream {
  if (!g.__matchdayUp) {
    const token = process.env.FOOTBALL_DATA_API_KEY;
    if (!token) throw new ToolError("FOOTBALL_DATA_API_KEY is not set on the server", 500);
    // 9 of the key's 10 per minute: one spare for a second client of the same key.
    g.__matchdayUp = createUpstream({ token, limit: Number(process.env.FOOTBALL_DATA_PER_MINUTE) || 9 });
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
export function warm(now = Date.now()) {
  if (g.__matchdayWarm && now - g.__matchdayWarm < 60_000) return;
  g.__matchdayWarm = now;
  const up = upstream();
  const paths: [string, number][] = [[LIVE_PATH, TTL.live], [todayPath(now), TTL.live]];
  for (const c of WARM) paths.push([standingsPath(c), TTL.standings]);
  for (const c of WARM) paths.push([seasonPath(c), TTL.season]);
  paths.push([scorersPath("PL"), TTL.scorers]);
  for (const [p, ttl] of paths) up.get(p, ttl, "warm").catch(() => {});
}

export async function runTool(name: string, args: Record<string, unknown>, tz: number) {
  if (!(name in TOOLS)) throw new ToolError(`Unknown tool "${name}". Tools: ${Object.keys(TOOLS).join(", ")}`, 404);
  const fn = TOOLS[name as ToolName] as (a: Record<string, unknown>, c: { up: Upstream; now: number; tz: number }) => Promise<unknown>;
  const needsUpstream = name !== "teams" && name !== "competitions";
  return fn(args, { up: needsUpstream ? upstream() : (null as unknown as Upstream), now: Date.now(), tz });
}

export const competitionCodes = COMPETITIONS.map((c) => c.code);
