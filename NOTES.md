# Notes

Decisions, measurements and the things that could not be done, in the order they came up.

## Why Next.js

One deployable unit: the page, the streaming `/api/screen` route and the `/api/tools/*` routes live in one app, the
football-data key and the model key stay on the server, and AWS Amplify Hosting runs Next.js SSR without extra
glue. Spotter (our other Application entry) uses the same shape, so the deploy recipe is known to work.

## Score delay (measured)

`scripts/delay-watch.mjs` polled football-data.org `/matches` every 60 s and ESPN's public scoreboard every 20 s
for the evening of 12 Dec 2026 and logged the first time each score appeared on each side
(`.delay/log.jsonl`, not committed). `scripts/delay-report.mjs` pairs them up:

| Goal | ESPN (UTC) | football-data (UTC) | Lag |
| --- | --- | --- | --- |
| Man City 2-3 Chelsea | 19:15:14 | 19:20:36 | 5.4 min |
| Man City 3-3 Chelsea | 19:17:34 | 19:22:37 | 5.0 min |
| Heerenveen 2-0 Go Ahead | 19:25:36 | 19:31:36 | 6.0 min |
| Heerenveen 3-0 Go Ahead | 19:36:18 | 19:41:38 | 5.3 min |
| Nice 0-1 Lens | 19:57:41 | 20:03:38 | 6.0 min |
| Le Havre 1-0 Le Mans | 20:03:41 | 20:09:39 | 6.0 min |

Two more matched by hand (names differ between the feeds): Málaga 0-5 Barcelona 5.3 min, 0-6 7.0 min.

**Result: free-tier scores arrive 5 to 7 minutes after the goal (median 6).** Our own polling adds up to 60 s on
top. Status changes lag too: Man City v Chelsea still read `IN_PLAY` about 20 minutes after full time. The footer
says this plainly ("Free-tier scores arrive about five minutes late").

## Live without the model (verified)

`scripts/e2e.mjs` and `scripts/live-watch.mjs` drive a headless browser against the running app:

- Pin, reload: the pinned screen renders from `/api/tools/*` only, 0 requests to `/api/screen` (also a vitest
  test, `tests/pin.test.tsx`).
- The league Picker re-runs its Query with the new `$state` value, 0 model calls.
- An open "Today's matches" screen refreshed itself 3 times in 125 s during live matches, 0 model calls.
- `scripts/live-watch.mjs` keeps that screen open for N minutes and logs each score or status change it shows,
  with the count of model requests after the screen was written (`docs/live-watch.log`). The first 15-minute run
  (12 Dec, 7 live matches) was stopped by memory pressure on the dev machine before a goal landed.

## Rewind mode: the score card updating, shown without a live match

No match was being played when the build finished, so the "score card updates with no model call" path is also
shown on recorded data. `MATCHDAY_REWIND=1` replays the evening of 12 Dec 2026:

- Start: the real `/matches` response recorded at 19:12 UTC that night (`fixtures/today.json`).
- Changes: the 15 real score changes our delay watcher logged from football-data.org between 19:13 and 20:25 UTC,
  each applied at the `lastUpdated` time football-data gave it (`data/rewind-2026-12-12.json`, built by
  `scripts/make-rewind.mjs`). Nothing is invented.
- Only the two "today" URLs are answered from the recording; every other request goes to the live API. The cache,
  the rate limit, the Query refresh and the screen are the normal ones. The clock runs 10× faster
  (`MATCHDAY_REWIND_SPEED`) and stops at 20:30 UTC.
- Every page shows a "Rewind" strip with the replayed match clock, so it can't be mistaken for live.

Result (`docs/rewind-watch.log`): one "Today's matches" screen open for 9 minutes showed 12 score and status
changes (Man City 2-1 → 3-3 Chelsea, Málaga 0-3 → 0-6 Barça, Heerenveen 1-0 → 3-0, Nice v Lens kicking off at
0-1, ...) through 11 `matches` tool calls and **0 model requests** after the screen was written. Card shots:
`docs/shots/rewind-update-*.png`, the whole screen: `docs/shots/rewind-watch-end-390.png`.

