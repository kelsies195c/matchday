// The tools the model's Query() statements call. Each turns cached football-data.org resources into the
// small row shapes the components draw. The model never sees these numbers; the browser fetches them.

import { COMP, COMPETITIONS, leagueOf, teamRef, TEAMS, type TeamRef, clubColors, accent } from "./teams";
import { TTL, type Fetched, type Priority, type Upstream } from "./upstream";

// ---------- raw API shapes (only the fields we read) ----------
interface RawMatch {
  id: number;
  utcDate: string;
  status: string;
  matchday: number | null;
  stage?: string;
  lastUpdated?: string;
  competition?: { code: string; name: string };
  homeTeam: { id: number | null; name?: string | null; shortName?: string | null; tla?: string | null; crest?: string | null };
  awayTeam: RawMatch["homeTeam"];
  score: { winner: string | null; fullTime: { home: number | null; away: number | null } };
}
interface RawMatches {
  matches: RawMatch[];
  competition?: { code: string; name: string };
}
interface RawStandings {
  season: { currentMatchday: number | null };
  competition: { code: string; name: string; emblem: string };
  standings: { type: string; group?: string | null; table: RawRow[] }[];
}
interface RawRow {
  position: number;
  team: RawMatch["homeTeam"];
  playedGames: number;
  won: number;
  draw: number;
  lost: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
}
interface RawScorers {
  scorers: {
    player: { id: number; name: string; nationality: string | null };
    team: RawMatch["homeTeam"];
    playedMatches: number | null;
    goals: number | null;
    assists: number | null;
    penalties: number | null;
  }[];
}

// ---------- shapes the components draw ----------
export type Status = "upcoming" | "live" | "ht" | "ft" | "off";
export interface MatchRow {
  id: number;
  comp: string;
  compName: string;
  matchday: number | null;
  utcDate: string;
  status: Status;
  home: TeamRef;
  away: TeamRef;
  hs: number | null;
  as: number | null;
  winner: "home" | "away" | "draw" | null;
  /** from one team's side (form, team fixtures, head-to-head) */
  result?: "W" | "D" | "L" | null;
  opponent?: TeamRef;
  venue?: "H" | "A";
}

export class ToolError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const STATUS: Record<string, Status> = {
  SCHEDULED: "upcoming",
  TIMED: "upcoming",
  IN_PLAY: "live",
  PAUSED: "ht",
  FINISHED: "ft",
  AWARDED: "ft",
  POSTPONED: "off",
  SUSPENDED: "off",
  CANCELLED: "off",
};

export function matchRow(m: RawMatch, side?: number): MatchRow {
  const status = STATUS[m.status] ?? "upcoming";
  const started = status === "live" || status === "ht" || status === "ft";
  const hs = started ? (m.score.fullTime.home ?? 0) : null;
  const as = started ? (m.score.fullTime.away ?? 0) : null;
  const winner = status !== "ft" ? null : hs! > as! ? "home" : hs! < as! ? "away" : "draw";
  const code = m.competition?.code ?? "";
  const row: MatchRow = {
    id: m.id,
    comp: code,
    compName: COMP.get(code)?.short ?? m.competition?.name ?? "",
    matchday: m.matchday,
    utcDate: m.utcDate,
    status,
    home: teamRef(m.homeTeam),
    away: teamRef(m.awayTeam),
    hs,
    as,
    winner,
  };
  if (side != null) {
    const home = m.homeTeam.id === side;
    row.venue = home ? "H" : "A";
    row.opponent = home ? row.away : row.home;
    row.result = !winner ? null : winner === "draw" ? "D" : (winner === "home") === home ? "W" : "L";
  }
  return row;
}

// ---------- context: tracks freshness of everything a tool read ----------
export interface ToolCtx {
  up: Upstream;
  now: number;
  /** browser's Date.getTimezoneOffset(), minutes */
  tz: number;
  pri?: Priority;
}
interface Read {
  get<T>(path: string, ttl: number): Promise<T>;
  meta(): { updated: string; stale: boolean };
}
/**
 * `updated` is the latest fetch behind a result (each resource is as fresh as its TTL allows; the live
 * layer is a minute at most). `stale` says a due refresh failed and an older copy is being shown.
 */
