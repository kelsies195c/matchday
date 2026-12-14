// @vitest-environment happy-dom
// Pin -> reload: a pinned screen is the saved program; it renders with fresh tool data and no model call.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { TOOLS, type ToolName } from "@/server/tools";
import { guard } from "@/server/guard";
import { loadPins, savePins, type Pin } from "@/lib/client";
import { MatchdayApp } from "@/components/MatchdayApp";
import { ctx } from "./fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROGRAM = guard(`root = Screen("Arsenal and today", null, [head, today])
t = Query("team", {team: 57}, {team: {}, form: []})
m = Query("matches", {when: "today"}, {rows: []})
head = TeamHeader(t)
today = Section("Today", [ScoreCards(m.rows)])`).program;

function fakeServer() {
  const calls = { screen: 0, tools: [] as string[] };
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input, "http://localhost");
    if (url.pathname === "/api/screen") {
      calls.screen++;
      throw new Error("no model in this test");
    }
    if (url.pathname === "/api/status") return Response.json({ rewind: null });
    const name = url.pathname.split("/").pop() as ToolName;
    calls.tools.push(name);
    const fn = TOOLS[name] as (a: Record<string, unknown>, c: ReturnType<typeof ctx>) => Promise<unknown>;
    const body = await fn(JSON.parse(url.searchParams.get("args") ?? "{}"), ctx());
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = "";
});

describe("pins", () => {
  it("store and load the program", () => {
    const pin: Pin = { id: "p1", title: "Arsenal and today", question: "q", program: PROGRAM, pinnedAt: 1 };
    savePins([pin]);
    expect(loadPins()).toEqual([pin]);
    localStorage.setItem("matchday.pins.v1", "not json");
    expect(loadPins()).toEqual([]);
  });

  it("a reload renders pinned screens from tools only, never the model", async () => {
    savePins([{ id: "p1", title: "Arsenal and today", question: "How is Arsenal doing?", program: PROGRAM, pinnedAt: 1 }]);
    const calls = fakeServer();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<MatchdayApp />));
    for (let i = 0; i < 100 && !host.querySelector(".teamhead__name"); i++) await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(host.querySelector(".screen__title")?.textContent).toBe("Arsenal and today");
    expect(host.querySelector(".teamhead__name")?.textContent).toBe("Arsenal");
    expect(host.querySelectorAll(".pin [data-match]").length).toBeGreaterThan(20);
    expect(calls.screen).toBe(0);
    // the pin's own two Queries, plus the home page's fixed "Today" block
    expect(calls.tools.sort()).toEqual(["matches", "matches", "team"]);
    await act(async () => root.unmount());
  });
});
