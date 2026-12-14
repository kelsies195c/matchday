// Records goals landing on an open Matchday during real matches, with no model call at all.
//
// It opens My Matchday on a 390 px phone with a pinned "Today" scoreboard (a fixed OpenUI program, so no
// /api/screen request is ever made) and follows the clubs playing in the window, with notifications
// allowed (headless Chromium can't draw them, so their calls are logged). Then it only watches: every score or status change the screen shows is logged with the time,
// the score card is saved just before and just after it changed, and every alert Matchday raises
// (in-app toast and system notification) is logged and screenshotted.
//
// Usage: node scripts/live-watch.mjs [minutes=15] [--base http://127.0.0.1:3100] [--follow 57,65 | --follow auto]
//   --follow auto (default): up to 10 clubs from matches live now or kicking off in the next 3 hours.
// Output: docs/live-watch.log (or rewind-watch.log when the server runs MATCHDAY_REWIND=1),
//         docs/shots/<mode>-goal-<n>-before.png / -after.png, <mode>-alert-<n>.png, <mode>-watch-end-390.png
import { createRequire } from "node:module";
import { appendFileSync, writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const minutes = Number(argv[0]) || 15;
const base = opt("--base", "http://127.0.0.1:3100");
const followArg = opt("--follow", "auto");
// In rewind mode (server started with MATCHDAY_REWIND=1) the log and shots are named rewind-*, never live-*.
const status = await fetch(`${base}/api/status`).then((r) => r.json());
const mode = status.rewind ? "rewind" : "live";
const log = new URL(`../docs/${mode}-watch.log`, import.meta.url).pathname;
const shot = (name) => new URL(`../docs/shots/${mode}-${name}.png`, import.meta.url).pathname;
const say = (s) => {
  const line = `${new Date().toISOString()} ${s}`;
  console.log(line);
  appendFileSync(log, line + "\n");
};

// The pinned scoreboard: the same kind of fixed program as the home page's Today block, as ScoreCards.
const BOARD = `root = Screen("Today's matches", m.label, [board])
m = Query("matches", {when: "today"}, {rows: []}, 60)
board = Section("Scores", [ScoreCards(m.rows, "No matches today.")], true)`;

// Clubs to follow: given, or the ones playing now or soon (one tools call, through the server's cache).
let follow = [];
if (followArg === "auto") {
  // A cold server may answer "busy" while the free tier's queue fills; it fills by itself, so ask again.
  let today = {};
  for (let i = 0; i < 6 && !today.rows; i++) {
    if (i) await new Promise((r) => setTimeout(r, 15_000));
    today = await fetch(`${base}/api/tools/matches?args=${encodeURIComponent(JSON.stringify({ when: "today" }))}&tz=0`).then((r) => r.json()).catch(() => ({}));
  }
  const soon = Date.now() + 3 * 3600_000;
  const rows = (today.rows ?? []).filter((r) => r.status === "live" || r.status === "ht" || (r.status === "upcoming" && Date.parse(r.utcDate) < soon));
  for (const r of rows) for (const t of [r.home, r.away]) if (t?.id && follow.length < 10 && !follow.some((f) => f.id === t.id)) follow.push({ id: t.id, name: t.name, crest: t.crest, at: Date.now() });
} else follow = followArg.split(",").filter(Boolean).map((id) => ({ id: Number(id), at: Date.now() }));

const browser = await chromium.launch({ headless: true, args: ["--mute-audio"], executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
// Headless Chromium can't show system notifications (it reports the permission as denied), so this run
// says "granted" and logs each showNotification call Matchday makes instead of drawing it.
await ctx.addInitScript(() => {
  const note = (title, opts) => console.log(`NOTIFICATION ${title} :: ${opts?.body ?? ""}`);
  ServiceWorkerRegistration.prototype.showNotification = async function (title, opts) {
    note(title, opts);
  };
  if (window.Notification) {
    const N = window.Notification;
    window.Notification = class {
      static permission = "granted";
      static requestPermission = async () => "granted";
      constructor(title, opts) {
        note(title, opts);
      }
    };
    void N;
  }
});
const page = await ctx.newPage();
let screenCalls = 0;
let toolCalls = 0;
let notifications = 0;
let alerts = 0;
page.on("request", (r) => {
  if (r.url().includes("/api/screen")) screenCalls++;
  if (r.url().includes("/api/tools/")) toolCalls++;
});
page.on("pageerror", (e) => say(`pageerror ${e.message.slice(0, 200)}`));
page.on("console", (m) => {
  const t = m.text();
  if (t.startsWith("NOTIFICATION ")) {
    notifications++;
    say(`SYSTEM ${t}`);
  }
});

try {
  await page.goto(base, { waitUntil: "load" });
  await page.evaluate(
    ([board, follows]) => {
      localStorage.clear();
      localStorage.setItem("matchday.pins.v1", JSON.stringify([{ id: "watch", title: "Today's matches", question: "Today's matches", program: board, pinnedAt: Date.now() }]));
      localStorage.setItem("matchday.follows.v1", JSON.stringify(follows));
    },
    [BOARD, follow],
  );
  await page.exposeFunction("__alert", async (title) => {
    alerts++;
    say(`ALERT ${title}`);
    const n = alerts;
    // Let the toast render and finish its drop-in, from the top of My Matchday.
    setTimeout(async () => {
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
      await page.waitForTimeout(400).catch(() => {});
      await page.screenshot({ path: shot(`alert-${n}`) }).catch(() => {});
    }, 700);
  });
  // Toasts: screenshot each one the moment it appears (registered before the app's first fetch).
  await page.addInitScript(() => window.addEventListener("matchday:alert", (e) => window.__alert(e.detail.title)));
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => /updated/.test(document.querySelector(".pin .fresh")?.textContent ?? ""), null, { timeout: 120_000 });
  if (status.rewind) say(`REWIND mode: recorded evening of 12 Dec 2026 replayed at ${status.rewind.speed}x, match clock ${status.rewind.clock}`);
  say(`watch start: ${minutes} min, ${screenCalls} requests to /api/screen so far; following ${follow.map((f) => f.name ?? f.id).join(", ") || "nobody"}`);

  const read = () =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll(".pin .score[data-match]")].map((el) => [
          el.getAttribute("data-match"),
          `${[...el.querySelectorAll(".score__name")].map((n) => n.textContent).join(" v ")} ${[...el.querySelectorAll(".score__goals")].map((n) => n.textContent).join("-")} ${el.getAttribute("data-status")}`,
        ]),
      ),
    );
  // The last picture of every live card, so a change can be shown before and after.
  const frames = new Map();
  const grab = async (ids) => {
    for (const id of ids) {
      const el = page.locator(`.pin .score[data-match="${id}"]`).first();
      if (await el.count()) frames.set(id, await el.screenshot().catch(() => null));
    }
  };
  const liveIds = (snap) => Object.entries(snap).filter(([, v]) => / (live|ht)$/.test(v)).map(([id]) => id);
  let last = await read();
  say(`live now: ${liveIds(last).map((id) => last[id]).join(" | ") || "none"}`);
  await grab(liveIds(last));
  let changes = 0;
  let goals = 0;
  const end = Date.now() + minutes * 60_000;
  while (Date.now() < end) {
    await page.waitForTimeout(10_000);
    const now = await read();
    for (const [id, v] of Object.entries(now)) {
      if (!last[id] || last[id] === v) continue;
      changes++;
      const goal = last[id].replace(/ \w+$/, "") !== v.replace(/ \w+$/, "");
      say(`CHANGE ${id}: ${last[id]} -> ${v}${goal ? " (goal)" : ""}`);
      if (goal && goals < 12) {
        goals++;
        const before = frames.get(id);
        if (before) writeFileSync(shot(`goal-${goals}-before`), before);
        await page.waitForTimeout(600); // the new score's flash
        await page.locator(`.pin .score[data-match="${id}"]`).first().screenshot({ path: shot(`goal-${goals}-after`) }).catch(() => {});
      }
    }
    last = now;
    await grab(liveIds(now));
  }
  await page.screenshot({ path: shot("watch-end-390"), fullPage: true });
  say(`watch end: ${changes} score/status changes (${goals} goals), ${alerts} in-app alerts, ${notifications} system notification calls, ${toolCalls} tool calls, ${screenCalls} requests to /api/screen`);
} finally {
  await browser.close();
}
