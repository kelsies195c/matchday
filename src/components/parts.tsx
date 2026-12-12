// The small sports parts every screen is composed from. Pure views: they draw whatever rows a Query gives
// them, and the empty defaults the model writes while the data loads.

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export interface TeamRef {
  id: number;
  name: string;
  tla?: string;
  crest?: string;
  color?: string;
}
export interface MatchRow {
  id: number;
  comp: string;
  compName: string;
  matchday: number | null;
  utcDate: string;
  status: "upcoming" | "live" | "ht" | "ft" | "off";
  home: TeamRef;
  away: TeamRef;
  hs: number | null;
  as: number | null;
  winner: "home" | "away" | "draw" | null;
  result?: "W" | "D" | "L" | null;
  opponent?: TeamRef;
  venue?: "H" | "A";
}

type Anyish = Record<string, unknown> | null | undefined;
const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const isTeam = (v: unknown): v is TeamRef => !!v && typeof v === "object" && "name" in v && "id" in v;
const isMatch = (v: unknown): v is MatchRow => !!v && typeof v === "object" && "home" in v && "away" in v && "utcDate" in v;
/** Accepts a TeamRef, a team tool result ({team: TeamRef}) or a standings row. */
export const asTeam = (v: unknown): TeamRef | null => (isTeam(v) ? v : v && typeof v === "object" && isTeam((v as Anyish)!.team) ? ((v as Anyish)!.team as TeamRef) : null);

// ---------- time, in the reader's timezone ----------
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, o);
const kickoff = (iso: string) => fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso);
  const key = (x: Date) => x.toLocaleDateString("en-CA");
  const diff = Math.round((Date.parse(key(d)) - Date.parse(key(now))) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return fmt({ weekday: "long", day: "numeric", month: "short" }).format(d);
}
const shortDate = (iso: string) => fmt({ day: "numeric", month: "short" }).format(new Date(iso));

/** Re-render every 30 s so "Today", "LIVE" and ages stay true. */
function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

// ---------- atoms ----------
export function Crest({ team, size = 24 }: { team: TeamRef | null | undefined; size?: number }) {
  if (!team?.crest) return <span className="crest crest--blank" style={{ width: size, height: size }} aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="crest" src={team.crest} alt="" width={size} height={size} loading="lazy" />;
}

const RESULT_WORD = { W: "Win", D: "Draw", L: "Loss" } as const;

export function ResultChip({ r, title }: { r: "W" | "D" | "L" | null | undefined; title?: string }) {
  if (!r) return <span className="chip chip--none" aria-hidden />;
  return (
    <span className={`chip chip--${r}`} title={title ?? RESULT_WORD[r]} aria-label={title ?? RESULT_WORD[r]}>
      {r}
    </span>
  );
}

