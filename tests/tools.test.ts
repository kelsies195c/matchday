import { describe, expect, it } from "vitest";
import { head2head, matches, scorers, standings, team, teams, ToolError } from "@/server/tools";
import { ctx } from "./fixtures";

const ARSENAL = 57;
const BOURNEMOUTH = 1044;

describe("tools on recorded data", () => {
  it("matches today: every match of the local day, live ones flagged", async () => {
    const r = await matches({ when: "today" }, ctx());
    expect(r.rows.length).toBeGreaterThan(20);
    expect(r.live).toBeGreaterThan(0);
    expect(r.rows.every((m) => m.utcDate.startsWith("2026-12-12"))).toBe(true);
    const live = r.rows.find((m) => m.status === "live")!;
    expect(typeof live.hs).toBe("number");
    expect(r.rows.find((m) => m.status === "upcoming")!.hs).toBeNull();
  });

  it("matches upcoming in a competition stay inside the window, sorted", async () => {
    const r = await matches({ competition: "PL", when: "upcoming", days: 7 }, ctx());
    expect(r.rows.length).toBeGreaterThan(5);
    const times = r.rows.map((m) => Date.parse(m.utcDate));
    expect([...times].sort()).toEqual(times);
    expect(r.rows.every((m) => m.comp === "PL" && m.status !== "ft")).toBe(true);
  });

  it("matches recent for a team come from its side, newest first", async () => {
    const r = await matches({ team: ARSENAL, when: "recent", days: 60 }, ctx());
    expect(r.rows).toHaveLength(5);
    expect(r.rows.every((m) => m.result && m.opponent && m.opponent.id !== ARSENAL)).toBe(true);
    expect(r.rows[0].utcDate > r.rows[4].utcDate).toBe(true);
  });

  it("matches by matchday defaults to the current one", async () => {
    const r = await matches({ competition: "PL", when: "matchday" }, ctx());
    expect(r.matchday).toBe(15);
    expect(r.rows).toHaveLength(10);
    expect(r.label).toBe("Premier League · Matchday 15");
  });

  it("standings bottom slice has relegation zone and gaps to safety", async () => {
    const r = await standings({ competition: "PD", zone: "bottom", size: 6 }, ctx());
    expect(r.rows).toHaveLength(6);
    expect(r.rows.at(-1)!.pos).toBe(20);
    expect(r.rows.filter((x) => x.zone === "rel")).toHaveLength(3);
    const safe = r.rows.find((x) => x.pos === r.safePos)!;
    expect(safe.gapToSafety).toBe(0);
    expect(r.rows.at(-1)!.gapToSafety).toBeLessThanOrEqual(0);
    expect(r.rows[0].form.length).toBeGreaterThan(0);
    expect(r.rows[0].remaining).toBeGreaterThan(0);
  });

  it("standings around a team centres on it", async () => {
    const r = await standings({ team: ARSENAL }, ctx());
    expect(r.competition.code).toBe("PL");
    expect(r.rows.map((x) => x.team.id)).toContain(ARSENAL);
    expect(r.highlight).toBe(ARSENAL);
  });

  it("team: position, form, next fixture and colours", async () => {
    const r = await team({ team: ARSENAL }, ctx());
    expect(r.team.name).toBe("Arsenal");
    expect(r.team.color).toBe("#d0101b");
    expect(r.position).toBe(1);
    expect(r.form).toHaveLength(5);
    expect(r.form.every((m) => ["W", "D", "L"].includes(m.result!))).toBe(true);
    expect(r.next?.opponent?.id).toBe(BOURNEMOUTH);
    expect(r.homeRecord).toMatch(/^\d+-\d+-\d+$/);
  });

  it("head2head counts the record itself (the API's aggregates are zeros)", async () => {
    const r = await head2head({ teamA: ARSENAL, teamB: BOURNEMOUTH }, ctx());
    expect(r.found).toBe(true);
    expect(r.played).toBeGreaterThan(3);
    expect(r.aWins + r.draws + r.bWins).toBe(r.played);
    expect(r.aGoals + r.bGoals).toBeGreaterThan(0);
    expect(r.next?.status).toBe("upcoming");
  });

  it("scorers filtered by team", async () => {
    const all = await scorers({ competition: "PL" }, ctx());
    expect(all.rows).toHaveLength(10);
    expect(all.rows[0].goals).toBeGreaterThanOrEqual(all.rows[1].goals);
    const mine = await scorers({ team: ARSENAL }, ctx());
    expect(mine.rows.every((x) => x.team.id === ARSENAL)).toBe(true);
  });

  it("teams for a picker come from the snapshot", async () => {
    const r = await teams({ competition: "PL" });
    expect(r.rows).toHaveLength(20);
    expect(r.rows[0]).toHaveProperty("value");
  });

  it("rejects invented ids and competitions", async () => {
    await expect(team({ team: 999999 }, ctx())).rejects.toBeInstanceOf(ToolError);
    await expect(standings({ competition: "XYZ" }, ctx())).rejects.toThrow(/Unknown competition/);
  });

  it("labels data with its age", async () => {
    const r = await standings({ competition: "PL" }, ctx());
    expect(r.updated).toBe("2026-12-12T19:12:00.000Z");
    expect(r.stale).toBe(false);
  });
});

