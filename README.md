# Matchday

Ask about a club, a league or a matchday and get a screen built for that question: Arsenal's form and next match,
the La Liga relegation fight with the games the bottom clubs have left, Bayern against Dortmund side by side, or
every match being played right now. The screen stays live on its own. Scores refresh every minute, tables every
ten, and a screen you pin to **My Matchday** reloads tomorrow with tomorrow's numbers, without asking the model
again.

A model writes each screen in [OpenUI Lang](https://github.com/thesysdev/openui). The model never sees a score.
It writes a small program that names the parts of the screen and the data each part needs, and the browser
fetches that data from our own API. Every number on screen comes from football-data.org at the moment you look.

**Try it: [master.d19cf8jvhss91.amplifyapp.com](https://master.d19cf8jvhss91.amplifyapp.com)** · [Demo video (1 min)](https://youtu.be/6hbbNXWiR9I)

Built for the Burn The Chat buildathon (OpenUI by Thesys), Application track.

![Home: question cards and today's matches, live](docs/shots/home-1440.png)

<p>
<img src="docs/shots/replay-5-today-390-done.png" alt="Today's matches on a phone, grouped by competition" width="260">
<img src="docs/shots/replay-1-arsenal-390-done.png" alt="Arsenal lately on a phone" width="260">
<img src="docs/shots/dark-compare-390-done.png" alt="Bayern v Dortmund on a phone, dark mode" width="260">
</p>

## Try it in 30 seconds

```bash
npm install
scripts/start-local.sh dev          # http://127.0.0.1:3100
```

`scripts/start-local.sh` loads `FOOTBALL_DATA_API_KEY` and the `OPENUI_LLM_*` variables from env files outside
the repo. Without a model it still runs: the five preset questions replay recorded answers whose Queries hit
the live API, so the scores are today's.

1. The home page already shows today's matches, live first. That block is a fixed OpenUI program, no model.
   Tap **Today's matches** for the full scoreboard, grouped by competition. Live games carry a yellow marker and
   update every 60 s.
2. Tap **Pin**, reload the page: the screen is back with fresh data and no model call.
3. Type "add their top scorer" in **Change this screen**. The model edits the program, it doesn't rewrite it.

## How a screen is built

This is the real program behind "Compare Bayern and Dortmund this season" (`replays/4-bayern-dortmund.json`):

```
root = Screen("Bayern vs Dortmund", null, [head, Row([formA, formB]), nextMatch, vs, record, Section("Past meetings", [meetings], true)])
a = Query("team", {team: 5}, {team: {}, form: [], next: null, last: null}, 60)
b = Query("team", {team: 4}, {team: {}, form: [], next: null, last: null}, 60)
h = Query("head2head", {teamA: 5, teamB: 4}, {rows: [], next: null}, 600)
head = TeamHeader(a)
formA = FormStrip(a.form, "Bayern last 5")
formB = FormStrip(b.form, "Dortmund last 5")
nextMatch = ScoreCard(a.next)
vs = Versus(a, b, [StatBar("Points", a.points, b.points), StatBar("Goals scored", a.gf, b.gf), StatBar("Goals conceded", a.ga, b.ga, true), StatBar("Form points", a.formPoints, b.formPoints)])
record = H2HRecord(h)
meetings = FixtureList(h.rows, "none", "Past meetings")
```

- `Query("team", {team: 5}, ..., 60)` calls `/api/tools/team` and refreshes it every 60 s. Team ids come from a
  list the model is given (167 clubs); the guard rejects any id that isn't on it.
- The parts are small and generic: `TeamHeader`, `FormStrip`, `ScoreCard(s)`, `FixtureList`, `TableSlice`,
  `Versus`, `StatBar`, `H2HRecord`, `Metric`, `Table`/`Col`, `Picker`, `Stepper`, `FollowUps`. There is no
  "comparison component"; the model composes one from parts.
- Filters are `$state`: `Picker("League", leagues, $league)` with `Query("standings", {competition: $league})`
  re-runs the query when you tap another league chip. No model call.
- The guard puts the root first so the screen streams top-down, moves filters to the top and follow-up
  questions to the end, whatever order the model wrote them in.
- Pinning saves the program text in localStorage. Reopening it runs the Queries again.

## Architecture

```
browser                                   Next.js server                              outside
───────                                   ──────────────                              ───────
question ──POST /api/screen──────────────► system prompt (generated from the library)
                                           model stream ◄──────────────────────────── OpenAI-compatible LLM
          ◄── statements as they complete ─ guard: parse with lang-core, check tools,
                                           ids, codes; repair once, else fallback
<Renderer> (react-lang)
  Query(...) ──GET /api/tools/<name>─────► tools: matches, standings, team,
  every 60 s / 10 min                      head2head, scorers, teams, competitions
                                           cache + rate-limit queue ───────────────► api.football-data.org v4
localStorage: pins (program text)
```

- `src/lib/library.tsx`: the component library (zod props, react views in `src/components/parts.tsx`).
- `src/server/prompt.ts`: rules and patterns; `npm run prompt` writes `docs/system-prompt.md`.
- `src/server/guard.ts`: validates every program, fixes common slips, builds the repair message and the fallback.
- `src/server/screen.ts`: streaming, one repair round, edits through lang-core's `mergeStatements`, replays.
- `src/server/tools.ts`: turns football-data responses into rows the parts can show (form, gaps, zones, records).
- `src/server/upstream.ts`: cache, coalescing and the rate-limit queue.

## Data and rate limits

The free tier allows 10 requests a minute for the whole key, so the server does all the fetching:

- URL-keyed cache with TTLs (live and today 60 s, fixtures 5 min, standings 10 min, teams and head-to-head 24 h),
  and identical in-flight requests are shared.
- A sliding-window queue keeps it at 9 calls per rolling minute. A burst of 100 requests never goes over
  (`tests/upstream.test.ts`).
- Fans first: pre-warming (today's matches, the big leagues' tables and fixtures) runs at low priority, may use
  only half of each minute, and a fan who needs a URL that is still waiting in the warm-up queue lifts it to the front.
- On 429 or a slow upstream, the last copy is served and the screen says "updated N min ago".

Free-tier scores arrive 5 to 7 minutes after the goal (median 6, measured against a public live scoreboard on
12 Dec 2026, see [NOTES.md](NOTES.md)). The footer says so.

## Checks

```bash
npm test                             # 71 vitest tests, no network (fixtures recorded once)
npm run typecheck
node scripts/e2e.mjs                 # headless browser: pin/reload, picker, edit, live refresh
node scripts/shoot.mjs <name> "<question>" [--preset] [--widths 1440,390] [--theme dark]
node scripts/live-watch.mjs 30       # keep "Today's matches" open 30 min, log score changes and model calls
MATCHDAY_REWIND=1 scripts/start-local.sh start   # replay the evening of 12 Dec 2026 from recorded data, 10x
```

The browser scripts (`scripts/*.mjs`, `video/*.mjs`) use Playwright, which is not a dependency of the app:
`npm i --no-save playwright && npx playwright install chromium`, or point `PLAYWRIGHT_MODULE` at an existing copy.

No match on right now? Rewind mode replays the evening of 12 Dec 2026 from the real football-data.org responses
recorded that night (clearly marked on screen). An open "Today's matches" screen showed 12 goals and kick-offs
land in 9 minutes with 0 model calls ([NOTES.md](NOTES.md#rewind-mode-the-score-card-updating-shown-without-a-live-match)).

Screenshots of every replay and three live-model questions, start, mid-stream and finished at 1440 and 390 px,
are in `docs/shots/`.

## Deploy

`amplify.yml` builds it on AWS Amplify Hosting (Next.js SSR). Set `FOOTBALL_DATA_API_KEY` and, for typed
questions, `OPENUI_LLM_API_BASE`, `OPENUI_LLM_API_KEY`, `OPENUI_LLM_MODEL`. Optional: `FOOTBALL_DATA_PER_MINUTE`
(default 9), `MATCHDAY_LIMIT_PER_IP_HOUR` (default 40 model calls per IP per hour), `MATCHDAY_WARM=light`
(pre-warm only today's matches; use it on serverless hosting, where every instance keeps its own rate limiter).
A request with nothing cached waits at most 8 s for football-data.org, then answers "busy" and the screen retries;
the fetch carries on and fills the cache.

**Limits:** free-tier scores are about six minutes late and there are no lineups or match events; the cache is
per server instance.

Data by [football-data.org](https://www.football-data.org). Crests and club names belong to their clubs.
