// Leaves one "Today's matches" screen open during real matches and logs every score change it shows,
// with the time, plus how many model calls happened (should be zero after the screen was written).
// Usage: node scripts/live-watch.mjs [minutes=15] [--base http://127.0.0.1:3100]
import { createRequire } from "node:module";
import { appendFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");

const minutes = Number(process.argv[2]) || 15;
const base = process.argv.includes("--base") ? process.argv[process.argv.indexOf("--base") + 1] : "http://127.0.0.1:3100";
// In rewind mode (server started with MATCHDAY_REWIND=1) the log and shots are named rewind-*, never live-*.
const status = await fetch(`${base}/api/status`).then((r) => r.json());
const mode = status.rewind ? "rewind" : "live";
const log = new URL(`../docs/${mode}-watch.log`, import.meta.url).pathname;
const say = (s) => {
  const line = `${new Date().toISOString()} ${s}`;
  console.log(line);
  appendFileSync(log, line + "\n");
};

const browser = await chromium.launch({ headless: true, args: ["--mute-audio"] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
let screenCalls = 0;
let toolCalls = 0;
page.on("request", (r) => {
  if (r.url().includes("/api/screen")) screenCalls++;
  if (r.url().includes("/api/tools/matches")) toolCalls++;
});
try {
  await page.goto(base, { waitUntil: "load" });
  await page.getByRole("button", { name: "Today's matches" }).click();
  await page.waitForSelector(".status.is-busy", { state: "detached", timeout: 60_000 });
  await page.waitForFunction(() => /updated/.test(document.querySelector(".fresh")?.textContent ?? ""), null, { timeout: 120_000 });
  const afterWrite = screenCalls;
  if (status.rewind) say(`REWIND mode: recorded evening of 12 Dec 2026 replayed at ${status.rewind.speed}x, match clock ${status.rewind.clock}`);
  say(`watch start: screen written with ${afterWrite} model request(s); watching ${minutes} min`);
  const read = () =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll(".score[data-match]")].map((el) => [
          el.getAttribute("data-match"),
          `${[...el.querySelectorAll(".score__name")].map((n) => n.textContent).join(" v ")} ${[...el.querySelectorAll(".score__goals")].map((n) => n.textContent).join("-")} ${el.getAttribute("data-status")}`,
        ]),
      ),
    );
  let last = await read();
  say(`live now: ${Object.values(last).filter((v) => / (live|ht)$/.test(v)).join(" | ") || "none"}`);
  let changes = 0;
  const end = Date.now() + minutes * 60_000;
  while (Date.now() < end) {
    await page.waitForTimeout(15_000);
    const now = await read();
    for (const [id, v] of Object.entries(now)) {
      if (last[id] !== v) {
        changes++;
        say(`CHANGE ${id}: ${last[id]} -> ${v}`);
        if (changes <= 3) await page.locator(`.score[data-match="${id}"]`).screenshot({ path: new URL(`../docs/shots/${mode}-update-${changes}.png`, import.meta.url).pathname });
      }
    }
    last = now;
  }
  await page.screenshot({ path: new URL(`../docs/shots/${mode}-watch-end-390.png`, import.meta.url).pathname, fullPage: true });
  say(`watch end: ${changes} score/status changes, ${toolCalls} matches tool calls, ${screenCalls - afterWrite} model requests after the screen was written`);
} finally {
  await browser.close();
}
