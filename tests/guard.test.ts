import { describe, expect, it } from "vitest";
import { fallbackProgram, guard, repairMessage, statements } from "@/server/guard";
import { buildSystemPrompt } from "@/server/prompt";

const good = `root = Screen("Arsenal lately", t.competition.name, [head, more])
t = Query("team", {team: 57}, {team: {}, form: []})
head = Section("Form", [TeamHeader(t), FormStrip(t.form)])
more = FollowUps(["Arsenal v Bournemouth"])`;

describe("guard", () => {
  it("accepts a valid program and writes in the refresh interval", () => {
    const g = guard(good);
    expect(g.fatal).toBe(false);
    expect(g.problems).toEqual([]);
    expect(g.program).toContain(`t = Query("team", {team: 57}, {team: {}, form: []}, 60)`);
  });

  it("keeps a refresh the model wrote", () => {
    const g = guard(good.replace("form: []})", "form: []}, 120)"));
    expect(g.program).toContain("form: []}, 120)");
  });

  it("strips markdown fences", () => {
    expect(guard("Here:\n```openui-lang\n" + good + "\n```").fatal).toBe(false);
  });

  it("flags an invented team id, also through a $variable", () => {
    expect(guard(good.replace("team: 57", "team: 424242")).fatal).toBe(true);
    const viaState = good.replace("team: 57", "team: $club") + "\n$club = 99999";
    const g = guard(viaState);
    expect(g.fatal).toBe(true);
    expect(repairMessage(g.problems)).toMatch(/not a team id/);
  });

  it("flags unknown components, tools and competitions with hints", () => {
    const g = guard(good.replace("TeamHeader(t)", "Carousel(t)"));
    expect(g.fatal).toBe(true);
    expect(guard(good.replace('"team"', '"players"')).problems[0].hint).toMatch(/matches, standings/);
    expect(guard(good.replace("{team: 57}", '{competition: "MLS"}')).fatal).toBe(true);
  });

  it("needs root = Screen", () => {
    expect(guard(`x = Text("hi")`).fatal).toBe(true);
  });

  it("splits statements on lang-core boundaries (multi-line calls stay whole)", () => {
    const s = statements(`root = Screen("A", null, [\n  a,\n  b\n])\na = Text("x")`);
    expect(s.map((x) => x.id)).toEqual(["root", "a"]);
    expect(s[0].text).toContain("b\n])");
  });

  it("the fallback screen is itself valid", () => {
    expect(guard(fallbackProgram("who is the best goalkeeper")).fatal).toBe(false);
  });

  it("the system prompt is generated from the library and lists real ids", () => {
    const p = buildSystemPrompt({ today: "Saturday, December 19, 2026" });
    expect(p).toContain("TableSlice(");
    expect(p).toContain("57 Arsenal");
    expect(p).toContain("head2head");
  });
});

describe("guard repairs", () => {
  it("a Query inside a component call is a repair round", () => {
    const g = guard(`root = Screen("T", null, [s])\ns = Section("x", [TableSlice(Query("standings", {competition: "PL"}, {rows: []}))])`);
    expect(g.fatal).toBe(true);
    expect(repairMessage(g.problems)).toMatch(/own statement/);
  });

  it("adopts a bare FollowUps line and unplaced blocks into root", () => {
    const g = guard(`root = Screen("T", null, [a])\na = Text("x")\nb = Section("y", [Text("z")])\nFollowUps(["Next?"])`);
    expect(g.fatal).toBe(false);
    expect(g.program).toMatch(/root = Screen\("T", null, \[a, b, extra1\]\)/);
    expect(g.program).toContain('extra1 = FollowUps(["Next?"])');
  });
});

describe("guard cleanups", () => {
  it("leaves the items of a multi-line call alone", () => {
    const g = guard(`root = Screen("T", null, [\n  vs\n])\nvs = Versus(a, b, [\n  StatBar("Points", a.points, b.points)\n])\na = Query("team", {team: 5}, {team: {}})\nb = Query("team", {team: 4}, {team: {}})`);
    expect(g.program).not.toContain("extra");
    expect(g.fatal).toBe(false);
  });

  it("drops a typed date from the subtitle", () => {
    expect(guard(`root = Screen("Weekend", "Saturday 13 & Sunday 14 December", [a])\na = Text("x")`).program).toContain('Screen("Weekend", null, [a])');
    expect(guard(`root = Screen("Fight", "Bottom seven with points gaps", [a])\na = Text("x")`).program).toContain("Bottom seven");
  });
});

