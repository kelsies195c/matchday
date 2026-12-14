// An iCalendar (RFC 5545) file of a club's fixtures still to come. Each match keeps one UID, so importing
// the file again, or subscribing to its URL, moves a fixture whose kick-off changed instead of adding a copy.

import { TEAMS } from "./teams";

interface Side {
  id: number;
  name: string;
}
export interface IcsMatch {
  id: number;
  compName: string;
  matchday: number | null;
  utcDate: string;
  home: Side;
  away: Side;
  /** the date is set, the kick-off time isn't */
  tbc?: boolean;
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const day = (iso: string) => iso.slice(0, 10).replace(/-/g, "");
/** Text values escape \ ; , and newlines (RFC 5545 3.3.11). */
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lines longer than 75 octets fold onto the next line with a leading space (RFC 5545 3.1). */
export function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function toIcs(team: Side, rows: IcsMatch[], now: number, url?: string): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Matchday//Fixtures//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`${team.name} fixtures (Matchday)`)}`,
    "X-PUBLISHED-TTL:PT6H",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
  ];
  for (const m of rows) {
    const where = TEAMS.get(m.home.id)?.venue;
    const what = `${m.compName}${m.matchday ? `, matchday ${m.matchday}` : ""}`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:match-${m.id}@matchday`,
      `DTSTAMP:${stamp(now)}`,
      // A date with no kick-off time yet is an all-day event, so it doesn't pretend to know the hour.
      ...(m.tbc ? [`DTSTART;VALUE=DATE:${day(m.utcDate)}`] : [`DTSTART:${stamp(Date.parse(m.utcDate))}`, "DURATION:PT1H55M"]),
      `SUMMARY:${esc(`${m.home.name} v ${m.away.name}`)}`,
      `DESCRIPTION:${esc(`${what}.${m.tbc ? " Kick-off time not set yet." : ""} Times can move; re-download or subscribe to stay current. Data by football-data.org.`)}`,
      ...(where ? [`LOCATION:${esc(where)}`] : []),
      ...(url ? [`URL:${url}`] : []),
      `STATUS:${m.tbc ? "TENTATIVE" : "CONFIRMED"}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** "Man United" -> "man-united" for the file name. */
export const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "club";
