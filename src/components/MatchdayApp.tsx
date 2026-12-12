"use client";

import { mergeStatements, Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { library } from "@/lib/library";
import { askScreen, loadPins, makeToolProvider, savePins, type Freshness, type Pin } from "@/lib/client";
import { completeStatements, screenTitle } from "@/lib/program";
import { AskContext } from "./controls";

/** Preset questions: each replays a recorded answer whose Queries still fetch live data. */
export const PRESETS = [
  "How is Arsenal doing lately?",
  "Who plays this weekend in the Premier League?",
  "Show me the relegation fight in La Liga",
  "Compare Bayern and Dortmund this season",
  "Today's matches",
];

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

function FreshnessLine({ f }: { f: Freshness | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 2_000);
    return () => clearInterval(t);
  }, []);
  // The free data tier allows 10 calls a minute; a cold server queues its first fetches.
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
function LiveScreen({ program, streaming, onAsk }: { program: string; streaming?: boolean; onAsk: (q: string) => void }) {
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
            <div className="error" role="alert">
              <p>Live data didn&rsquo;t load for part of this screen. It retries by itself; you can also retry now.</p>
              <Renderer.Retry>Retry</Renderer.Retry>
            </div>
          </Renderer.QueryError>
        </Renderer>
        {program && !streaming ? <FreshnessLine f={fresh} /> : null}
      </div>
    </AskContext.Provider>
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
  const [screen, setScreen] = useState<ScreenState | null>(null);
  const [draft, setDraft] = useState("");
  const [edit, setEdit] = useState("");
  const abort = useRef<AbortController | null>(null);

  useEffect(() => setPins(loadPins()), []);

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

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    ask(draft);
  };
  const onEdit = (e: FormEvent) => {
    e.preventDefault();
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
            <button type="button" className="iconbtn" onClick={toggleTheme} aria-label="Switch light or dark">
              <Icon d={SUN} />
            </button>
          </nav>
        </div>
        <form className="ask" onSubmit={onSubmit} role="search">
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about a club, a league or a matchday" aria-label="Ask about football" maxLength={300} enterKeyHint="go" />
          <button type="submit" disabled={!draft.trim()}>
            Show
          </button>
        </form>
      </header>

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
              <button type="button" className={`pinbtn${pinned ? " is-pinned" : ""}`} onClick={togglePin} disabled={screen.streaming || !screen.program}>
                <Icon d={PIN} />
                {pinned ? (pinned.program === screen.program ? "Pinned" : "Update pin") : "Pin"}
              </button>
            </div>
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
                <input value={edit} onChange={(e) => setEdit(e.target.value)} placeholder="Change this screen, e.g. add their top scorer" aria-label="Change this screen" maxLength={300} />
                <button type="submit" disabled={!edit.trim()}>
                  Change
                </button>
              </form>
            ) : null}
          </div>
        ) : (
          <Home pins={pins} onAsk={ask} onOpen={(p) => setScreen({ question: p.question, program: p.program, streaming: false, status: "", pinId: p.id })} onUnpin={(id) => updatePins(pins.filter((p) => p.id !== id))} />
        )}
      </main>

      <footer className="foot">
        Data by <a href="https://www.football-data.org" target="_blank" rel="noreferrer">football-data.org</a>. Free-tier scores arrive about five minutes late. Screens are written by a model in{" "}
        <a href="https://www.openui.com" target="_blank" rel="noreferrer">OpenUI</a>; the numbers never pass through it.
      </footer>
    </div>
  );
}

function Home({ pins, onAsk, onOpen, onUnpin }: { pins: Pin[]; onAsk: (q: string) => void; onOpen: (p: Pin) => void; onUnpin: (id: string) => void }) {
  return (
    <div className="home">
      {pins.length ? (
        <div className="pins">
          {pins.map((p) => (
            <section className="pin" key={p.id} aria-label={p.title}>
              <div className="pin__bar">
                <button type="button" className="ghost" onClick={() => onOpen(p)}>
                  Open
                </button>
                <button type="button" className="ghost" onClick={() => onUnpin(p.id)}>
                  Unpin
                </button>
              </div>
              <LiveScreen program={p.program} onAsk={onAsk} />
            </section>
          ))}
        </div>
      ) : (
        <div className="intro">
          <h1 className="intro__title">Your matchday, built from questions.</h1>
          <p className="intro__lead">Ask about any club, league or round. The answer is a screen made for that question, and its scores, tables and fixtures keep updating by themselves. Pin the screens you want to see here every time.</p>
        </div>
      )}
      <div className="presets">
        <h2 className="presets__title">{pins.length ? "Ask something else" : "Try one"}</h2>
        <div className="presets__list">
          {PRESETS.map((q) => (
            <button type="button" key={q} onClick={() => onAsk(q)}>
              {q}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