describe("root first", () => {
  it("moves root to the top", () => {
    const g = guard(`a = Text("x")\nroot = Screen("T", null, [a])`);
    expect(g.program.startsWith("root = Screen")).toBe(true);
  });
});

describe("guard: drops that need a repair", () => {
  it("a single child where a list is required is put in brackets, no repair round", () => {
    const g = guard(`root = Screen("T", null, [a, b])\na = Section("x", Text("y, z"), true)\nl = FixtureList(m.rows, "day")\nm = Query("matches", {when: "today"}, {rows: []})\nb = Section("Next", l)`);
    expect(g.fatal).toBe(false);
    expect(g.program).toContain(`a = Section("x", [Text("y, z")], true)`);
    expect(g.program).toContain(`b = Section("Next", [l])`);
  });
  it("a single non-block value is still a repair round", () => {
    const g = guard(`root = Screen("T", null, [a])\na = Section("x", "just text")`);
    expect(g.fatal).toBe(true);
    expect(repairMessage(g.problems)).toMatch(/\[\.\.\.\]/);
  });
  it("a head-to-head of a club with itself is a repair round", () => {
    const g = guard(`root = Screen("T", null, [r])\nh = Query("head2head", {teamA: 610, teamB: 610}, {rows: []})\nr = H2HRecord(h)`);
    expect(g.fatal).toBe(true);
  });
  it("an invented function call", () => {
    const g = guard(`root = Screen("T", null, [b])\nb = Picker("C", competitions().rows, $comp)`);
    expect(g.fatal).toBe(true);
    expect(repairMessage(g.problems)).toMatch(/not a function/);
  });
  it("a missing name in a list is fine", () => {
    expect(guard(`root = Screen("T", null, [a, ghost])\na = Text("x")`).fatal).toBe(false);
  });
});

describe("guard: model slips fixed in code", () => {
  it("FollowUps = [...] becomes a FollowUps block on the screen; duplicates collapse", () => {
    const g = guard(`root = Screen("A", null, [a])\na = Text("x")\nroot = Screen("A", null, [a])\nFollowUps = ["Next?"]`);
    expect(g.fatal).toBe(false);
    expect(g.program.match(/^root =/gm)).toHaveLength(1);
    expect(g.program).toContain('followupsAuto = FollowUps(["Next?"])');
    expect(g.program).toMatch(/root = Screen\("A", null, \[a, followupsAuto\]\)/);
  });
});

describe("guard: two roots", () => {
  it("adopts strays into the root that counts (the last one)", () => {
    const g = guard(`root = Screen("A", null, [q])\nq = Query("matches", {when: "today"}, {rows: []})\nlist = FixtureList(q.rows)\nroot = Screen("A", null, [list])\nFollowUps(["Next?"])`);
    expect(g.program.split("\n")[0]).toBe('root = Screen("A", null, [list, extra1])');
  });
});

describe("follow-ups close the screen", () => {
  it("moves FollowUps to the end of root after an edit appended a block", () => {
    const g = guard(`root = Screen("A", null, [a, more, s])\na = Text("x")\nmore = FollowUps(["Next?"])\ns = Section("Top scorers", [Text("y")])`);
    expect(g.program.split("\n")[0]).toBe('root = Screen("A", null, [a, s, more])');
  });
});

describe("root order", () => {
  it("puts filters first and follow-ups last, with nested lists and strings left intact", () => {
    const g = guard(`root = Screen("Fight, [bottom]", null, [more, Row([a, b]), Section("Games", [list], true), pick])
s = Query("standings", {competition: $league}, {rows: []})
a = Text("a")
b = Text("b")
list = Text("c")
pick = Picker("League", [{value: "PD", label: "La Liga"}], $league)
more = FollowUps(["Next?"])`);
    expect(g.fatal).toBe(false);
    expect(g.program.split("\n")[0]).toBe('root = Screen("Fight, [bottom]", null, [pick, Row([a, b]), Section("Games", [list], true), more])');
  });
});