function reader(ctx: ToolCtx): Read {
  let latest = 0;
  let stale = false;
  return {
    async get<T>(path: string, ttl: number) {
      const r: Fetched<T> = await ctx.up.get<T>(path, ttl, ctx.pri);
      latest = Math.max(latest, r.fetchedAt);
      stale ||= r.stale;
      return r.data;
    },
    meta: () => ({ updated: new Date(latest || ctx.now).toISOString(), stale }),
  };
}

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86_400_000;
/** One URL for "around today" in every timezone; dateTo is exclusive. */
export const todayPath = (now: number) => `/matches?dateFrom=${ymd(now - DAY)}&dateTo=${ymd(now + 2 * DAY)}`;
export const seasonPath = (code: string) => `/competitions/${code}/matches`;
export const standingsPath = (code: string) => `/competitions/${code}/standings`;
export const scorersPath = (code: string) => `/competitions/${code}/scorers?limit=50`;

/** The plain /matches list: football-data's own "today", which in practice updates first. */
export const LIVE_PATH = "/matches";

/** Of two copies of a match, the one football-data updated last. */
const newer = (a: RawMatch | undefined, b: RawMatch) => (a && (a.lastUpdated ?? "") >= (b.lastUpdated ?? "") ? a : b);

/**
 * Matches around today, newest copy of each. football-data serves different URLs from caches of different
 * ages (a dated query can lag the plain /matches by minutes), so both are read and merged by lastUpdated.
 */
async function liveMap(r: Read, now: number) {
  const [range, plain] = await Promise.all([r.get<RawMatches>(todayPath(now), TTL.live), r.get<RawMatches>(LIVE_PATH, TTL.live).catch(() => ({ matches: [] as RawMatch[] }))]);
  const map = new Map<number, RawMatch>();
  for (const m of [...range.matches, ...plain.matches]) map.set(m.id, newer(map.get(m.id), m));
  return map;
}

/** A competition's season fixtures, with each match swapped for a fresher live copy when there is one. */
async function season(r: Read, code: string, now: number): Promise<RawMatch[]> {
  const [s, live] = await Promise.all([r.get<RawMatches>(seasonPath(code), TTL.season), liveMap(r, now)]);
  return s.matches.map((m) => {
    const l = live.get(m.id);
    return { ...(l ? newer(m, l) : m), competition: m.competition ?? l?.competition ?? s.competition };
  });
}

/** Still "scheduled" three hours after kick-off: the source hasn't caught up; not a fixture to come. */
const stalled = (m: RawMatch, now: number) => STATUS[m.status] === "upcoming" && Date.parse(m.utcDate) < now - 3 * 3600_000;

// ---------- argument checks ----------
function compArg(v: unknown, required: true): string;
function compArg(v: unknown, required?: false): string | null;
function compArg(v: unknown, required = false): string | null {
  if (v == null || v === "") {
    if (required) throw new ToolError("competition is required, e.g. \"PL\"");
    return null;
  }
  const code = String(v).toUpperCase();
  if (!COMP.has(code)) throw new ToolError(`Unknown competition "${v}". Use one of ${COMPETITIONS.map((c) => c.code).join(", ")}.`);
  return code;
}
function teamArg(v: unknown, required: true): number;
function teamArg(v: unknown, required?: false): number | null;
function teamArg(v: unknown, required = false): number | null {
  if (v == null || v === "") {
    if (required) throw new ToolError("team is required (a team id from the list)");
    return null;
  }
  const id = Number(v);
  if (!TEAMS.has(id)) throw new ToolError(`Unknown team id ${v}.`);
  return id;
}
const num = (v: unknown, dflt: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== "" && v != null ? Math.min(max, Math.max(min, Math.round(n))) : dflt;
};

const byDate = (a: { utcDate: string }, b: { utcDate: string }) => a.utcDate.localeCompare(b.utcDate);
const DEFAULT_COMPS = ["PL", "PD", "BL1", "SA", "FL1"];
const teamComps = (id: number) => TEAMS.get(id)!.comps.filter((c) => COMP.has(c));
const involves = (m: RawMatch, id: number) => m.homeTeam.id === id || m.awayTeam.id === id;
const isLive = (s: Status) => s === "live" || s === "ht";

// ---------- tools ----------
export type When = "today" | "live" | "weekend" | "upcoming" | "recent" | "matchday";

/** The weekend round in the fan's timezone: Friday to Monday, this one from Friday on, else the next. */
export function weekendWindow(now: number, tz: number): [number, number] {
  const local = now - tz * 60_000;
  const dow = new Date(local).getUTCDay();
  const off = dow === 6 ? -1 : dow === 0 ? -2 : (5 - dow + 7) % 7;
  const start = Math.floor(local / DAY) * DAY + off * DAY + tz * 60_000;
  return [start, start + 4 * DAY];
}

