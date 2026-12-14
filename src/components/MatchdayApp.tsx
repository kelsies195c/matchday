"use client";

import { mergeStatements, Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { library } from "@/lib/library";
import { askScreen, loadPins, makeToolProvider, MUTATIONS, savePins, type Freshness, type Pin } from "@/lib/client";
import { ALERT, useFollows, type Follow, type ScoreEvent } from "@/lib/follow";
import { completeStatements, screenTitle } from "@/lib/program";
import { AskContext } from "./controls";

/** Preset questions: each replays a recorded answer whose Queries still fetch live data. */
const PRESET_CARDS: [question: string, gives: string][] = [
  ["Today's matches", "Every game across Europe, live ones first"],
  ["How is Arsenal doing lately?", "Form, next match and the numbers that matter"],
  ["Compare Bayern and Dortmund this season", "Side by side, and every recent meeting"],
  ["Show me the relegation fight in La Liga", "The bottom of the table and the games they have left"],
  ["Who plays this weekend in the Premier League?", "The weekend's fixtures, with a switch for other leagues"],
];
export const PRESETS = PRESET_CARDS.map(([q]) => q);

/** The home page's own live block: a fixed OpenUI program, no model involved. */
const RIGHT_NOW = `root = Screen("Today", null, [list])
m = Query("matches", {when: "today", limit: 12}, {rows: []}, 60)
list = FixtureList(m.rows, "competition", "No matches today. Ask about this weekend instead.")`;

interface ScreenState {
  question: string;
  program: string;
  streaming: boolean;
  status: string;
  source?: string;
  pinId?: string;
  error?: string;
  /** program before this edit, kept so a failed edit can go back */
  base?: string;
}

const ago = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

function FreshnessLine({ f, compact }: { f: Freshness | null; compact?: boolean }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 2_000);
    return () => clearInterval(t);
  }, []);
  // The free data tier allows 10 calls a minute; a cold server queues its first fetches.
  if (compact) return <p className={`fresh${f?.stale ? " fresh--warn" : ""}`}>{f?.oldest ? `updated ${ago(f.oldest)}` : "Fetching…"}</p>;
  if (f?.waitingSince && Date.now() - f.waitingSince > 4000)
    return <p className="fresh fresh--warn">Waiting for football-data.org: the free tier allows 10 calls a minute, so this fetch is queued. It fills in by itself.</p>;
  if (!f || (!f.oldest && !f.error)) return <p className="fresh">Fetching live data…</p>;
  if (f.error && !f.oldest) return <p className="fresh fresh--warn">{f.error}</p>;
  return (
    <p className={`fresh${f.stale ? " fresh--warn" : ""}`}>
      {f.live ? <span className="fresh__dot" aria-hidden /> : null}
      {f.live ? "Live scores, " : ""}updated {ago(f.oldest!)}
      {f.stale ? ". Part of it is an older copy; football-data.org is busy and it refreshes by itself" : ""}
    </p>
  );
}