describe("weekend window", () => {
  it("is Friday to Monday in the fan's timezone, the current one from Friday on", async () => {
    const { weekendWindow } = await import("@/server/tools");
    const sat = Date.parse("2026-12-12T21:00:00Z"); // Saturday, Istanbul (UTC+3): Sunday 00:00
    const [a, b] = weekendWindow(sat, -180);
    expect(new Date(a).toISOString()).toBe("2026-12-10T21:00:00.000Z"); // Friday 00:00 Istanbul
    expect(b - a).toBe(4 * 86_400_000);
    const wed = Date.parse("2026-12-16T12:00:00Z");
    expect(new Date(weekendWindow(wed, 0)[0]).toISOString()).toBe("2026-12-18T00:00:00.000Z");
  });

  it("matches when weekend in a competition", async () => {
    const r = await matches({ competition: "PL", when: "weekend" }, ctx());
    expect(r.rows.length).toBeGreaterThan(5);
    expect(r.label).toBe("This weekend · Premier League");
  });

  it("a standings slice brings its clubs' next fixtures", async () => {
    const r = await standings({ competition: "PD", zone: "bottom", size: 6 }, ctx());
    const ids = new Set(r.rows.map((x) => x.team.id));
    expect(r.fixtures.length).toBeGreaterThan(0);
    expect(r.fixtures.every((m) => ids.has(m.home.id) || ids.has(m.away.id))).toBe(true);
  });
});

describe("live copies", () => {
  it("each match comes from whichever football-data URL updated it last", async () => {
    const { fixtureUpstream, NOW } = await import("./fixtures");
    const { LIVE_PATH, todayPath } = await import("@/server/tools");
    const { readFileSync } = await import("node:fs");
    const today = JSON.parse(readFileSync(new URL("../fixtures/today.json", import.meta.url), "utf8"));
    const m = today.matches.find((x: { status: string }) => x.status === "IN_PLAY");
    const older = { ...today, matches: today.matches.map((x: { id: number }) => (x.id === m.id ? { ...m, status: "TIMED", lastUpdated: "2026-12-10T00:00:00Z" } : x)) };
    const up = fixtureUpstream();
    up.seed(todayPath(NOW), older, NOW);
    up.seed(LIVE_PATH, today, NOW);
    const r = await matches({ when: "today" }, { up, now: NOW, tz: 0 });
    expect(r.rows.find((x) => x.id === m.id)!.status).toBe("live");
  });

  it("Dortmund is drawn in yellow, not black", async () => {
    const r = await team({ team: 4 }, ctx());
    expect(r.team.color).toBe("#f2c500");
  });
});