export async function matches(args: Record<string, unknown>, ctx: ToolCtx) {
  const r = reader(ctx);
  const comp = compArg(args.competition);
  const team = teamArg(args.team);
  const when = (["today", "live", "weekend", "upcoming", "recent", "matchday"].includes(String(args.when)) ? args.when : "upcoming") as When;
  const days = num(args.days, when === "recent" ? 14 : 7, 1, 60);
  const now = ctx.now;
  let raw: RawMatch[];
  let label = "";
  let matchday: number | null = null;

  if (when === "today" || when === "live") {
    const all = [...(await liveMap(r, now)).values()];
    const localDay = (ms: number) => ymd(ms - ctx.tz * 60_000);
    const today = localDay(now);
    raw = all.filter((m) => localDay(Date.parse(m.utcDate)) === today);
    if (when === "live") raw = raw.filter((m) => isLive(STATUS[m.status]));
  } else {
    let comps = comp ? [comp] : team ? teamComps(team) : DEFAULT_COMPS;
    if (when === "matchday") {
      const c = comp ?? (team ? leagueOf(TEAMS.get(team)!) : null);
      if (!c) throw new ToolError('when: "matchday" needs a competition');
      comps = [c];
    }
    const lists = await Promise.all(comps.map((c) => season(r, c, now)));
    raw = lists.flat();
    if (when === "matchday") {
      const st = await r.get<RawStandings>(standingsPath(comps[0]), TTL.standings).catch(() => null);
      const current = st?.season.currentMatchday ?? null;
      matchday = num(args.matchday, current ?? 1, 1, 60);
      raw = raw.filter((m) => m.matchday === matchday);
      label = `${COMP.get(comps[0])!.short} · Matchday ${matchday}`;
    } else if (when === "weekend") {
      const [from, to] = weekendWindow(now, ctx.tz);
      raw = raw.filter((m) => Date.parse(m.utcDate) >= from && Date.parse(m.utcDate) < to);
    } else if (when === "upcoming") {
      raw = raw.filter((m) => ["upcoming", "live", "ht"].includes(STATUS[m.status]) && !stalled(m, now) && Date.parse(m.utcDate) < now + days * DAY);
    } else {
      raw = raw.filter((m) => STATUS[m.status] === "ft" && Date.parse(m.utcDate) > now - days * DAY);
    }
  }
  if (comp) raw = raw.filter((m) => m.competition?.code === comp);
  if (team) raw = raw.filter((m) => involves(m, team));
  raw.sort(byDate);
  if (when === "recent") raw.reverse();
  // Today: what is on now, then what is still to come, then the results (so a limit keeps the live games).
  const rank = (m: RawMatch) => ({ live: 0, ht: 0, upcoming: 1, ft: 2 })[STATUS[m.status] as string] ?? 3;
  if (when === "today") raw.sort((a, b) => rank(a) - rank(b));
  const limit = num(args.limit, team ? 5 : 60, 1, 100);
  const rows = raw.slice(0, limit).map((m) => matchRow(m, team ?? undefined));
  if (!label) {
    const where = comp ? COMP.get(comp)!.short : team ? TEAMS.get(team)!.short : "";
    const what = { today: "Today", live: "Live now", weekend: "This weekend", upcoming: "Coming up", recent: "Results", matchday: "" }[when];
    label = where ? `${what} · ${where}` : what;
  }
  return { label, when, matchday, count: rows.length, live: rows.filter((m) => isLive(m.status)).length, rows, ...r.meta() };
}

