// The team directory (snapshot from scripts/snapshot-teams.mjs) and the competitions the free tier covers.

import snapshot from "../../data/teams.json";

export interface Competition {
  code: string;
  name: string;
  short: string;
  league: boolean;
}

/** Free-tier competitions, European ones first. */
export const COMPETITIONS: Competition[] = [
  { code: "PL", name: "Premier League", short: "Premier League", league: true },
  { code: "PD", name: "La Liga", short: "La Liga", league: true },
  { code: "BL1", name: "Bundesliga", short: "Bundesliga", league: true },
  { code: "SA", name: "Serie A", short: "Serie A", league: true },
  { code: "FL1", name: "Ligue 1", short: "Ligue 1", league: true },
  { code: "CL", name: "Champions League", short: "Champions League", league: false },
  { code: "DED", name: "Eredivisie", short: "Eredivisie", league: true },
  { code: "PPL", name: "Primeira Liga", short: "Primeira Liga", league: true },
  { code: "ELC", name: "Championship", short: "Championship", league: true },
  { code: "BSA", name: "Brasileirão Série A", short: "Brasileirão", league: true },
  { code: "WC", name: "FIFA World Cup", short: "World Cup", league: false },
  { code: "EC", name: "European Championship", short: "Euro", league: false },
];
export const COMP = new Map(COMPETITIONS.map((c) => [c.code, c]));

export type SnapshotTeam = (typeof snapshot.teams)[number];
export const TEAMS = new Map<number, SnapshotTeam>(snapshot.teams.map((t) => [t.id, t]));

const NAMED: Record<string, string> = {
  Red: "#d0101b",
  White: "#ffffff",
  Claret: "#7a263a",
  "Sky Blue": "#6cabdd",
  "Royal Blue": "#1d4fbf",
  Blue: "#1f4ea8",
  Black: "#151515",
  "Navy Blue": "#1b2a4a",
  Orange: "#f28c00",
  Purple: "#5b2a86",
  Crimson: "#b0102a",
  Green: "#0b7a3b",
  Yellow: "#f2c500",
  Maroon: "#7b1f2a",
  Brown: "#6b4423",
  Violet: "#7a3fa0",
  Gold: "#c9a227",
  "Dark Blue": "#13306b",
  "Light Blue": "#7fb8e6",
};

/** Club colours as hex, from the API's "Red / White" strings. Unknown words are skipped. */
export function clubColors(s: string | null | undefined): string[] {
  return (s ?? "")
    .split("/")
    .map((c) => NAMED[c.trim()])
    .filter(Boolean);
}

/** The colour to draw a team with: its first real colour (Dortmund is yellow, not black), else black, else a neutral. */
export function accent(colors: string[]): string {
  return colors.find((c) => c !== "#ffffff" && c !== "#151515") ?? colors.find((c) => c !== "#ffffff") ?? "#5b6470";
}

export interface TeamRef {
  id: number;
  name: string;
  tla: string;
  crest: string;
  color: string;
}

interface RawTeam {
  id: number | null;
  name?: string | null;
  shortName?: string | null;
  tla?: string | null;
  crest?: string | null;
}

export function teamRef(raw: RawTeam): TeamRef {
  const known = raw.id != null ? TEAMS.get(raw.id) : undefined;
  return {
    id: raw.id ?? 0,
    name: known?.short ?? raw.shortName ?? raw.name ?? "TBD",
    tla: known?.tla ?? raw.tla ?? "",
    crest: known?.crest ?? raw.crest ?? "",
    color: known ? accent(clubColors(known.colors)) : "#5b6470",
  };
}

/** The league a team plays in (first non-cup competition of the snapshot). */
export function leagueOf(team: SnapshotTeam): string | null {
  return team.comps.find((c) => COMP.get(c)?.league) ?? null;
}

/** Compact directory for the system prompt: "PL: 57 Arsenal, 58 Aston Villa, ...". */
export function teamDirectory(): string {
  const lines: string[] = [];
  for (const c of COMPETITIONS) {
    const ts = snapshot.teams.filter((t) => (c.code === "CL" ? t.comps.length === 1 && t.comps[0] === "CL" : t.comps.includes(c.code)));
    if (!ts.length) continue;
    const label = c.code === "CL" ? "CL (clubs from other leagues; CL also includes clubs listed above)" : c.code;
    lines.push(`${label}: ${ts.map((t) => `${t.id} ${t.short}`).join(", ")}`);
  }
  return lines.join("\n");
}

export const SNAPSHOT_DATE = snapshot.updated;
