# Status

Matchday, Burn The Chat buildathon (Application track). Public repo github.com/kelsies195c/matchday (author kelsies195c), live at https://master.d19cf8jvhss91.amplifyapp.com (AWS Amplify, eu-central-1, builds on push to master). Demo video: https://youtu.be/6hbbNXWiR9I

## Phases

| Phase | State | Commit |
| --- | --- | --- |
| 1. Scaffold, data client, fixtures, tests | done | 74ea943 |
| 2. Component library, generated prompt, guard | done | ef0762f |
| 3. Server: streaming, self-heal, fallback, replays, tool routes | done | b462a6c |
| 4. UI: question box, live screens, pins, edits, presets | done | 86e8730, 5ca10e5 |
| 5. Look and feel, screenshots, polish, rate-limit fixes | done | 09847f7, 12e4f96, 53fce42, 0e5ba82, 3bee140 |
| 6. README, NOTES, Amplify config | done | c1c24d1, last commit |

## Round 2 (14 Dec 2026, branch `app-v2`, not pushed)

| Task | State |
| --- | --- |
| Follow a club and Add fixtures to my calendar: Mutations the model writes, alerts, `.ics` | done |
| Eval of 25 typed questions (live model, local `next start`), Not covered screen | done, see `docs/evals/` |
| PWA install, phone-first home (followed clubs and pinned tabs on top) | done |
| Weekend goal capture with 0 model calls | prepared (`scripts/weekend-capture.sh`), runs 19 Dec |

Numbers for round 2 (each from a script in the repo):

- `npm test`: 86 vitest tests in 8 files, all passing (71 before this round).
- `scripts/eval.mjs`: 24 of 25 typed questions pass on a local `next start` with the live model; club screens
  8/8 with Follow and Calendar, not covered 6/6, every Query answered on 25/25 (`docs/evals/eval-2026-12-14.md`).
- `scripts/e2e.mjs`: 16/16 against the production build, including Follow, the `.ics` download (Arsenal, 25
  fixtures), Not covered, manifest and service worker.
- `scripts/live-watch.mjs` in rewind mode (8 min, 10 followed clubs): 2 goals landed on the pinned scoreboard,
  5 alerts (2 goals, 3 full times) as toasts and system-notification calls, 0 requests to `/api/screen`
  (`docs/rewind-watch.log`, `docs/shots/rewind-alert-*.png`, `rewind-goal-*`).

Weekend capture (19 Dec, not run yet): `scripts/weekend-capture.sh 170` started at 14:25 UTC (17:25 TR) covers the
Bundesliga 14:30 and the Premier League and Championship 15:00 kick-offs.

## What works (verified, not mocked)

- Live football-data.org v4 data through `/api/tools/*`; the key stays on the server.
- Live model (OpenAI-compatible endpoint) writes screens; the guard checks every program, one repair round, then a
  safe fallback. Three live-model questions screenshotted (Serie A scorers, Galatasaray in the UCL, Bundesliga
  matchday 14).
- Five recorded replays (`replays/`) with real timing; their Queries hit the live API. Question cards on the home page.
- Home page shows today's matches, live first, from a fixed OpenUI program (no model).
- Busy days read as a scoreboard grouped by competition; on phones each match is one compact row.
- The guard fixes the root's order: filters first, follow-up questions last.
- Pins survive a reload with 0 model calls (vitest `tests/pin.test.tsx` and `scripts/e2e.mjs`).
- `$state` filters (league Picker, matchday Stepper) re-run Queries with 0 model calls.
- Edits go through lang-core `mergeStatements` (e2e: 5 → 6 blocks, top scorers added).
- Live window (12 Dec 2026, real matches): an open "Today's matches" screen refreshed itself 3 times in 125 s with
  0 model calls (`scripts/e2e.mjs`). A 15-minute `scripts/live-watch.mjs` run started at 20:25 UTC with 7 live matches
  and 1 model request for the screen (`docs/live-watch.log`), but the machine ran low on memory and the run was
  stopped before a goal landed.
- Score cards updating on an open screen with no model call: shown in rewind mode (`MATCHDAY_REWIND=1`), the
  recorded evening of 12 Dec 2026 from real football-data.org data. 9 minutes, 12 score/status changes, 11 tool
  calls, 0 model requests (`docs/rewind-watch.log`, `docs/shots/rewind-*.png`). Marked "Rewind" on screen.

## Numbers

- Tests: 86 vitest tests in 8 files, all passing, no network (14 Dec).
- `scripts/e2e.mjs`: 16/16 checks pass against the production build (14 Dec).
- Score delay: free-tier scores arrive 5 to 7 minutes after the goal (median 6 min over 6 goals, plus 2 matched by
  hand at 5.3 and 7.0 min). Method and table in NOTES.md.
- Model: 0.3 to 1.7 s per stream; 4 to 7 s end to end when a repair round runs.

## Screenshots (`docs/shots/`)

- Replays: `replay-1-arsenal`, `replay-2-weekend`, `replay-3-relegation`, `replay-4-compare`, `replay-5-today`,
  each `-1440-` and `-390-` with `start`, `mid` (where the stream was slow enough to catch) and `done`.
- Live model: `live-1-scorers`, `live-2-galatasaray`, `live-3-matchday`, same naming.
- Dark mode: `dark-compare-390-done.png`, `dark-today-1440-done.png`, `dark-home-*.png`. Home: `home-1440.png`, `home-390.png`.
- Live updates: `docs/live-watch.log` (start lines only, see above).

## Run

```bash
npm install --no-audit --no-fund
scripts/start-local.sh dev                 # dev server on http://127.0.0.1:3100 (loads env files outside the repo)
npm run build && scripts/start-local.sh start   # production build
npm test                                   # vitest
npm run typecheck
npm run prompt                             # regenerate src/generated/spec.json and docs/system-prompt.md
node scripts/e2e.mjs                       # browser checks against a running server
node scripts/shoot.mjs <name> "<question>" [--preset] [--widths 1440,390] [--theme dark]
node scripts/live-watch.mjs 30             # keep "Today's matches" open, log score changes and model calls
MATCHDAY_REWIND=1 scripts/start-local.sh start   # replay 12 Dec 2026 evening from recorded data (marked on screen)
node scripts/make-rewind.mjs               # rebuild data/rewind-2026-12-12.json from .delay/log.jsonl
node scripts/record-replay.mjs <slug> "<question>"   # record a new replay, then add it to replays/index.ts
node scripts/delay-watch.mjs && node scripts/delay-report.mjs   # measure the score delay again
```

## Open

- Run `scripts/weekend-capture.sh 170` on Sat 19 Dec from 14:25 UTC for a live (not rewind) goal record; then put
  the best `live-goal-*` pair in the README.
- Hosted app: merge and push `app-v2` (no new env vars).