interface Zone {
  zone: string;
  label: string;
  from: number;
  to: number;
}
const Z = (zone: string, label: string, from: number, to: number): Zone => ({ zone, label, from, to });
const UCL = "Champions League";
/** Approximate end-of-season places per league (playoffs folded into the nearest zone). */
const ZONES: Record<string, (n: number) => Zone[]> = {
  PL: (n) => [Z("ucl", UCL, 1, 4), Z("uel", "Europa League", 5, 5), Z("uecl", "Conference League", 6, 6), Z("rel", "Relegation", n - 2, n)],
  PD: (n) => [Z("ucl", UCL, 1, 4), Z("uel", "Europa League", 5, 5), Z("uecl", "Conference League", 6, 6), Z("rel", "Relegation", n - 2, n)],
  SA: (n) => [Z("ucl", UCL, 1, 4), Z("uel", "Europa League", 5, 5), Z("uecl", "Conference League", 6, 6), Z("rel", "Relegation", n - 2, n)],
  BL1: (n) => [Z("ucl", UCL, 1, 4), Z("uel", "Europa League", 5, 5), Z("uecl", "Conference League", 6, 6), Z("po", "Relegation play-off", n - 2, n - 2), Z("rel", "Relegation", n - 1, n)],
  FL1: (n) => [Z("ucl", UCL, 1, 4), Z("uel", "Europa League", 5, 5), Z("uecl", "Conference League", 6, 6), Z("po", "Relegation play-off", n - 2, n - 2), Z("rel", "Relegation", n - 1, n)],
  DED: (n) => [Z("ucl", UCL, 1, 2), Z("uel", "Europa places", 3, 3), Z("po", "Relegation play-off", n - 2, n - 2), Z("rel", "Relegation", n - 1, n)],
  PPL: (n) => [Z("ucl", UCL, 1, 2), Z("uel", "Europa places", 3, 3), Z("po", "Relegation play-off", n - 2, n - 2), Z("rel", "Relegation", n - 1, n)],
  ELC: (n) => [Z("ucl", "Promotion", 1, 2), Z("uel", "Play-offs", 3, 6), Z("rel", "Relegation", n - 2, n)],
  CL: () => [Z("ucl", "Round of 16", 1, 8), Z("uel", "Knockout play-offs", 9, 24), Z("rel", "Eliminated", 25, 36)],
  BSA: (n) => [Z("ucl", "Libertadores", 1, 6), Z("rel", "Relegation", n - 3, n)],
};

export async function standings(args: Record<string, unknown>, ctx: ToolCtx) {
  const r = reader(ctx);
  const team = teamArg(args.team);
  const comp = compArg(args.competition) ?? (team ? leagueOf(TEAMS.get(team)!) : null) ?? compArg(args.competition, true);
  const [st, fixtures] = await Promise.all([r.get<RawStandings>(standingsPath(comp), TTL.standings), season(r, comp, ctx.now)]);
  const table = (st.standings.find((s) => s.type === "TOTAL") ?? st.standings[0])?.table ?? [];
  const n = table.length;
  const zones = (ZONES[comp]?.(n) ?? []).filter((z) => z.to <= n);
  const rel = zones.find((z) => z.zone === "rel" || z.zone === "po");
  const safePos = rel ? rel.from - 1 : n;
  const leaderPts = table[0]?.points ?? 0;
  const safePts = table[safePos - 1]?.points ?? 0;
  const done = fixtures.filter((m) => STATUS[m.status] === "ft").sort(byDate);

  const rows = table.map((t, i) => {
    const id = t.team.id!;
    const mine = done.filter((m) => involves(m, id));
    return {
      pos: t.position,
      team: teamRef(t.team),
      played: t.playedGames,
      won: t.won,
      draw: t.draw,
      lost: t.lost,
      gf: t.goalsFor,
      ga: t.goalsAgainst,
      gd: t.goalDifference,
      points: t.points,
      form: mine.slice(-5).map((m) => matchRow(m, id).result),
      remaining: fixtures.filter((m) => involves(m, id) && STATUS[m.status] !== "ft").length,
      zone: zones.find((z) => t.position >= z.from && t.position <= z.to)?.zone ?? "",
      gapAbove: i === 0 ? 0 : table[i - 1].points - t.points,
      gapToLeader: leaderPts - t.points,
      gapToSafety: t.points - safePts,
    };
  });

  const zone = ["top", "bottom", "around", "all"].includes(String(args.zone)) ? String(args.zone) : team ? "around" : "all";
  const size = num(args.size, zone === "around" ? 5 : 6, 3, n || 3);
  let slice = rows;
  if (zone === "top") slice = rows.slice(0, size);
  if (zone === "bottom") slice = rows.slice(Math.max(0, n - size));
  if (zone === "around") {
    const at = Math.max(0, rows.findIndex((x) => x.team.id === team));
    const from = Math.min(Math.max(0, at - Math.floor(size / 2)), Math.max(0, n - size));
    slice = rows.slice(from, from + size);
  }
  // The next fixtures of the clubs in the slice: what a title race or a relegation fight hinges on.
  const ids = new Set(slice.map((x) => x.team.id));
  const next = zone === "all" ? [] : fixtures.filter((m) => STATUS[m.status] !== "ft" && STATUS[m.status] !== "off" && !stalled(m, ctx.now) && (ids.has(m.homeTeam.id!) || ids.has(m.awayTeam.id!)) && Date.parse(m.utcDate) < ctx.now + 21 * DAY).sort(byDate).slice(0, 12);
  return {
    competition: { code: comp, name: COMP.get(comp)?.short ?? st.competition.name, emblem: st.competition.emblem },
    matchday: st.season.currentMatchday,
    total: n,
    zone,
    highlight: team,
    safePos,
    zones: zones.map(({ zone, label }) => ({ zone, label })),
    rows: slice,
    fixtures: next.map((m) => matchRow(m)),
    ...r.meta(),
  };
}

