// @vitest-environment happy-dom
// The action dimension: Follow and Calendar are Mutations the screen fires; score changes of followed
// clubs raise alerts; the calendar is a valid .ics; the guard checks Mutations; "not covered" is a screen.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { fixturesAhead, TOOLS, type ToolName } from "@/server/tools";
import { fallbackProgram, guard, offList } from "@/server/guard";
import { fold, slug, toIcs } from "@/server/ics";
import { savePins } from "@/lib/client";
import { ALERT, loadFollows, matchesIn, scoreEvents, setFollow, watchResult, type ScoreEvent, type WatchedMatch } from "@/lib/follow";
import { MatchdayApp } from "@/components/MatchdayApp";
import { ctx, NOW } from "./fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = "";
});

const ARS = { id: 57, name: "Arsenal" };
const CHE = { id: 61, name: "Chelsea" };
const m = (status: string, hs: number | null, as: number | null): WatchedMatch => ({ id: 1, compName: "Premier League", status, home: ARS, away: CHE, hs, as });
const T0 = Date.parse("2026-12-19T15:00:00Z");

describe("score alerts", () => {
  const followed = new Set([57]);
  it("kick-off, a goal and full time for a followed club", () => {
    let seen = scoreEvents({}, [m("upcoming", null, null)], followed, T0).seen;
    let r = scoreEvents(seen, [m("live", 0, 0)], followed, T0 + 60_000);
    expect(r.events.map((e) => e.kind)).toEqual(["kickoff"]);
    r = scoreEvents(r.seen, [m("live", 1, 0)], followed, T0 + 120_000);
    expect(r.events).toHaveLength(1);
    expect(r.events[0].title).toBe("Goal, Arsenal: Arsenal 1–0 Chelsea");
    r = scoreEvents(r.seen, [m("ft", 1, 0)], followed, T0 + 180_000);
    expect(r.events.map((e) => e.kind)).toEqual(["ft"]);
    seen = r.seen;
    expect(scoreEvents(seen, [m("ft", 1, 0)], followed, T0 + 240_000).events).toEqual([]);
  });

  it("an older copy (fewer goals) is ignored, so a goal is never announced twice", () => {
    const a = scoreEvents({}, [m("live", 1, 0)], followed, T0).seen;
    const b = scoreEvents(a, [m("live", 0, 0)], followed, T0 + 30_000);
    expect(b.events).toEqual([]);
    expect(scoreEvents(b.seen, [m("live", 1, 0)], followed, T0 + 60_000).events).toEqual([]);
  });

  it("clubs you don't follow, first sightings and changes after a long gap stay quiet", () => {
    const a = scoreEvents({}, [m("live", 0, 0)], new Set([64]), T0).seen;
    expect(scoreEvents(a, [m("live", 1, 0)], new Set([64]), T0 + 60_000).events).toEqual([]);
    expect(scoreEvents({}, [m("live", 3, 0)], followed, T0).events).toEqual([]);
    const b = scoreEvents({}, [m("live", 0, 0)], followed, T0).seen;
    expect(scoreEvents(b, [m("ft", 2, 0)], followed, T0 + 3 * 3600_000).events).toEqual([]);
  });

  it("finds matches anywhere in a tool result", async () => {
    const t = await team57();
    const found = matchesIn(t);
    expect(found.length).toBeGreaterThan(5); // form, last, next, upcoming
    expect(found.every((x) => x.home && x.away)).toBe(true);
  });

  it("watchResult raises an in-app alert for a followed club", () => {
    vi.useFakeTimers({ now: T0, toFake: ["Date"] });
    setFollow(57, true);
    const got: ScoreEvent[] = [];
    const on = (e: Event) => got.push((e as CustomEvent<ScoreEvent>).detail);
    window.addEventListener(ALERT, on);
    watchResult({ rows: [m("live", 0, 0)] });
    vi.setSystemTime(T0 + 60_000);
    watchResult({ rows: [m("live", 0, 1)] });
    window.removeEventListener(ALERT, on);
    vi.useRealTimers();
    expect(got.map((e) => e.title)).toEqual(["Goal, Chelsea: Arsenal 0–1 Chelsea"]);
  });
});

const team57 = () => TOOLS.team({ team: 57 }, ctx());

describe("calendar file", () => {
  it("one event per fixture still to come, valid iCalendar", async () => {
    const f = await fixturesAhead({ team: 57 }, ctx());
    expect(f.rows.length).toBeGreaterThan(3);
    expect(f.rows.every((r) => Date.parse(r.utcDate) > NOW - 3 * 3600_000)).toBe(true);
    const ics = toIcs(f.team, f.rows, NOW, "https://example.test/");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.split("BEGIN:VEVENT").length - 1).toBe(f.rows.length);
    expect(ics).toContain(`UID:match-${f.rows[0].id}@matchday`);
    expect(ics).toMatch(/DTSTART(:\d{8}T\d{6}Z|;VALUE=DATE:\d{8})/);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(ics).toContain("LOCATION:Emirates Stadium");
  });

  it("escapes text and folds long lines", () => {
    const ics = toIcs({ id: 1, name: "A; B, C" }, [], NOW);
    expect(ics).toContain("X-WR-CALNAME:A\\; B\\, C fixtures (Matchday)");
    expect(fold("x".repeat(160)).split("\r\n ").map((l) => l.length)).toEqual([75, 74, 11]);
    expect(slug("Atlético Madrid")).toBe("atletico-madrid");
  });
});

