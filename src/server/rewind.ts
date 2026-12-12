// Rewind mode (MATCHDAY_REWIND=1): the evening of 12 Dec 2026 played again from recorded football-data.org
// data, at MATCHDAY_REWIND_SPEED× (default 10); restart the server to play it again. The /matches snapshot recorded at 19:12 UTC is the start;
// each real score change logged that evening (data/rewind-2026-12-12.json) lands when football-data
// published it. Every other request still goes to the live API. Nothing is invented: it exists so the
// "score card updates with no model call" path can be shown when no match is being played.

import base from "../../fixtures/today.json";
import log from "../../data/rewind-2026-12-12.json";
import { BASE } from "./upstream";

interface Change {
  at: string;
  id: number;
  home: number;
  away: number;
  status: string;
}
type Raw = { id: number; status: string; lastUpdated: string; score: { winner: string | null; fullTime: { home: number | null; away: number | null } } };

const FROM = Date.parse(log.from);
const TO = Date.parse(log.to);

/** The replayed clock: starts at 19:12 UTC when first read, runs `speed` times faster, stops at 20:30. */
export function rewindClock(speed: number, startedAt = Date.now(), realNow: () => number = Date.now) {
  return () => Math.min(TO, FROM + (realNow() - startedAt) * speed);
}

/** football-data's /matches response as it stood at `at`. */
export function rewindSnapshot(at: number) {
  const matches = structuredClone(base.matches) as unknown as Raw[];
  const byId = new Map(matches.map((m) => [m.id, m]));
  for (const c of log.changes as Change[]) {
    if (Date.parse(c.at) > at) break;
    const m = byId.get(c.id);
    if (!m) continue;
    m.status = c.status;
    m.lastUpdated = c.at;
    m.score.fullTime = { home: c.home, away: c.away };
    m.score.winner = c.home > c.away ? "HOME_TEAM" : c.home < c.away ? "AWAY_TEAM" : "DRAW";
  }
  return { ...base, matches };
}

/** A fetch that answers the two "today" URLs from the rewind and passes everything else through. */
export function rewindFetch(clock: () => number, real: typeof fetch = fetch): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const path = url.startsWith(BASE) ? url.slice(BASE.length) : url;
    if (path === "/matches" || path.startsWith("/matches?dateFrom=")) return Response.json(rewindSnapshot(clock()));
    return real(input, init);
  }) as typeof fetch;
}

export const REWIND = { from: log.from, to: log.to, changes: log.changes.length };