export async function team(args: Record<string, unknown>, ctx: ToolCtx) {
  const r = reader(ctx);
  const id = teamArg(args.team, true);
  const t = TEAMS.get(id)!;
  const league = leagueOf(t);
  const comps = teamComps(id);
  const [lists, st] = await Promise.all([
    Promise.all(comps.map((c) => season(r, c, ctx.now))),
    league ? r.get<RawStandings>(standingsPath(league), TTL.standings) : Promise.resolve(null),
  ]);
  const mine = lists.flat().filter((m) => involves(m, id)).sort(byDate);
  const done = mine.filter((m) => STATUS[m.status] === "ft");
  const leagueDone = done.filter((m) => m.competition?.code === league);
  const row = st ? (st.standings.find((s) => s.type === "TOTAL") ?? st.standings[0]).table.find((x) => x.team.id === id) : undefined;
  const rec = (ms: RawMatch[]) => {
    const rs = ms.map((m) => matchRow(m, id).result);
    return `${rs.filter((x) => x === "W").length}-${rs.filter((x) => x === "D").length}-${rs.filter((x) => x === "L").length}`;
  };
  const form = done.slice(-5).map((m) => matchRow(m, id));
  const live = mine.find((m) => isLive(STATUS[m.status]));
  const next = live ?? mine.find((m) => STATUS[m.status] === "upcoming" && !stalled(m, ctx.now));
  const played = row?.playedGames ?? leagueDone.length;
  const conceded = (m: RawMatch) => (m.homeTeam.id === id ? m.score.fullTime.away : m.score.fullTime.home) ?? 0;
  const colors = clubColors(t.colors);
  return {
    team: { ...teamRef({ id }), full: t.name, venue: t.venue, coach: t.coach, founded: t.founded, area: t.area, colors: colors.length ? colors : [accent(colors)] },
    competition: league ? { code: league, name: COMP.get(league)!.short } : null,
    competitions: comps.map((c) => COMP.get(c)!.short),
    position: row?.position ?? null,
    points: row?.points ?? null,
    played,
    won: row?.won ?? null,
    draw: row?.draw ?? null,
    lost: row?.lost ?? null,
    gf: row?.goalsFor ?? null,
    ga: row?.goalsAgainst ?? null,
    gd: row?.goalDifference ?? null,
    ppg: row && played ? Math.round((row.points / played) * 100) / 100 : null,
    scoredPerGame: row && played ? Math.round((row.goalsFor / played) * 10) / 10 : null,
    concededPerGame: row && played ? Math.round((row.goalsAgainst / played) * 10) / 10 : null,
    cleanSheets: leagueDone.filter((m) => conceded(m) === 0).length,
    homeRecord: rec(leagueDone.filter((m) => m.homeTeam.id === id)),
    awayRecord: rec(leagueDone.filter((m) => m.awayTeam.id === id)),
    form,
    formPoints: form.reduce((s, m) => s + (m.result === "W" ? 3 : m.result === "D" ? 1 : 0), 0),
    last: done.length ? matchRow(done[done.length - 1], id) : null,
    next: next ? matchRow(next, id) : null,
    upcoming: mine.filter((m) => STATUS[m.status] === "upcoming" && !stalled(m, ctx.now)).slice(0, 5).map((m) => matchRow(m, id)),
    ...r.meta(),
  };
}

