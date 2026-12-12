// Rewind mode: the recorded evening of 12 Dec 2026, from real logged changes only.
import { describe, expect, it } from "vitest";
import { rewindClock, rewindFetch, rewindSnapshot } from "@/server/rewind";
import { matches } from "@/server/tools";
import { createUpstream } from "@/server/upstream";

const T = (hhmmss: string) => Date.parse(`2026-12-12T${hhmmss}Z`);
const mcfc = (at: number) => rewindSnapshot(at).matches.find((m) => m.id === 560689)!;

describe("rewind", () => {
  it("replays Man City v Chelsea as football-data published it", () => {
    expect(mcfc(T("19:12:00")).score.fullTime).toEqual({ home: 2, away: 1 });
    expect(mcfc(T("19:14:00")).score.fullTime).toEqual({ home: 2, away: 2 });
    expect(mcfc(T("19:21:00")).score.fullTime).toEqual({ home: 2, away: 3 });
    const late = mcfc(T("19:23:00"));
    expect(late.score.fullTime).toEqual({ home: 3, away: 3 });
    expect(late.score.winner).toBe("DRAW");
  });

  it("runs the clock faster from 19:12 and stops at 20:30", () => {
    let real = 0;
    const clock = rewindClock(10, 0, () => real);
    expect(new Date(clock()).toISOString()).toBe("2026-12-12T19:12:00.000Z");
    real = 60_000;
    expect(new Date(clock()).toISOString()).toBe("2026-12-12T19:22:00.000Z");
    real = 60 * 60_000;
    expect(new Date(clock()).toISOString()).toBe("2026-12-12T20:30:00.000Z");
  });

  it("answers today's URLs from the rewind and passes the rest through, so tools see the replayed scores", async () => {
    const passed: string[] = [];
    const real = (async (u: string) => {
      passed.push(u);
      return Response.json({});
    }) as unknown as typeof fetch;
    const at = T("19:23:00");
    const up = createUpstream({ token: "t", fetchImpl: rewindFetch(() => at, real) });
    const today = await matches({ when: "today" }, { up, now: at, tz: 0 });
    const row = today.rows.find((r) => r.id === 560689)!;
    expect([row.hs, row.as, row.status]).toEqual([3, 3, "live"]);
    expect(passed).toEqual([]);
    await up.get("/competitions/PL/standings", 600_000);
    expect(passed).toEqual(["https://api.football-data.org/v4/competitions/PL/standings"]);
  });
});