function StatusBadge({ m }: { m: MatchRow }) {
  if (m.status === "live") return <span className="badge badge--live">Live</span>;
  if (m.status === "ht") return <span className="badge badge--live">Half time</span>;
  if (m.status === "ft") return <span className="badge">Full time</span>;
  if (m.status === "off") return <span className="badge badge--off">Postponed</span>;
  return <span className="badge badge--ko">{kickoff(m.utcDate)}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

// ---------- layout ----------
const squash = (s?: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
/** True when b says nothing a already says ("Matchday 14" under "Bundesliga Matchday 14"). */
const repeats = (a?: string, b?: string) => !!squash(b) && squash(a).includes(squash(b));
const SectionTitle = createContext<string | undefined>(undefined);

export function ScreenView({ title, subtitle, children }: { title?: string; subtitle?: string; children: ReactNode }) {
  return (
    <article className="screen">
      <header className="screen__head">
        <h1 className="screen__title">{title || " "}</h1>
        {subtitle && !repeats(title, subtitle) ? <p className="screen__dek">{subtitle}</p> : null}
      </header>
      <div className="screen__body">{children}</div>
    </article>
  );
}

export function SectionView({ title, wide, children }: { title?: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`section${wide ? " section--wide" : ""}`}>
      {title ? <h2 className="section__title">{title}</h2> : null}
      <SectionTitle.Provider value={title}>{children}</SectionTitle.Provider>
    </section>
  );
}

export const RowView = ({ children }: { children: ReactNode }) => <div className="row">{children}</div>;

// ---------- team ----------
export function TeamHeaderView({ data }: { data: Anyish }) {
  const t = asTeam(data);
  const d = (data ?? {}) as Record<string, unknown>;
  const team = (d.team ?? {}) as Record<string, unknown>;
  if (!t) return <div className="teamhead teamhead--loading" />;
  const colors = arr<string>(team.colors);
  const style = { "--c1": colors[0] ?? t.color ?? "var(--ink)", "--c2": colors[1] ?? colors[0] ?? t.color ?? "var(--ink)" } as CSSProperties;
  const pos = d.position as number | null;
  const comp = (d.competition as { name?: string } | null)?.name;
  return (
    <div className="teamhead" style={style}>
      <div className="teamhead__stripe" aria-hidden />
      <Crest team={t} size={64} />
      <div className="teamhead__text">
        <div className="teamhead__name">{t.name}</div>
        <div className="teamhead__meta">
          {[team.coach ? `Coach ${team.coach}` : null, team.venue as string | null].filter(Boolean).join(", ")}
        </div>
      </div>
      {pos ? (
        <div className="teamhead__pos" title={comp ? `${comp} position` : "League position"}>
          <span className="teamhead__posnum">{ordinal(pos)}</span>
          <span className="teamhead__poslabel">
            {comp ?? "League"}
            {d.points != null ? `, ${d.points} pts` : ""}
          </span>
        </div>
      ) : null}
    </div>
  );
}

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

export function FormStripView({ items, label: given }: { items: unknown; label?: string }) {
  const list = arr<unknown>(items);
  const section = useContext(SectionTitle);
  const label = repeats(section, given) ? undefined : given;
  return (
    <div className="form">
      {label ? <span className="form__label">{label}</span> : null}
      <div className="form__chips">
        {list.length === 0
          ? Array.from({ length: 5 }, (_, i) => <ResultChip key={i} r={null} />)
          : list.map((x, i) =>
              isMatch(x) ? (
                <span className="form__item" key={x.id}>
                  <ResultChip r={x.result} title={`${x.result ? RESULT_WORD[x.result] : ""} ${x.venue === "H" ? "v" : "at"} ${x.opponent?.name ?? ""}, ${x.hs}–${x.as}, ${shortDate(x.utcDate)}`} />
                  <span className="form__opp">
                    <Crest team={x.opponent} size={16} />
                    <span className="num">
                      {x.venue === "H" ? `${x.hs}–${x.as}` : `${x.as}–${x.hs}`}
                    </span>
                  </span>
                </span>
              ) : (
                <ResultChip key={i} r={(["W", "D", "L"].includes(String(x)) ? x : null) as "W" | "D" | "L" | null} />
              ),
            )}
      </div>
      {list.length > 1 ? <span className="form__dir">oldest to latest</span> : null}
    </div>
  );
}

// ---------- matches ----------
/** A team's goals; a change after the first render (a goal landing on a refresh) flashes once. */
function Goals({ value }: { value: number | null }) {
  const prev = useRef(value);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (prev.current === value) return;
    const scored = prev.current != null || value != null;
    prev.current = value;
    if (!scored) return;
    setFresh(true);
    const t = setTimeout(() => setFresh(false), 4000);
    return () => clearTimeout(t);
  }, [value]);
  return <span className={`score__goals num${fresh ? " is-new" : ""}`}>{value ?? ""}</span>;
}

export function ScoreCardView({ match, big = true, inGroup = false }: { match: unknown; big?: boolean; inGroup?: boolean }) {
  useTick();
  if (!isMatch(match)) return big ? <div className="score score--loading" /> : null;
  const m = match;
  const started = m.hs != null;
  const live = m.status === "live" || m.status === "ht";
  const side = (t: TeamRef, goals: number | null, won: boolean) => (
    <div className={`score__team score__team--${t === m.home ? "home" : "away"}${won ? " is-won" : ""}`} style={{ "--tc": t.color ?? "var(--ink)" } as CSSProperties}>
      <Crest team={t} size={big ? 44 : 28} />
      <span className="score__name">{t.name}</span>
      <Goals value={started ? goals : null} />
    </div>
  );
  return (
    <div className={`score${big ? " score--big" : ""}${live ? " is-live" : ""}`} data-match={m.id} data-status={m.status}>
      <div className="score__top">
        <span className="score__comp">{inGroup ? (m.matchday ? `Matchday ${m.matchday}` : "") : `${m.compName}${m.matchday ? `, matchday ${m.matchday}` : ""}`}</span>
        <StatusBadge m={m} />
      </div>
      {side(m.home, m.hs, m.winner === "home")}
      {big ? <div className="score__mid num">{started ? `${m.hs}–${m.as}` : m.status === "off" ? "P–P" : kickoff(m.utcDate)}</div> : null}
      {side(m.away, m.as, m.winner === "away")}
      {!started ? <div className="score__when">{dayLabel(m.utcDate)}</div> : null}
    </div>
  );
}