export async function head2head(args: Record<string, unknown>, ctx: ToolCtx) {
  const r = reader(ctx);
  const a = teamArg(args.teamA, true);
  const b = teamArg(args.teamB, true);
  if (a === b) throw new ToolError("teamA and teamB must be different teams");
  const limit = num(args.limit, 8, 1, 20);
  const shared = teamComps(a).filter((c) => teamComps(b).includes(c));
  const lists = await Promise.all(shared.map((c) => season(r, c, ctx.now)));
  const meetings = lists.flat().filter((m) => involves(m, a) && involves(m, b)).sort(byDate);
  const base = { a: teamRef({ id: a }), b: teamRef({ id: b }) };
  if (!meetings.length) {
    return { ...base, found: false, played: 0, aWins: 0, draws: 0, bWins: 0, aGoals: 0, bGoals: 0, rows: [] as MatchRow[], next: null, ...r.meta() };
  }
  // football-data's head2head lists past meetings for a given match; its aggregates come back as zeros
  // on the free tier, so the record is counted here.
  const upcoming = meetings.find((m) => ["upcoming", "live", "ht"].includes(STATUS[m.status]));
  const anchor = upcoming ?? meetings[meetings.length - 1];
  const h = await r.get<RawMatches>(`/matches/${anchor.id}/head2head?limit=${Math.max(limit, 10)}`, TTL.h2h);
  const seen = new Set<number>();
  const all = [...h.matches, ...meetings].filter((m) => !seen.has(m.id) && seen.add(m.id));
  const past = all.filter((m) => STATUS[m.status] === "ft").sort(byDate).reverse().slice(0, limit).map((m) => matchRow(m, a));
  const goals = (m: MatchRow, side: "a" | "b") => ((m.home.id === a) === (side === "a") ? m.hs! : m.as!);
  return {
    ...base,
    found: true,
    played: past.length,
    aWins: past.filter((m) => m.result === "W").length,
    draws: past.filter((m) => m.result === "D").length,
    bWins: past.filter((m) => m.result === "L").length,
    aGoals: past.reduce((s, m) => s + goals(m, "a"), 0),
    bGoals: past.reduce((s, m) => s + goals(m, "b"), 0),
    rows: past,
    next: upcoming ? matchRow(upcoming, a) : null,
    ...r.meta(),
  };
}

export async function scorers(args: Record<string, unknown>, ctx: ToolCtx) {
  const r = reader(ctx);
  const team = teamArg(args.team);
  const comp = compArg(args.competition) ?? (team ? leagueOf(TEAMS.get(team)!) : null) ?? compArg(args.competition, true);
  const limit = num(args.limit, team ? 3 : 10, 1, 50);
  const s = await r.get<RawScorers>(scorersPath(comp), TTL.scorers);
  const rows = s.scorers
    .filter((x) => !team || x.team.id === team)
    .slice(0, limit)
    .map((x, i) => ({
      rank: i + 1,
      player: x.player.name,
      nationality: x.player.nationality ?? "",
      team: teamRef(x.team),
      goals: x.goals ?? 0,
      assists: x.assists ?? 0,
      penalties: x.penalties ?? 0,
      played: x.playedMatches ?? 0,
    }));
  return { competition: { code: comp, name: COMP.get(comp)!.short }, rows, ...r.meta() };
}

/** Options for a team Picker. From the snapshot, no upstream call. */
export async function teams(args: Record<string, unknown>) {
  const comp = compArg(args.competition, true);
  const rows = [...TEAMS.values()]
    .filter((t) => t.comps.includes(comp))
    .sort((x, y) => x.short.localeCompare(y.short))
    .map((t) => ({ value: t.id, label: t.short, crest: t.crest }));
  return { rows };
}

export async function competitions() {
  return { rows: COMPETITIONS.map((c) => ({ value: c.code, label: c.short })) };
}

/**
 * A club's fixtures still to come, every competition it plays in, for the calendar file. `tbc` marks the
 * ones football-data lists as SCHEDULED: the date is set, the kick-off time isn't yet.
 */
export async function fixturesAhead(args: Record<string, unknown>, ctx: ToolCtx) {
  const r = reader(ctx);
  const id = teamArg(args.team, true);
  const lists = await Promise.all(teamComps(id).map((c) => season(r, c, ctx.now)));
  const seen = new Set<number>();
  const rows = lists
    .flat()
    .filter((m) => involves(m, id) && STATUS[m.status] === "upcoming" && !stalled(m, ctx.now) && !seen.has(m.id) && seen.add(m.id))
    .sort(byDate)
    .map((m) => ({ ...matchRow(m, id), tbc: m.status === "SCHEDULED" }));
  return { team: { ...teamRef({ id }), venue: TEAMS.get(id)!.venue ?? null }, rows, ...r.meta() };
}

export const TOOLS = { matches, standings, team, head2head, scorers, teams, competitions } as const;
export type ToolName = keyof typeof TOOLS;
export const TOOL_NAMES = Object.keys(TOOLS) as ToolName[];
