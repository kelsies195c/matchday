// Tool descriptions for the system prompt. Pure data: the implementations are in src/server/tools.ts and
// run behind /api/tools/<name>; the browser calls them, the model only writes the Query.

import type { ToolSpec } from "@openuidev/lang-core";

const s = (type: string, description?: string) => (description ? { type, description } : { type });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
const arr = (items: unknown, description?: string) => ({ type: "array", items, ...(description ? { description } : {}) });

const TEAM = obj({ id: s("number"), name: s("string"), tla: s("string"), crest: s("string"), color: s("string") });
const MATCH = obj({
  id: s("number"),
  compName: s("string"),
  matchday: s("number"),
  utcDate: s("string"),
  status: s("string", "upcoming | live | ht | ft | off"),
  home: TEAM,
  away: TEAM,
  hs: s("number", "home goals, null before kick-off"),
  as: s("number", "away goals"),
  result: s("string", "W | D | L from the team's side (when a team was given)"),
  opponent: TEAM,
});
const competition = s("string", "competition code: PL, PD, BL1, SA, FL1, CL, DED, PPL, ELC, BSA, WC, EC");
const teamId = s("number", "team id from the team list");
const fresh = { updated: s("string", "when the data was fetched"), stale: s("boolean") };

export const QUERY_SPECS: ToolSpec[] = [
  {
    name: "matches",
    description:
      "Matches. when: today (every match of the fan's day, with live scores), live (in play now), weekend (this or the next weekend round, Friday to Monday, in the fan's timezone), upcoming (next `days`, default 7), recent (finished in the last `days`, default 14; with a team: its last `limit` results), matchday (one round of a competition; matchday defaults to the current one). Filter by competition and/or team. rows go to ScoreCards, FixtureList or FormStrip.",
    inputSchema: obj({
      when: s("string", "today | live | weekend | upcoming | recent | matchday"),
      competition,
      team: teamId,
      matchday: s("number"),
      days: s("number"),
      limit: s("number"),
    }),
    outputSchema: obj({ label: s("string", "e.g. 'Coming up · Premier League'"), matchday: s("number"), count: s("number"), live: s("number", "matches in play"), rows: arr(MATCH), ...fresh }),
  },
  {
    name: "standings",
    description:
      "League table with zones, last-5 form, matches left and points gaps. zone: all | top | bottom | around (around a team). size = rows in the slice. With only a team, uses that team's league. Pass the whole result to TableSlice. For a slice (not all), fixtures = the next matches of the clubs in it (FixtureList).",
    inputSchema: obj({ competition, zone: s("string"), team: teamId, size: s("number") }),
    outputSchema: obj({
      competition: obj({ code: s("string"), name: s("string") }),
      matchday: s("number", "current matchday"),
      total: s("number"),
      rows: arr(
        obj({ pos: s("number"), team: TEAM, played: s("number"), points: s("number"), gd: s("number"), form: arr(s("string")), remaining: s("number"), gapToSafety: s("number"), gapToLeader: s("number") }),
      ),
      fixtures: arr(MATCH, "next matches of the clubs in the slice, three weeks ahead"),
      ...fresh,
    }),
  },
  {
    name: "team",
    description:
      "One club: masthead data, league position and record, last 5 results (form), next match (or the live one), last match, next 5 fixtures, and season numbers for StatBars. Pass the whole result to TeamHeader.",
    inputSchema: obj({ team: teamId }, ["team"]),
    outputSchema: obj({
      team: TEAM,
      competition: obj({ code: s("string"), name: s("string") }),
      position: s("number"),
      points: s("number"),
      played: s("number"),
      won: s("number"),
      draw: s("number"),
      lost: s("number"),
      gf: s("number"),
      ga: s("number"),
      gd: s("number"),
      ppg: s("number", "points per game"),
      scoredPerGame: s("number"),
      concededPerGame: s("number"),
      cleanSheets: s("number"),
      homeRecord: s("string", "W-D-L"),
      awayRecord: s("string", "W-D-L"),
      formPoints: s("number", "points from the last 5"),
      form: arr(MATCH, "last 5, oldest first"),
      last: MATCH,
      next: MATCH,
      upcoming: arr(MATCH),
      ...fresh,
    }),
  },
  {
    name: "head2head",
    description: "Past meetings of two clubs (when they meet this season in a shared competition). rows = past meetings, newest first, from teamA's side; next = their next meeting. Pass the whole result to H2HRecord.",
    inputSchema: obj({ teamA: teamId, teamB: teamId, limit: s("number") }, ["teamA", "teamB"]),
    outputSchema: obj({ a: TEAM, b: TEAM, found: s("boolean"), played: s("number"), aWins: s("number"), draws: s("number"), bWins: s("number"), aGoals: s("number"), bGoals: s("number"), rows: arr(MATCH), next: MATCH, ...fresh }),
  },
  {
    name: "scorers",
    description: "Top scorers of a competition, or of one team (team only: its league). Show with Table and Col.",
    inputSchema: obj({ competition, team: teamId, limit: s("number") }),
    outputSchema: obj({
      competition: obj({ code: s("string"), name: s("string") }),
      rows: arr(obj({ rank: s("number"), player: s("string"), nationality: s("string"), team: TEAM, goals: s("number"), assists: s("number"), penalties: s("number"), played: s("number") })),
      ...fresh,
    }),
  },
  {
    name: "teams",
    description: "The clubs of a competition as Picker items (value = team id, label = name). No live data.",
    inputSchema: obj({ competition }, ["competition"]),
    outputSchema: obj({ rows: arr(obj({ value: s("number"), label: s("string") })) }),
  },
  {
    name: "competitions",
    description: "The competitions as Picker items (value = code, label = name).",
    inputSchema: obj({}),
    outputSchema: obj({ rows: arr(obj({ value: s("string"), label: s("string") })) }),
  },
];

/** Write tools: only in Mutation(), fired by a button's @Run. They run in the fan's browser. */
export const MUTATION_SPECS: ToolSpec[] = [
  {
    name: "follow",
    description: "Mutation only. Follow (or unfollow, on a second tap) one club: its live card goes on My Matchday and the fan gets alerts for kick-off, goals and full time while Matchday is open. Use with FollowButton.",
    inputSchema: obj({ team: teamId }, ["team"]),
    outputSchema: obj({ team: s("number"), following: s("boolean"), alerts: s("string", "granted | denied | default | unsupported") }),
    annotations: { readOnlyHint: false },
  },
  {
    name: "calendar",
    description: "Mutation only. Downloads an .ics calendar file of one club's fixtures still to come, all competitions. Use with CalendarButton.",
    inputSchema: obj({ team: teamId }, ["team"]),
    outputSchema: obj({ team: s("number"), count: s("number", "fixtures in the file"), file: s("string") }),
    annotations: { readOnlyHint: false },
  },
];
export const MUTATION_NAMES = MUTATION_SPECS.map((t) => t.name);

/** Seconds between refreshes for a Query of this tool (the guard writes it in when the model doesn't). */
export function refreshFor(tool: string, when?: unknown): number | null {
  if (tool === "matches") return when === "today" || when === "live" || when === "weekend" ? 60 : 300;
  if (tool === "team") return 60; // its next match may be the live one
  if (tool === "standings" || tool === "scorers" || tool === "head2head") return 600;
  return null;
}

export const TOOL_SPECS: ToolSpec[] = [...QUERY_SPECS, ...MUTATION_SPECS];
