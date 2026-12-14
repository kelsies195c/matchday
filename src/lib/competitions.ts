// The competitions football-data.org's free tier covers. Shared by the server (prompt, tools) and the
// browser (the "Not covered" screen lists them).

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
