import { describe, expect, it } from "vitest";
import { CONTROL } from "@/lib/program";
import { replayStream, screenStream, type Complete, type Final } from "@/server/screen";

const GOOD = `root = Screen("Today", null, [s])
t = Query("matches", {when: "today"}, {rows: []})
s = Section("Live", [ScoreCards(t.rows)])`;
const BAD = GOOD.replace('{when: "today"}', "{team: 123456789}");

function model(replies: string[]): Complete & { calls: number; seen: string[][] } {
  const f = async function* (messages: { content: string }[]) {
    f.seen.push(messages.map((m) => m.content));
    const r = replies[f.calls++];
    for (const line of r.split("\n")) yield line + "\n";
  } as unknown as Complete & { calls: number; seen: string[][] };
  f.calls = 0;
  f.seen = [];
  return f;
}
async function collect(g: AsyncGenerator<string>) {
  let s = "";
  for await (const t of g) s += t;
  const final = s.split("\n").find((l) => l.startsWith(`${CONTROL}final `));
  return { text: s, final: JSON.parse(final!.slice(`${CONTROL}final `.length)) as Final };
}

describe("screen stream", () => {
  it("streams the model text, then the checked program with refresh intervals", async () => {
    const m = model([GOOD]);
    const { text, final } = await collect(screenStream({ question: "today", today: "Sat", complete: m }));
    expect(text.startsWith("root = Screen")).toBe(true);
    expect(final.source).toBe("model");
    expect(final.program).toContain("{rows: []}, 60)");
    expect(m.calls).toBe(1);
  });

  it("repairs once with the guard's messages", async () => {
    const m = model([BAD, GOOD]);
    const { text, final } = await collect(screenStream({ question: "today", today: "Sat", complete: m }));
    expect(text).toContain(`${CONTROL}repair`);
    expect(final.source).toBe("repaired");
    expect(m.calls).toBe(2);
    expect(m.seen[1].at(-1)).toMatch(/not a team id/);
  });

  it("falls back to a safe live screen after a failed repair", async () => {
    const m = model([BAD, BAD]);
    const { final } = await collect(screenStream({ question: "today", today: "Sat", complete: m }));
    expect(final.source).toBe("fallback");
    expect(final.program).toContain('Query("matches", {when: "today"}');
    expect(m.calls).toBe(2);
  });

  it("edits merge the patch into the current program", async () => {
    const patch = `s = Section("Live now", [ScoreCards(t.rows)])`;
    const m = model([patch]);
    const { final } = await collect(screenStream({ question: "rename", current: GOOD, today: "Sat", complete: m }));
    expect(final.program).toContain('Section("Live now"');
    expect(final.program).toContain('Query("matches"');
    expect(m.seen[0][1]).toContain("CURRENT screen program");
  });

  it("replays a recorded stream with its timing, then the checked program", async () => {
    const waits: number[] = [];
    const r = { slug: "x", question: "q", recordedAt: "", model: "m", chunks: [[200, "root = "], [5000, GOOD.slice(7)]] as [number, string][], program: GOOD };
    const { final } = await collect(replayStream(r, { sleep: async (ms) => void waits.push(ms) }));
    expect(waits).toEqual([200, 1500]);
    expect(final.source).toBe("replay");
    expect(final.program).toContain(", 60)");
  });
});