describe("guard and Mutations", () => {
  const club = `root = Screen("Arsenal lately", t.competition.name, [head, acts, more])
t = Query("team", {team: 57}, {team: {}, form: []}, 60)
head = TeamHeader(t)
f = Mutation("follow", {team: 57})
cal = Mutation("calendar", {team: 57})
acts = Row([FollowButton(t, @Run(f)), CalendarButton(t, @Run(cal))])
more = FollowUps(["How is Chelsea doing?"])`;

  it("accepts the follow and calendar Mutations and leaves them out of root", () => {
    const g = guard(club);
    expect(g.fatal).toBe(false);
    expect(g.problems).toEqual([]);
    expect(g.program.split("\n")[0]).toBe(`root = Screen("Arsenal lately", t.competition.name, [head, acts, more])`);
  });

  it("an unused Mutation is not adopted into the screen", () => {
    const g = guard(club.replace("acts = Row([FollowButton(t, @Run(f)), CalendarButton(t, @Run(cal))])", "acts = Row([FollowButton(t, @Run(f))])"));
    expect(g.program.split("\n")[0]).not.toContain("cal");
  });

  it("rejects unknown Mutation tools, a Query of a Mutation tool and an unknown team id", () => {
    expect(guard(club.replace('Mutation("follow"', 'Mutation("subscribe"')).fatal).toBe(true);
    expect(guard(club.replace('cal = Mutation("calendar", {team: 57})', 'cal = Query("calendar", {team: 57}, {})')).fatal).toBe(true);
    const bad = guard(club.replace('Mutation("follow", {team: 57})', 'Mutation("follow", {team: 999999})'));
    expect(bad.fatal).toBe(true);
    expect(offList(bad.problems)).toBe(false);
  });

  it("a club off the list falls back to a Not covered screen", () => {
    const g = guard(`root = Screen("Celtic", null, [h])\nt = Query("team", {team: 732}, {team: {}})\nh = TeamHeader(t)`);
    expect(g.fatal).toBe(true);
    expect(offList(g.problems)).toBe(true);
    const fb = guard(fallbackProgram("How is Celtic doing?", { notCovered: true }));
    expect(fb.fatal).toBe(false);
    expect(fb.program).toContain("NotCovered(");
  });
});

function fakeServer() {
  const calls = { screen: 0, tools: [] as string[], calendar: 0 };
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input, "http://localhost");
    if (url.pathname === "/api/screen") {
      calls.screen++;
      throw new Error("no model in this test");
    }
    if (url.pathname === "/api/status") return Response.json({ rewind: null });
    if (url.pathname === "/api/calendar") {
      calls.calendar++;
      const f = await fixturesAhead({ team: url.searchParams.get("team") }, ctx());
      return new Response(toIcs(f.team, f.rows, NOW), { headers: { "Content-Type": "text/calendar", "Content-Disposition": 'attachment; filename="matchday-arsenal.ics"', "X-Fixture-Count": String(f.rows.length) } });
    }
    const name = url.pathname.split("/").pop() as ToolName;
    calls.tools.push(name);
    const fn = TOOLS[name] as (a: Record<string, unknown>, c: ReturnType<typeof ctx>) => Promise<unknown>;
    const body = await fn(JSON.parse(url.searchParams.get("args") ?? "{}"), ctx());
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  return calls;
}

const wait = async (host: HTMLElement, sel: string) => {
  for (let i = 0; i < 150 && !host.querySelector(sel); i++) await act(() => new Promise((r) => setTimeout(r, 20)));
  return host.querySelector(sel);
};

describe("a pinned club screen with its actions", () => {
  it("Follow puts the club on My Matchday; Calendar downloads its fixtures; neither asks the model", async () => {
    const program = guard(`root = Screen("Arsenal lately", null, [head, acts])
t = Query("team", {team: 57}, {team: {}, form: []}, 60)
head = TeamHeader(t)
f = Mutation("follow", {team: 57})
cal = Mutation("calendar", {team: 57})
acts = Row([FollowButton(t, @Run(f)), CalendarButton(t, @Run(cal))])`).program;
    savePins([{ id: "p1", title: "Arsenal lately", question: "How is Arsenal doing lately?", program, pinnedAt: 1 }]);
    const calls = fakeServer();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<MatchdayApp />));

    const follow = (await wait(host, ".act-wrap .act:not(.act--loading)")) as HTMLButtonElement;
    expect(follow.textContent).toBe("Follow Arsenal");
    await act(async () => follow.click());
    for (let i = 0; i < 50 && !loadFollows().length; i++) await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(loadFollows().map((f) => f.id)).toEqual([57]);
    expect(await wait(host, ".following .followcard .score")).not.toBeNull();
    expect(host.querySelector(".act.is-on")?.textContent).toBe("Following Arsenal");

    const cal = [...host.querySelectorAll<HTMLButtonElement>(".act")].find((b) => b.textContent === "Add fixtures to my calendar")!;
    await act(async () => cal.click());
    for (let i = 0; i < 50 && !/downloaded/.test(host.textContent ?? ""); i++) await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(calls.calendar).toBe(1);
    expect(host.textContent).toMatch(/\d+ fixtures downloaded/);
    expect(host.querySelector('a[href^="webcal://"]')).not.toBeNull();
    expect(calls.screen).toBe(0);
    await act(async () => root.unmount());
  });
});
