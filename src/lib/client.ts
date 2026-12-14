// Browser side: the tool provider the Renderer runs Queries with, the screen stream reader, and pins.

import { calendarResults, loadFollows, setFollow, watchResult } from "./follow";
import { CONTROL, extractProgram } from "./program";

// ---------- tools ----------
export interface Freshness {
  /** oldest "updated" among this screen's data (ms) */
  oldest: number | null;
  stale: boolean;
  /** some query on the screen is a live one (in-play matches) */
  live: boolean;
  error: string | null;
  /** when the oldest unanswered tool call started (ms), null when none */
  waitingSince: number | null;
}

/**
 * A toolProvider for one rendered screen. Every Query goes to /api/tools/<name>; the server answers from
 * its cache, so refresh timers on many screens never multiply football-data.org calls.
 */
export function makeToolProvider(onFresh?: (f: Freshness) => void) {
  const metas = new Map<string, { updated: number; stale: boolean; live: boolean }>();
  const pending = new Set<number>();
  let error: string | null = null;
  const report = () => {
    const ms = [...metas.values()];
    onFresh?.({
      oldest: ms.length ? Math.min(...ms.map((m) => m.updated)) : null,
      stale: ms.some((m) => m.stale),
      live: ms.some((m) => m.live),
      error,
      waitingSince: pending.size ? Math.min(...pending) : null,
    });
  };
  const call = (name: string) => async (args: Record<string, unknown>) => {
    const qs = new URLSearchParams({ args: JSON.stringify(args ?? {}), tz: String(new Date().getTimezoneOffset()) });
    const started = Date.now() + Math.random(); // unique key per call
    pending.add(started);
    report();
    const res = await fetch(`/api/tools/${name}?${qs}`).finally(() => pending.delete(started));
    const body = await res.json().catch(() => ({ error: "Bad response from the server" }));
    if (!res.ok) {
      error = body.error ?? `Tool ${name} failed`;
      report();
      throw new Error(error!);
    }
    error = null;
    watchResult(body);
    if (body.updated) metas.set(`${name}:${JSON.stringify(args)}`, { updated: Date.parse(body.updated), stale: !!body.stale, live: (body.live ?? 0) > 0 || body.next?.status === "live" });
    report();
    return body;
  };
  return { ...Object.fromEntries(QUERY_TOOLS.map((n) => [n, call(n)])), ...MUTATIONS };
}

export const QUERY_TOOLS = ["matches", "standings", "team", "head2head", "scorers", "teams", "competitions"];

const teamId = (args: Record<string, unknown>) => {
  const id = Number(args?.team);
  if (!Number.isInteger(id) || id <= 0) throw new Error("team must be a team id");
  return id;
};

/**
 * The two write actions a screen can offer, run by the browser when their button is pressed:
 * follow (toggle a club: its card on My Matchday plus score alerts) and calendar (download an .ics of
 * the club's fixtures still to come).
 */
export const MUTATIONS = {
  async follow(args: Record<string, unknown>) {
    const id = teamId(args);
    const on = typeof args.on === "boolean" ? args.on : !loadFollows().some((f) => f.id === id);
    setFollow(id, on);
    const alerts = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
    return { team: id, following: on, alerts };
  },
  async calendar(args: Record<string, unknown>) {
    const id = teamId(args);
    calendarResults.delete(id);
    const res = await fetch(`/api/calendar?team=${id}`);
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Fixtures are unavailable for a moment.");
    const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "matchday-fixtures.ics";
    const href = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30_000);
    const out = { count: Number(res.headers.get("X-Fixture-Count")) || 0, subscribe: `webcal://${location.host}/api/calendar?team=${id}&download=0` };
    calendarResults.set(id, out);
    return { team: id, file: name, ...out };
  },
};

// ---------- screen stream ----------
export interface AskOptions {
  question: string;
  current?: string;
  replay?: boolean;
  signal?: AbortSignal;
  /** the program text so far (model text; for edits, just the patch) */
  onText: (text: string) => void;
  onRepair?: (why: string) => void;
}
export interface AskResult {
  program: string;
  source: "model" | "repaired" | "fallback" | "replay";
  problems: string[];
}

export function todayLabel() {
  const d = new Date();
  const date = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${date} (${tz})`.slice(0, 79);
}

export async function askScreen(o: AskOptions): Promise<AskResult> {
  const res = await fetch("/api/screen", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: o.question, current: o.current, replay: o.replay, today: todayLabel() }),
    signal: o.signal,
  });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? "The server didn't answer. Try again.");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = ""; // the unfinished last line
  let attempt = ""; // finished lines of the current attempt
  let frame = 0;
  const flush = () => {
    frame = 0;
    o.onText(extractProgram(attempt + (buf.startsWith("#") ? "" : buf)));
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith(CONTROL)) {
        attempt += line + "\n";
        continue;
      }
      const [kind, ...rest] = line.slice(CONTROL.length).split(" ");
      const payload = rest.join(" ");
      if (kind === "final") {
        if (frame) cancelAnimationFrame(frame);
        return JSON.parse(payload) as AskResult;
      }
      if (kind === "repair") {
        attempt = "";
        o.onRepair?.(JSON.parse(payload));
      }
      if (kind === "error") throw new Error(payload === "timeout" ? "The model took too long. Try again." : "The model stopped mid-answer. Try again.");
    }
    if (!frame) frame = requestAnimationFrame(flush);
  }
  throw new Error("The answer ended early. Try again.");
}

// ---------- pins ----------
export interface Pin {
  id: string;
  title: string;
  question: string;
  program: string;
  pinnedAt: number;
}
const PINS = "matchday.pins.v1";

export function loadPins(store: Pick<Storage, "getItem"> = localStorage): Pin[] {
  try {
    const v = JSON.parse(store.getItem(PINS) ?? "[]");
    return Array.isArray(v) ? v.filter((p) => p && typeof p.program === "string") : [];
  } catch {
    return [];
  }
}
export function savePins(pins: Pin[], store: Pick<Storage, "setItem"> = localStorage) {
  store.setItem(PINS, JSON.stringify(pins));
}
