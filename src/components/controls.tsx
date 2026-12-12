// Interactive parts: filters bound to $state (no model call) and follow-up questions (a new screen).

import { createContext, useContext } from "react";
import { useStateField } from "@openuidev/react-lang";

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
