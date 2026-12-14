// Interactive parts: filters bound to $state (no model call) and follow-up questions (a new screen).

import { createContext, useContext, useEffect, useState } from "react";
import { useStateField, useTriggerAction } from "@openuidev/react-lang";
import { MUTATIONS } from "@/lib/client";
import { COMPETITIONS } from "@/lib/competitions";
import { calendarResults, rememberTeam, useFollows } from "@/lib/follow";
import { asTeam } from "./parts";

/** The host's "ask a new question" callback. */
export const AskContext = createContext<(q: string) => void>(() => {});

interface Option {
  value: string | number;
  label: string;
}
const options = (v: unknown): Option[] =>
  (Array.isArray(v) ? v : []).flatMap((o) =>
    o && typeof o === "object" && "value" in o ? [{ value: (o as Option).value, label: String((o as Option).label ?? (o as Option).value) }] : typeof o === "string" || typeof o === "number" ? [{ value: o, label: String(o) }] : [],
  );

export function PickerView({ label, items, value }: { label: string; items: unknown; value: unknown }) {
  const field = useStateField<string | number | null>("picker", value as never);
  const opts = options(items);
  const current = field.value == null ? "" : String(field.value);
  // A short list is a row of chips, one tap each; a long one (all 20 clubs) stays a select.
  if (opts.length > 1 && opts.length <= 14)
    return (
      <div className="picker picker--chips">
        <span className="picker__label" id={`pk-${label}`}>
          {label}
        </span>
        <div className="picker__chips" role="radiogroup" aria-labelledby={`pk-${label}`}>
          {opts.map((o) => {
            const on = String(o.value) === current;
            return (
              <button type="button" role="radio" aria-checked={on} className={on ? "is-on" : ""} key={String(o.value)} onClick={() => field.setValue(o.value as never)}>
                {o.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  return (
    <label className="picker">
      <span className="picker__label">{label}</span>
      <select
        value={current}
        onChange={(e) => {
          const o = opts.find((x) => String(x.value) === e.target.value);
          field.setValue((o?.value ?? e.target.value) as never);
        }}
      >
        {!opts.some((o) => String(o.value) === current) ? <option value={current}>{current ? "…" : "Choose"}</option> : null}
        {opts.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function StepperView({ label, value, min, max, start }: { label: string; value: unknown; min?: number; max?: number; start?: unknown }) {
  const field = useStateField<number | null>("stepper", value as never);
  const n = Number(field.value) || Number(start) || min || 1;
  const lo = min ?? 1;
  const hi = max ?? 99;
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => field.setValue(Math.max(lo, n - 1) as never)} disabled={n <= lo} aria-label={`Previous ${label.toLowerCase()}`}>
        ‹
      </button>
      <span className="stepper__value">
        {label} <b className="num">{n}</b>
      </span>
      <button type="button" onClick={() => field.setValue(Math.min(hi, n + 1) as never)} disabled={n >= hi} aria-label={`Next ${label.toLowerCase()}`}>
        ›
      </button>
    </div>
  );
}

export function FollowUpsView({ items }: { items: unknown }) {
  const ask = useContext(AskContext);
  const list = (Array.isArray(items) ? items : []).filter((x): x is string => typeof x === "string" && x.trim() !== "").slice(0, 4);
  if (!list.length) return null;
  return (
    <nav className="followups" aria-label="Ask next">
      {list.map((q) => (
        <button type="button" key={q} onClick={() => ask(q)}>
          {q}
        </button>
      ))}
    </nav>
  );
}

// ---------- actions: the screen's Mutations ----------
type Plan = Parameters<ReturnType<typeof useTriggerAction>>[2];
const teamOf = (v: unknown): { id: number; name: string; crest?: string } | null => {
  if (typeof v === "number") return { id: v, name: "" };
  const t = asTeam(v);
  return t && t.id ? t : null;
};

/** Runs the action the screen gave the button; with none (an older pin), runs the tool directly. */
function useRun(action: unknown, direct: () => Promise<unknown>) {
  const trigger = useTriggerAction();
  return async (label: string) => {
    if (action && typeof action === "object") await trigger(label, undefined, action as Plan);
    else await direct().catch(() => {});
  };
}

const BELL = "M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0";
const CAL = "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z";
function Glyph({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export function FollowButtonView({ team, action }: { team: unknown; action?: unknown }) {
  const t = teamOf(team);
  const follows = useFollows();
  const [busy, setBusy] = useState(false);
  const on = !!t && follows.some((f) => f.id === t.id);
  const run = useRun(action, () => MUTATIONS.follow({ team: t?.id }));
  const [perm, setPerm] = useState<string>("default");
  useEffect(() => setPerm(typeof Notification === "undefined" ? "unsupported" : Notification.permission), [on]);
  if (!t) return <span className="act act--loading" aria-hidden />;
  rememberTeam(t);
  const click = async () => {
    // Asked inside the tap itself: browsers only show the permission prompt for a user gesture.
    if (!on && typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission().then(setPerm);
    setBusy(true);
    await run(on ? `Unfollow ${t.name}` : `Follow ${t.name}`);
    setBusy(false);
  };
  const name = t.name || "this club";
  return (
    <div className="act-wrap">
      <button type="button" className={`act${on ? " is-on" : ""}`} onClick={click} disabled={busy} aria-pressed={on}>
        <Glyph d={BELL} />
        {on ? `Following ${name}` : `Follow ${name}`}
      </button>
      {on ? (
        <p className="act__note">
          {perm === "granted" ? "Alerts for kick-off, goals and full time" : perm === "denied" ? "Notifications are blocked, so alerts show inside Matchday" : "Alerts show inside Matchday"} while a Matchday tab is open. Its card is on My Matchday.
        </p>
      ) : null}
    </div>
  );
}

export function CalendarButtonView({ team, action }: { team: unknown; action?: unknown }) {
  const t = teamOf(team);
  const [state, setState] = useState<{ busy?: boolean; done?: { count: number; subscribe: string }; failed?: boolean }>({});
  const run = useRun(action, () => MUTATIONS.calendar({ team: t?.id }));
  if (!t) return <span className="act act--loading" aria-hidden />;
  const click = async () => {
    setState({ busy: true });
    await run(`Add ${t.name || "the club"}'s fixtures to my calendar`);
    const done = calendarResults.get(t.id);
    setState(done ? { done } : { failed: true });
  };
  return (
    <div className="act-wrap">
      <button type="button" className={`act${state.done ? " is-on" : ""}`} onClick={click} disabled={state.busy}>
        <Glyph d={CAL} />
        {state.busy ? "Getting fixtures…" : state.done ? `${state.done.count} fixtures downloaded` : "Add fixtures to my calendar"}
      </button>
      {state.done ? (
        <p className="act__note">
          Open the .ics file to add them. Kick-off times move, so you can{" "}
          <a href={state.done.subscribe}>subscribe instead</a> and your calendar keeps them current.
        </p>
      ) : state.failed ? (
        <p className="act__note act__note--warn">Fixtures didn&rsquo;t load. Try again in a minute.</p>
      ) : null}
    </div>
  );
}

/** The answer for a club, league or cup the free data doesn't have: what it is, and what Matchday does cover. */
export function NotCoveredView({ asked, reason }: { asked?: string; reason?: string }) {
  const ask = useContext(AskContext);
  const what = (asked ?? "").trim() || "That";
  return (
    <div className="notcov">
      <p className="notcov__kicker">Not covered</p>
      <p className="notcov__title">{what} isn&rsquo;t in Matchday&rsquo;s data.</p>
      <p className="notcov__why">
        {reason?.trim() ? `${reason.trim()} ` : ""}Matchday reads the free tier of football-data.org, which has these {COMPETITIONS.length} competitions, live. Tap one:
      </p>
      <ul className="notcov__list">
        {COMPETITIONS.map((c) => (
          <li key={c.code}>
            <button type="button" onClick={() => ask(c.league ? `Show me the ${c.name} table` : `${c.name} matches this week`)}>
              <span className="notcov__code num">{c.code}</span>
              {c.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