/** One rendered screen: its own tool provider, so its freshness line is about its own data. */
function LiveScreen({ program, streaming, onAsk, compact }: { program: string; streaming?: boolean; onAsk: (q: string) => void; compact?: boolean }) {
  const [fresh, setFresh] = useState<Freshness | null>(null);
  const tools = useMemo(() => makeToolProvider(setFresh), []);
  return (
    <AskContext.Provider value={onAsk}>
      <div className={`live${streaming ? " is-streaming" : ""}`}>
        <Renderer
          response={program}
          library={library}
          isStreaming={false}
          toolProvider={tools}
          publishObservability={false}
          onError={(errs) => {
            if (!streaming && errs.length) console.warn("[matchday] screen errors:", errs.map((e) => `${e.code} ${e.statementId ?? ""}: ${e.message}`).join(" | "));
          }}
        >
          <Renderer.Content style={{ opacity: 1 }} />
          <Renderer.QueryError>
            {compact ? (
              <p className="fresh fresh--warn">Waiting for football-data.org. It retries by itself.</p>
            ) : (
              <div className="error" role="alert">
                <p>Live data didn&rsquo;t load for part of this screen. It retries by itself; you can also retry now.</p>
                <Renderer.Retry>Retry</Renderer.Retry>
              </div>
            )}
          </Renderer.QueryError>
        </Renderer>
        {program && !streaming && /\bQuery\(/.test(program) ? <FreshnessLine f={fresh} compact={compact} /> : null}
      </div>
    </AskContext.Provider>
  );
}

/** Rewind mode says so on every screen: the evening of 12 Dec 2026, replayed from recorded data. */
function RewindBanner() {
  const [r, setR] = useState<{ clock: string; speed: number } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/status")
        .then((res) => res.json())
        .then((s) => alive && setR(s.rewind ?? null))
        .catch(() => {});
    load();
    const t = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  if (!r) return null;
  const at = new Date(r.clock).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
  return (
    <p className="rewind" role="note">
      <b>Rewind</b> The evening of 12 Dec 2026 replayed at {r.speed}× from football-data.org responses recorded that night. Match clock <span className="num">{at}</span> UTC.
    </p>
  );
}

function Icon({ d, label }: { d: string; label?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden={!label} aria-label={label} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
const PIN = "M12 17v5M9 3h6l-1 6 4 4H6l4-4-1-6z";
const SUN = "M12 3v2M12 19v2M5 12H3M21 12h-2M6.3 6.3 4.9 4.9M19.1 19.1l-1.4-1.4M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z";
const BACK = "M15 18l-6-6 6-6";

export function MatchdayApp() {
  const [pins, setPins] = useState<Pin[]>([]);
  const [pinsLoaded, setPinsLoaded] = useState(false);
  const [screen, setScreen] = useState<ScreenState | null>(null);
  const [draft, setDraft] = useState("");
  const [edit, setEdit] = useState("");
  const [showProgram, setShowProgram] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const install = useInstall();

  useEffect(() => {
    setPins(loadPins());
    setPinsLoaded(true);
  }, []);

  const updatePins = (next: Pin[]) => {
    setPins(next);
    savePins(next);
  };

  const run = useCallback(async (question: string, opts: { replay?: boolean; current?: string; pinId?: string } = {}) => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    const current = opts.current;
    setScreen((s) => ({
      question: current && s ? s.question : question,
      program: current ?? "",
      streaming: true,
      status: current ? "Changing the screen…" : opts.replay ? "Playing a recorded answer with today's live data…" : "Writing the screen…",
      pinId: current ? s?.pinId : opts.pinId,
      base: current,
    }));
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      const r = await askScreen({
        question,
        current,
        replay: opts.replay,
        signal: ctrl.signal,
        onText: (text) => {
          const done = completeStatements(text);
          let shown = done;
          if (current) {
            try {
              shown = done ? mergeStatements(current, done) : current;
            } catch {
              shown = current;
            }
          }
          setScreen((s) => (s && s.streaming ? { ...s, program: shown } : s));
        },
        onRepair: () => setScreen((s) => (s ? { ...s, status: "Fixing a problem in the screen…", program: current ?? "" } : s)),
      });
      if (ctrl.signal.aborted) return;
      setScreen((s) =>
        s
          ? {
              ...s,
              program: r.program,
              streaming: false,
              source: r.source,
              status: r.source === "replay" ? "Recorded answer. Every number on it is live." : r.source === "fallback" ? "That question didn't produce a usable screen." : "",
            }
          : s,
      );
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setScreen((s) => (s ? { ...s, streaming: false, program: s.base ?? s.program, error: (err as Error).message, status: "" } : s));
    }
  }, []);

  const ask = useCallback(
    (q: string) => {
      const question = q.trim();
      if (!question) return;
      setDraft("");
      setEdit("");
      run(question, { replay: PRESETS.includes(question) });
    },
    [run],
  );

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!draft.trim()) return e.currentTarget.querySelector("input")?.focus();
    ask(draft);
  };
  const onEdit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!edit.trim()) return e.currentTarget.querySelector("input")?.focus();
    if (!screen || !edit.trim() || screen.streaming) return;
    const q = edit.trim();
    setEdit("");
    run(q, { current: screen.program });
  };

  const pinned = screen?.pinId ? pins.find((p) => p.id === screen.pinId) : undefined;
  const togglePin = () => {
    if (!screen || screen.streaming || !screen.program) return;
    if (pinned && pinned.program === screen.program) {
      updatePins(pins.filter((p) => p.id !== pinned.id));
      setScreen({ ...screen, pinId: undefined });
      return;
    }
    const pin: Pin = { id: pinned?.id ?? crypto.randomUUID(), title: screenTitle(screen.program) ?? screen.question, question: screen.question, program: screen.program, pinnedAt: Date.now() };
    updatePins(pinned ? pins.map((p) => (p.id === pin.id ? pin : p)) : [pin, ...pins]);
    setScreen({ ...screen, pinId: pin.id });
  };

  const toggleTheme = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    localStorage.setItem("matchday.theme", root.dataset.theme);
  };

  const goHome = () => {
    abort.current?.abort();
    setScreen(null);
  };

  return (
    <div className="app">
      <header className="top">
        <div className="top__bar">
          <button type="button" className="brand" onClick={goHome} aria-label="My Matchday">
            Matchday
          </button>
          <nav className="top__nav">
            <button type="button" className={!screen ? "is-on" : ""} onClick={goHome}>
              My Matchday{pins.length ? <span className="count num">{pins.length}</span> : null}
            </button>
            {install ? (
              <button type="button" className="install" onClick={install}>
                Install
              </button>
            ) : null}
            <button type="button" className="iconbtn" onClick={toggleTheme} aria-label="Switch light or dark">
              <Icon d={SUN} />
            </button>
          </nav>
        </div>
        <form className="ask" onSubmit={onSubmit} role="search">
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about a club or a league" aria-label="Ask about football" maxLength={300} enterKeyHint="go" />
          <button type="submit">Show</button>
        </form>
      </header>
      <RewindBanner />
      <Alerts />

      <main className="main">
        {screen ? (
          <div className="view">
            <div className="view__bar">
              <button type="button" className="ghost" onClick={goHome}>
                <Icon d={BACK} /> My Matchday
              </button>
              <span className="view__q" title={screen.question}>
                {screen.question}
              </span>
              <button type="button" className={`ghost${showProgram ? " is-on" : ""}`} onClick={() => setShowProgram((v) => !v)} aria-expanded={showProgram} disabled={!screen.program}>
                Program
              </button>
              <button type="button" className={`pinbtn${pinned ? " is-pinned" : ""}`} onClick={togglePin} disabled={screen.streaming || !screen.program}>
                <Icon d={PIN} />
                {pinned ? (pinned.program === screen.program ? "Pinned" : "Update pin") : "Pin"}
              </button>
            </div>
            {showProgram && screen.program ? (
              <figure className="program">
                <figcaption>The OpenUI Lang program the model wrote for this screen. The data comes from the Queries, not from the model.</figcaption>
                <pre>{screen.program}</pre>
              </figure>
            ) : null}
            {screen.status ? (
              <p className={`status${screen.streaming ? " is-busy" : ""}${screen.source === "fallback" ? " status--warn" : ""}`} role="status">
                {screen.status}
              </p>
            ) : null}
            {screen.error ? (
              <div className="error" role="alert">
                <p>{screen.error}</p>
                <button type="button" onClick={() => run(screen.question, { current: screen.base })}>
                  Try again
                </button>
              </div>
            ) : null}
            {screen.program ? <LiveScreen program={screen.program} streaming={screen.streaming} onAsk={ask} /> : screen.streaming ? <div className="skeleton" aria-hidden /> : null}
            {!screen.streaming && screen.program ? (
              <form className="edit" onSubmit={onEdit}>
                <div className="edit__row">
                  <input value={edit} onChange={(e) => setEdit(e.target.value)} placeholder="Change this screen" aria-label="Change this screen" aria-describedby="edit-hint" maxLength={300} />
                  <button type="submit">Change</button>
                </div>
                <p className="edit__hint" id="edit-hint">
                  For example: add their top scorer, or show the table instead. The rest of the screen stays as it is.
                </p>
              </form>
            ) : null}
          </div>
        ) : (
          pinsLoaded && <Home pins={pins} onAsk={ask} onOpen={(p) => setScreen({ question: p.question, program: p.program, streaming: false, status: "", pinId: p.id })} onUnpin={(id) => updatePins(pins.filter((p) => p.id !== id))} />
        )}
      </main>

      <footer className="foot">
        Data by <a href="https://www.football-data.org" target="_blank" rel="noreferrer">football-data.org</a>. Free-tier scores arrive about five minutes late. Screens are written by a model in{" "}
        <a href="https://www.openui.com" target="_blank" rel="noreferrer">OpenUI</a>; the numbers never pass through it.
      </footer>
    </div>
  );
}

