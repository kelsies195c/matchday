// Followed clubs and score alerts, all in the browser. A followed club's card sits on My Matchday and
// refreshes every minute like a pin; every tool result any open screen fetches is checked for a followed
// club's match changing (kick-off, a goal, full time), which raises a notification. No server push: the
// alerts come while a Matchday tab is open.

import { useSyncExternalStore } from "react";

export interface Follow {
  id: number;
  name?: string;
  crest?: string;
  at: number;
}
interface Side {
  id: number;
  name: string;
  crest?: string;
}
export interface WatchedMatch {
  id: number;
  compName?: string;
  status: string;
  home: Side;
  away: Side;
  hs: number | null;
  as: number | null;
}
export interface ScoreEvent {
  match: number;
  kind: "kickoff" | "goal" | "ft";
  title: string;
  body: string;
  crest?: string;
}
/** match id -> "rank goalsHome goalsAway minute" as last seen (minute = epoch minutes of that look). */
export type Seen = Record<string, string>;

const FOLLOWS = "matchday.follows.v1";
const SEEN = "matchday.seen.v1";
const EVENT = "matchday:follows";
export const ALERT = "matchday:alert";
const hasWindow = () => typeof window !== "undefined";

// ---------- follows ----------
export function loadFollows(store: Pick<Storage, "getItem"> | null = hasWindow() ? localStorage : null): Follow[] {
  try {
    const v = JSON.parse(store?.getItem(FOLLOWS) ?? "[]");
    return Array.isArray(v) ? v.filter((f) => f && Number.isFinite(f.id)) : [];
  } catch {
    return [];
  }
}

/** Team names and crests seen in tool results, so a follow made from an id has a name to show. */
const known = new Map<number, Side>();
export function rememberTeam(t: Partial<Side> | null | undefined) {
  if (t && typeof t.id === "number" && t.id > 0 && t.name) known.set(t.id, { id: t.id, name: t.name, crest: t.crest });
}

export function setFollow(id: number, on: boolean, store: Storage | null = hasWindow() ? localStorage : null): Follow[] {
  const now = loadFollows(store).filter((f) => f.id !== id);
  const t = known.get(id);
  const next = on ? [...now, { id, name: t?.name, crest: t?.crest, at: Date.now() }] : now;
  store?.setItem(FOLLOWS, JSON.stringify(next));
  if (hasWindow()) window.dispatchEvent(new Event(EVENT));
  return next;
}

let snap: { raw: string | null; list: Follow[] } = { raw: null, list: [] };
function snapshot(): Follow[] {
  const raw = hasWindow() ? localStorage.getItem(FOLLOWS) : null;
  if (raw !== snap.raw) snap = { raw, list: loadFollows() };
  return snap.list;
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
const EMPTY: Follow[] = [];
export const useFollows = () => useSyncExternalStore(subscribe, snapshot, () => EMPTY);

// ---------- score changes ----------
const isMatch = (v: unknown): v is WatchedMatch => !!v && typeof v === "object" && "home" in v && "away" in v && "status" in v && "id" in v;

/** Every match in a tool result: rows, next, last, form, upcoming, fixtures. */
export function matchesIn(body: unknown): WatchedMatch[] {
  if (!body || typeof body !== "object") return [];
  const out: WatchedMatch[] = [];
  for (const v of Object.values(body as Record<string, unknown>)) {
    if (isMatch(v)) out.push(v);
    else if (Array.isArray(v)) for (const x of v) if (isMatch(x)) out.push(x);
  }
  return out;
}

/** Minutes after which an unseen change is old news. */
const STALE_MIN = 15;
const RANK: Record<string, number> = { upcoming: 0, live: 1, ht: 1, ft: 2 };
const line = (m: WatchedMatch) => `${m.home.name} ${m.hs ?? 0}–${m.as ?? 0} ${m.away.name}`;

/**
 * What changed for followed clubs since the last look. Only forward moves count: a copy that is older
 * than one already seen (fewer goals, an earlier status) is ignored, so two screens reading caches of
 * different ages can't announce the same goal twice.
 */
export function scoreEvents(seen: Seen, matches: WatchedMatch[], followed: Set<number>, now = Date.now()): { events: ScoreEvent[]; seen: Seen } {
  const minute = Math.floor(now / 60_000);
  const next = { ...seen };
  const events: ScoreEvent[] = [];
  for (const m of matches) {
    const rank = RANK[m.status];
    if (rank == null) continue;
    const hs = m.hs ?? 0;
    const as = m.as ?? 0;
    const key = String(m.id);
    const prev = next[key]?.split(" ").map(Number);
    if (prev && (rank < prev[0] || hs < prev[1] || as < prev[2])) continue;
    next[key] = `${rank} ${hs} ${as} ${minute}`;
    // A change found after a long gap (the tab was closed) is old news: remember it, don't announce it.
    if (!prev || minute - (prev[3] || 0) > STALE_MIN || !(followed.has(m.home.id) || followed.has(m.away.id))) continue;
    const comp = m.compName ? `${m.compName}. ` : "";
    const mine = followed.has(m.home.id) ? m.home : m.away;
    if (hs + as > prev[1] + prev[2]) {
      const scorer = hs > prev[1] ? m.home : m.away;
      events.push({ match: m.id, kind: "goal", title: `Goal, ${scorer.name}: ${line(m)}`, body: `${comp}Free-tier scores arrive about five minutes after the goal.`, crest: scorer.crest });
    }
    if (rank === 1 && prev[0] === 0) events.push({ match: m.id, kind: "kickoff", title: `Kick-off: ${m.home.name} v ${m.away.name}`, body: `${comp}You follow ${mine.name}.`, crest: mine.crest });
    if (rank === 2 && prev[0] < 2) events.push({ match: m.id, kind: "ft", title: `Full time: ${line(m)}`, body: `${comp}You follow ${mine.name}.`, crest: mine.crest });
  }
  // Keep the memory small: the newest 400 matches.
  const keys = Object.keys(next);
  if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete next[k];
  return { events, seen: next };
}

function loadSeen(): Seen {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/** Shows one alert: a system notification when allowed (through the service worker where there is one), and always an in-app toast. */
async function announce(e: ScoreEvent) {
  window.dispatchEvent(new CustomEvent(ALERT, { detail: e }));
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const opts = { body: e.body, tag: `match-${e.match}-${e.kind}`, icon: e.crest || "/icon-192.png", badge: "/icon-192.png" };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) return void (await reg.showNotification(e.title, opts));
    new Notification(e.title, opts);
  } catch {
    /* the toast is already up */
  }
}

/** Called with every tool result the browser receives. */
export function watchResult(body: unknown) {
  if (!hasWindow()) return;
  const ms = matchesIn(body);
  if (body && typeof body === "object") rememberTeam((body as { team?: Side }).team);
  for (const m of ms) {
    rememberTeam(m.home);
    rememberTeam(m.away);
  }
  if (!ms.length) return;
  const followed = new Set(loadFollows().map((f) => f.id));
  const { events, seen } = scoreEvents(loadSeen(), ms, followed);
  localStorage.setItem(SEEN, JSON.stringify(seen));
  for (const e of events) void announce(e);
}

// ---------- calendar ----------
/** The last calendar download per club, for the button to report. */
export const calendarResults = new Map<number, { count: number; subscribe: string }>();