/** Live first, then still to come, then finished: what a fan looks for on a busy day. */
const ORDER: Record<string, number> = { live: 0, ht: 0, upcoming: 1, ft: 2, off: 3 };

export function ScoreCardsView({ matches, empty, loading }: { matches: unknown; empty?: string; loading?: boolean }) {
  const list = arr<MatchRow>(matches)
    .filter(isMatch)
    .map((m, i) => [m, i] as const)
    .sort((a, b) => (ORDER[a[0].status] ?? 1) - (ORDER[b[0].status] ?? 1) || a[1] - b[1])
    .map(([m]) => m);
  if (!list.length) return loading ? <div className="scores scores--loading" aria-hidden /> : <Empty>{empty ?? "No matches."}</Empty>;
  const comps = new Map<string, MatchRow[]>();
  for (const m of list) comps.set(m.compName, [...(comps.get(m.compName) ?? []), m]);
  // A busy day reads like a scoreboard: one heading per competition, live competitions first.
  if (list.length > 6 && comps.size > 1)
    return (
      <div className="board">
        {[...comps].map(([name, ms]) => {
          const live = ms.filter((m) => m.status === "live" || m.status === "ht").length;
          return (
            <div className="board__group" key={name}>
              <h3 className="board__comp">
                {name}
                {live ? <span className="board__live num">{live} live</span> : null}
              </h3>
              <div className="scores scores--board">
                {ms.map((m) => (
                  <ScoreCardView key={m.id} match={m} big={false} inGroup />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  return (
    <div className="scores">
      {list.map((m) => (
        <ScoreCardView key={m.id} match={m} big={false} />
      ))}
    </div>
  );
}

export function FixtureListView({ matches, groupBy = "day", empty, loading }: { matches: unknown; groupBy?: string; empty?: string; loading?: boolean }) {
  useTick();
  const list = arr<MatchRow>(matches).filter(isMatch);
  if (!list.length) return loading ? <div className="table table--loading" aria-hidden /> : <Empty>{empty ?? "No fixtures in this window."}</Empty>;
  const groups = new Map<string, MatchRow[]>();
  for (const m of list) {
    const k = groupBy === "competition" ? m.compName : groupBy === "matchday" ? `Matchday ${m.matchday ?? ""}` : groupBy === "none" ? "" : dayLabel(m.utcDate);
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  return (
    <div className="fixtures">
      {[...groups].map(([k, ms]) => (
        <div className="fixtures__group" key={k || "all"}>
          {k ? <h3 className="fixtures__day">{k}</h3> : null}
          <ul>
            {ms.map((m) => {
              const started = m.hs != null;
              const live = m.status === "live" || m.status === "ht";
              return (
                <li key={m.id} className={`fx${live ? " is-live" : ""}`} data-match={m.id} data-status={m.status}>
                  <span className="fx__team fx__team--home">
                    <span className={m.winner === "home" ? "is-won" : ""}>{m.home.name}</span>
                    <Crest team={m.home} size={20} />
                  </span>
                  <span className={`fx__mid num${started ? " fx__mid--score" : ""}`}>
                    {started ? `${m.hs}–${m.as}` : m.status === "off" ? "P–P" : kickoff(m.utcDate)}
                  </span>
                  <span className="fx__team">
                    <Crest team={m.away} size={20} />
                    <span className={m.winner === "away" ? "is-won" : ""}>{m.away.name}</span>
                  </span>
                  <span className="fx__note">
                    {live ? <span className="badge badge--live">{m.status === "ht" ? "HT" : "Live"}</span> : groupBy === "day" || dayLabel(m.utcDate) === "Today" ? (m.status === "ft" ? m.result ? <ResultChip r={m.result} /> : "FT" : "") : shortDate(m.utcDate)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

// ---------- tables ----------
interface StandRow {
  pos: number;
  team: TeamRef;
  played: number;
  won: number;
  draw: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  form: ("W" | "D" | "L" | null)[];
  remaining: number;
  zone: string;
  gapToSafety: number;
  gapToLeader: number;
}
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function TableSliceView({ standings, columns = "compact", highlight }: { standings: Anyish; columns?: string; highlight?: unknown }) {
  const s = (standings ?? {}) as Record<string, unknown>;
  const rows = arr<StandRow>(s.rows);
  const zones = arr<{ zone: string; label: string }>(s.zones);
  const hl = new Set([s.highlight, ...(Array.isArray(highlight) ? highlight : [highlight])].filter((x) => x != null).map(Number));
  if (!rows.length) return <div className="table table--loading" />;
  const shown = zones.filter((z) => rows.some((r) => r.zone === z.zone));
  return (
    <div className="tablewrap">
      <table className={`table table--${columns}`}>
        <thead>
          <tr>
            <th className="t-pos" scope="col">
              <span className="sr">Position</span>
            </th>
            <th scope="col">Team</th>
            <th className="t-n" scope="col" title="Played">P</th>
            {columns === "full" ? (
              <>
                <th className="t-n" scope="col" title="Won">W</th>
                <th className="t-n" scope="col" title="Drawn">D</th>
                <th className="t-n" scope="col" title="Lost">L</th>
                <th className="t-n t-hide" scope="col" title="Goals for">GF</th>
                <th className="t-n t-hide" scope="col" title="Goals against">GA</th>
              </>
            ) : null}
            <th className="t-n" scope="col" title="Goal difference">GD</th>
            {columns === "gaps" ? (
              <>
                <th className="t-n" scope="col" title="Points above or below the safety line">Safety</th>
                <th className="t-n" scope="col" title="Matches left">Left</th>
              </>
            ) : null}
            {columns === "race" ? <th className="t-n" scope="col" title="Points behind the leader">Gap</th> : null}
            <th className="t-form t-hide" scope="col">Form</th>
            <th className="t-n t-pts" scope="col">Pts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.team.id} className={`z-${r.zone || "none"}${hl.has(r.team.id) ? " is-hl" : ""}${i > 0 && rows[i - 1].pos !== r.pos - 1 ? " is-gap" : ""}${i > 0 && rows[i - 1].zone !== r.zone ? " is-cut" : ""}`}>
              <td className="t-pos num">{r.pos}</td>
              <td className="t-team">
                <span className="t-teamcell">
                  <Crest team={r.team} size={20} />
                  {r.team.name}
                </span>
              </td>
              <td className="t-n num">{r.played}</td>
              {columns === "full" ? (
                <>
                  <td className="t-n num">{r.won}</td>
                  <td className="t-n num">{r.draw}</td>
                  <td className="t-n num">{r.lost}</td>
                  <td className="t-n num t-hide">{r.gf}</td>
                  <td className="t-n num t-hide">{r.ga}</td>
                </>
              ) : null}
              <td className="t-n num">{signed(r.gd)}</td>
              {columns === "gaps" ? (
                <>
                  <td className={`t-n num ${r.gapToSafety < 0 ? "neg" : ""}`}>{r.gapToSafety === 0 ? "0" : signed(r.gapToSafety)}</td>
                  <td className="t-n num">{r.remaining}</td>
                </>
              ) : null}
              {columns === "race" ? <td className="t-n num">{r.gapToLeader ? `−${r.gapToLeader}` : "–"}</td> : null}
              <td className="t-form t-hide">
                <span className="form__chips form__chips--mini">
                  {arr<"W" | "D" | "L">(r.form).map((f, j) => (
                    <ResultChip key={j} r={f} />
                  ))}
                </span>
              </td>
              <td className="t-n t-pts num">{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length ? (
        <ul className="legend">
          {shown.map((z) => (
            <li key={z.zone} className={`z-${z.zone}`}>
              {z.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export interface ColDef {
  label: string;
  values: unknown;
  kind?: string;
}
export function TableView({ columns }: { columns: ColDef[] }) {
  const cols = arr<ColDef>(columns).filter(Boolean);
  const n = Math.max(0, ...cols.map((c) => arr(c.values).length));
  if (!cols.length || !n) return <div className="table table--loading" />;
  const cell = (v: unknown, kind?: string) => {
    const t = asTeam(v);
    if (t)
      return (
        <span className="t-teamcell">
          <Crest team={t} size={18} />
          {t.name}
        </span>
      );
    if (isMatch(v)) return `${v.home.name} ${v.hs ?? ""}–${v.as ?? ""} ${v.away.name}`;
    if (v == null) return "";
    if (kind === "date" && typeof v === "string") return shortDate(v);
    return String(v);
  };
  return (
    <div className="tablewrap">
      <table className="table">
        <thead>
          <tr>
            {cols.map((c, i) => (
              <th key={i} scope="col" className={c.kind === "number" ? "t-n" : ""}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: n }, (_, r) => (
            <tr key={r}>
              {cols.map((c, i) => (
                <td key={i} className={c.kind === "number" ? "t-n num" : ""}>
                  {cell(arr(c.values)[r], c.kind)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- comparison ----------
const VersusContext = createContext<{ a: TeamRef | null; b: TeamRef | null }>({ a: null, b: null });

export function VersusView({ a, b, children }: { a: unknown; b: unknown; children: ReactNode }) {
  const ta = asTeam(a);
  const tb = asTeam(b);
  return (
    <VersusContext.Provider value={{ a: ta, b: tb }}>
      <div className="versus" style={{ "--ca": ta?.color ?? "var(--ink)", "--cb": tb?.color ?? "var(--muted)" } as CSSProperties}>
        <div className="versus__head">
          <span className="versus__team">
            <Crest team={ta} size={40} />
            <span>{ta?.name ?? ""}</span>
          </span>
          <span className="versus__v">v</span>
          <span className="versus__team versus__team--b">
            <span>{tb?.name ?? ""}</span>
            <Crest team={tb} size={40} />
          </span>
        </div>
        <div className="versus__body">{children}</div>
      </div>
    </VersusContext.Provider>
  );
}

export function StatBarView({ label, left, right, lowerIsBetter }: { label: string; left: unknown; right: unknown; lowerIsBetter?: boolean }) {
  const { a, b } = useContext(VersusContext);
  const l = Number(left) || 0;
  const r = Number(right) || 0;
  const total = Math.abs(l) + Math.abs(r);
  const share = total ? (Math.abs(l) / total) * 100 : 50;
  const best = l === r ? null : (l > r) !== !!lowerIsBetter ? "l" : "r";
  const known = left != null && right != null;
  return (
    <div className="statbar" style={{ "--ca": a?.color ?? "var(--accent)", "--cb": b?.color ?? "var(--muted)" } as CSSProperties}>
      <div className="statbar__nums">
        <span className={`num${best === "l" ? " is-best" : ""}`}>{known ? String(left) : "–"}</span>
        <span className="statbar__label">{label}</span>
        <span className={`num${best === "r" ? " is-best" : ""}`}>{known ? String(right) : "–"}</span>
      </div>
      <div className="statbar__track" aria-hidden>
        <span className="statbar__a" style={{ width: `${share}%` }} />
        <span className="statbar__b" style={{ width: `${100 - share}%` }} />
      </div>
    </div>
  );
}

export function H2HRecordView({ data }: { data: Anyish }) {
  const d = (data ?? {}) as Record<string, number | boolean | TeamRef | null>;
  const a = asTeam(d.a);
  const b = asTeam(d.b);
  if (!a || !b) return <div className="h2h h2h--loading" />;
  if (d.found === false || !d.played) return <Empty>No meetings between these clubs in the available data this season.</Empty>;
  const aw = Number(d.aWins), dr = Number(d.draws), bw = Number(d.bWins);
  const n = aw + dr + bw || 1;
  return (
    <div className="h2h" style={{ "--ca": a.color, "--cb": b.color } as CSSProperties}>
      <div className="h2h__nums">
        <span>
          <b className="num">{aw}</b> {a.name} wins
        </span>
        <span>
          <b className="num">{dr}</b> draws
        </span>
        <span>
          <b className="num">{bw}</b> {b.name} wins
        </span>
      </div>
      <div className="h2h__bar" aria-hidden>
        <span className="h2h__a" style={{ flexGrow: aw / n }} />
        <span className="h2h__d" style={{ flexGrow: dr / n }} />
        <span className="h2h__b" style={{ flexGrow: bw / n }} />
      </div>
      <p className="h2h__foot">
        Last {String(d.played)} meetings, goals {String(d.aGoals)}–{String(d.bGoals)}
      </p>
    </div>
  );
}

// ---------- generic ----------
export function MetricView({ label, value, hint }: { label: string; value: unknown; hint?: string }) {
  const v = value == null || value === "" ? "–" : typeof value === "object" ? "–" : String(value);
  return (
    <div className="metric">
      <span className="metric__value num">{v}</span>
      <span className="metric__label">{label}</span>
      {hint ? <span className="metric__hint">{hint}</span> : null}
    </div>
  );
}

export const TagView = ({ text, tone }: { text: unknown; tone?: string }) =>
  text == null || text === "" ? null : <span className={`tag tag--${tone ?? "plain"}`}>{String(text)}</span>;

export const TextView = ({ content, tone }: { content: unknown; tone?: string }) =>
  content == null || content === "" ? null : <p className={`text text--${tone ?? "body"}`}>{String(content)}</p>;

export const NoteView = ({ title, body }: { title: string; body?: unknown }) => (
  <aside className="note">
    <strong>{title}</strong>
    {body ? <span> {String(body)}</span> : null}
  </aside>
);