/** A followed club's card: a fixed OpenUI program (no model), its live or next match, refreshed every minute. */
const followProgram = (f: Follow) => `root = Screen(${JSON.stringify(f.name ?? "")}, null, [card])
t = Query("team", {team: ${f.id}}, {team: {}, next: null, last: null}, 60)
card = ScoreCard(t.next ? t.next : t.last)`;

function Following({ follows, onAsk }: { follows: Follow[]; onAsk: (q: string) => void }) {
  return (
    <section className="following" aria-label="Clubs you follow">
      <h2 className="home__label">Following</h2>
      <div className="following__list">
        {follows.map((f) => (
          <div className="followcard" key={f.id}>
            <LiveScreen program={followProgram(f)} onAsk={onAsk} compact />
            <div className="followcard__bar">
              <button type="button" className="ghost" onClick={() => onAsk(`How is ${f.name ?? "this club"} doing lately?`)}>
                Open
              </button>
              <button type="button" className="ghost" onClick={() => void MUTATIONS.follow({ team: f.id, on: false })}>
                Unfollow
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

const TAB = "matchday.pinTab";

/** Pinned screens on top: one tab per pin, the chosen one live below. Phones get one screen, not a scroll of all of them. */
function Pinned({ pins, onAsk, onOpen, onUnpin }: { pins: Pin[]; onAsk: (q: string) => void; onOpen: (p: Pin) => void; onUnpin: (id: string) => void }) {
  const [tab, setTab] = useState<string | null>(null);
  useEffect(() => setTab(localStorage.getItem(TAB)), []);
  const current = pins.find((p) => p.id === tab) ?? pins[0];
  const choose = (id: string) => {
    setTab(id);
    localStorage.setItem(TAB, id);
  };
  return (
    <section className="pinned" aria-label="Pinned screens">
      <div className="pinned__head">
        <h2 className="home__label">Pinned</h2>
        {pins.length > 1 ? (
          <div className="pinned__tabs" role="tablist" aria-label="Pinned screens">
            {pins.map((p) => (
              <button type="button" role="tab" key={p.id} aria-selected={p.id === current.id} className={p.id === current.id ? "is-on" : ""} onClick={() => choose(p.id)}>
                {p.title}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="pin" role={pins.length > 1 ? "tabpanel" : undefined} aria-label={current.title}>
        <div className="pin__bar">
          <button type="button" className="ghost" onClick={() => onOpen(current)}>
            Open
          </button>
          <button type="button" className="ghost" onClick={() => onUnpin(current.id)}>
            Unpin
          </button>
        </div>
        <LiveScreen key={current.id} program={current.program} onAsk={onAsk} />
      </div>
    </section>
  );
}

function Home({ pins, onAsk, onOpen, onUnpin }: { pins: Pin[]; onAsk: (q: string) => void; onOpen: (p: Pin) => void; onUnpin: (id: string) => void }) {
  const follows = useFollows();
  const mine = pins.length > 0 || follows.length > 0;
  return (
    <div className={`home${mine ? " home--mine" : " home--first"}`}>
      {mine ? null : (
        <div className="intro">
          <h1 className="intro__title">Your matchday, built from questions.</h1>
          <p className="intro__lead">Ask about any club, league or round and get a screen made for that question. Its scores, tables and fixtures keep updating by themselves. Pin a screen or follow a club and it waits here.</p>
        </div>
      )}
      {follows.length ? <Following follows={follows} onAsk={onAsk} /> : null}
      {pins.length ? <Pinned pins={pins} onAsk={onAsk} onOpen={onOpen} onUnpin={onUnpin} /> : null}
      <aside className="rightnow" aria-label="Today's matches">
        <LiveScreen program={RIGHT_NOW} onAsk={onAsk} />
        <button type="button" className="rightnow__all" onClick={() => onAsk("Today's matches")}>
          Open the full scoreboard
        </button>
      </aside>
      <div className="presets">
        <h2 className="presets__title">{mine ? "Ask something else" : "Try a question"}</h2>
        <div className="presets__list">
          {PRESET_CARDS.map(([q, gives]) => (
            <button type="button" key={q} className="qcard" onClick={() => onAsk(q)}>
              <span className="qcard__q">{q}</span>
              <span className="qcard__gives">{gives}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Score alerts inside the app: shown whether or not system notifications are allowed. */
function Alerts() {
  const [list, setList] = useState<(ScoreEvent & { key: number })[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const ev = { ...(e as CustomEvent<ScoreEvent>).detail, key: Date.now() + Math.random() };
      setList((l) => [...l.slice(-2), ev]);
      setTimeout(() => setList((l) => l.filter((x) => x.key !== ev.key)), 12_000);
    };
    window.addEventListener(ALERT, on);
    return () => window.removeEventListener(ALERT, on);
  }, []);
  if (!list.length) return null;
  return (
    <div className="alerts" role="status" aria-live="polite">
      {list.map((a) => (
        <div className={`alert alert--${a.kind}`} key={a.key}>
          {a.crest ? <img src={a.crest} alt="" width={28} height={28} /> : null}
          <div>
            <b>{a.title}</b>
            <span>{a.body}</span>
          </div>
          <button type="button" aria-label="Dismiss" onClick={() => setList((l) => l.filter((x) => x.key !== a.key))}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

/** Install as an app where the browser offers it (Chrome, Edge, Android); the service worker makes it installable. */
function useInstall() {
  const [prompt, setPrompt] = useState<(Event & { prompt: () => Promise<void> }) | null>(null);
  useEffect(() => {
    if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const on = (e: Event) => {
      e.preventDefault();
      setPrompt(e as Event & { prompt: () => Promise<void> });
    };
    const done = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", on);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", on);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  return prompt
    ? () => {
        void prompt.prompt();
        setPrompt(null);
      }
    : null;
}