Limit: the watcher logged score changes, not every status change, so a match that kicked off and stayed 0-0
(Brest v Troyes) still shows its kick-off time in the rewind.

## football-data.org free tier: what it does not give

- No lineups, events, scorers per match or minute-by-minute: `/matches/{id}` has none of it. Screens show scores,
  status and kickoff only; there is no match timeline component.
- `/matches/{id}/head2head` returns `aggregates` that are all zeros. We compute the record (wins, draws, goals)
  ourselves from the returned meetings.
- Standings `form` is null. Form is computed from the season's finished matches.
- Different URLs are cached upstream for different lengths: `?date=` lagged badly and a `dateFrom/dateTo` range
  sometimes lagged minutes behind plain `/matches`. Live rows are merged from both by `lastUpdated`, newest wins.
- Matches can stay `TIMED` long after kickoff. Upcoming matches more than 3 h past kickoff are dropped as stalled.
- 10 requests a minute for the whole key, not per user.

## Rate limit design

- Sliding window, not a token bucket: the limit is "10 per rolling minute", so the queue keeps the timestamps of the
  last calls and waits until the oldest leaves the window. Default 9 per minute (`FOOTBALL_DATA_PER_MINUTE`) to
  leave one call for slack. A burst of 100 never exceeds the limit (`tests/upstream.test.ts`).
- URL-keyed cache with TTLs: live and today 60 s, season fixtures 5 min, standings and scorers 10 min, teams and
  head-to-head 24 h. In-flight requests for the same URL are shared.
- Fans first: user requests sit ahead of warm-up jobs, and warm-up may use only half of each window, so a cold
  server still answers a fan at once.
- On 429 the queue pauses until `X-RequestCounter-Reset` and stale copies are served with "updated N min ago".
  If a fresh copy takes more than 2.5 s, the stale one is served and the refresh finishes in the background.
- The browser never calls football-data. `/api/tools/*` responses carry `s-maxage` so a CDN in front can absorb
  repeated identical requests.

## Model and guard

- Any OpenAI-compatible endpoint (`OPENUI_LLM_*`). Development used qwen3-next-80b-instruct; streams take
  0.3 to 1.7 s, 4 to 7 s end to end when a repair round runs.
- The system prompt is generated from the component library with lang-core's `generateSystemPrompt` plus our
  rules and patterns (`npm run prompt` writes `docs/system-prompt.md`). The generic prompt mentions Form, Input,
  Select and mock data; our rules tell the model to ignore those.
- The guard parses every program with lang-core and checks tools, team ids, competition codes and `when` values
  against our lists. It also fixes the small slips the model made often (bare lines, root written last, a
  component used as a variable name, typed dates). Anything still fatal gets one repair round with the parser's
  errors, then a safe live fallback screen.

## Could not do, or chose not to

- No real AWS deploy (by instruction). `amplify.yml` is ready; env var names are documented there and in the README.
- The cache and the rate-limit queue live in one server process. On Amplify, several Lambda instances would each
  have their own; the `s-maxage` headers and the 9/min default keep that safe for a demo, a shared store (Redis,
  DynamoDB) is the upgrade.
- The per-IP model limit (`MATCHDAY_LIMIT_PER_IP_HOUR`, default 40) is in memory, per instance. Same upgrade path.
- Team list (167 clubs, `data/teams.json`) is a snapshot; refresh it with `node scripts/snapshot-teams.mjs`.
- Fonts come from `next/font/google`, so the build needs network once. Next warns it has no fallback metrics for
  Big Shoulders; harmless.
- Mid-stream screenshots: replays and fast model answers often finish before the screenshot loop catches a partial
  frame, so a few `*-mid.png` files are missing (`scripts/shoot.mjs` says so instead of faking one).
- "Run during the PL 19 to 21 Dec window": refresh with no model call was verified live on 12 Dec 2026 (3 refreshes
  in 125 s); goals landing on an open screen are recorded in rewind mode (above). Re-run
  `node scripts/live-watch.mjs 30` during any match window for a live record.
