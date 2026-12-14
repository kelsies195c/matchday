// Screenshots of My Matchday with followed clubs and pinned screens on top, at 1440 and 390, plus the
// manifest and service-worker checks an install needs. The pins are two recorded answers (replays/).
// Usage: node scripts/shoot-home.mjs [--base http://127.0.0.1:3100] [--follow 57,5] [--theme light]
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const base = opt("--base", "http://127.0.0.1:3100");
const theme = opt("--theme", "light");
const follow = opt("--follow", "57,5").split(",").map(Number);
const out = new URL("../docs/shots/", import.meta.url).pathname;
const replay = (f) => JSON.parse(readFileSync(new URL(`../replays/${f}`, import.meta.url), "utf8"));
const pins = [replay("1-arsenal.json"), replay("4-bayern-dortmund.json")].map((r, i) => ({
  id: `pin-${i}`,
  title: r.program.match(/^root = Screen\("([^"]+)"/m)?.[1] ?? r.question,
  question: r.question,
  program: r.program,
  pinnedAt: i,
}));
const names = { 57: "Arsenal", 5: "Bayern", 65: "Man City", 86: "Real Madrid" };

const browser = await chromium.launch({ headless: true, args: ["--mute-audio"], executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
try {
  for (const w of [1440, 390]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: w > 600 ? 1 : 2, colorScheme: theme });
    const page = await ctx.newPage();
    let screenCalls = 0;
    page.on("request", (r) => r.url().includes("/api/screen") && screenCalls++);
    page.on("pageerror", (e) => console.log("pageerror", e.message));
    await page.goto(base, { waitUntil: "load" });
    await page.evaluate(
      ([pins, follows]) => {
        localStorage.clear();
        localStorage.setItem("matchday.pins.v1", JSON.stringify(pins));
        localStorage.setItem("matchday.follows.v1", JSON.stringify(follows));
      },
      [pins, follow.map((id, i) => ({ id, name: names[id], at: i }))],
    );
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll(".fresh").length >= 3 && [...document.querySelectorAll(".fresh")].every((f) => /updated/.test(f.textContent ?? "")), null, { timeout: 120_000 }).catch(() => console.log("not every block loaded in 120 s"));
    await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}home-mine-${w}.png`, fullPage: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${out}home-mine-${w}-top.png` });
    console.log(`${w}: home-mine-${w}.png, ${screenCalls} model requests`);

    // A first visit: nothing pinned or followed.
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => /updated/.test(document.querySelector(".fresh")?.textContent ?? ""), null, { timeout: 60_000 }).catch(() => {});
    await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 15_000 }).catch(() => {});
    await page.screenshot({ path: `${out}home-${w}.png`, fullPage: true });

    if (w === 390) {
      const manifest = await page.evaluate(async () => {
        const href = document.querySelector('link[rel="manifest"]')?.getAttribute("href");
        return href ? fetch(href).then((r) => r.json()) : null;
      });
      const sw = await page.evaluate(async () => {
        const reg = await Promise.race([navigator.serviceWorker?.ready, new Promise((r) => setTimeout(() => r(null), 8000))]);
        return reg ? reg.active?.scriptURL.replace(location.origin, "") : null;
      });
      console.log(`manifest: ${manifest ? `${manifest.name}, display ${manifest.display}, icons ${manifest.icons.map((i) => i.sizes + (i.purpose ? " " + i.purpose : "")).join(", ")}` : "MISSING"}`);
      console.log(`service worker: ${sw ?? "NOT ACTIVE"}`);
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
