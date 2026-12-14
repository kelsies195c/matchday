// Drives the app in one headless, muted Chromium and saves screenshots: start, mid-stream, finished.
// Usage: node scripts/shoot.mjs <name> "<question>" [--preset] [--widths 1440,390] [--base http://127.0.0.1:3100]
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");

const args = process.argv.slice(2);
const name = args[0];
const question = args[1];
const preset = args.includes("--preset");
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const widths = opt("--widths", "1440,390").split(",").map(Number);
const base = opt("--base", "http://127.0.0.1:3100");
const theme = opt("--theme", "light");
const out = new URL("../docs/shots/", import.meta.url).pathname;

const browser = await chromium.launch({ headless: true, args: ["--mute-audio"], executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
const report = {};
try {
  for (const w of widths) {
    const ctx = await browser.newContext({ viewport: { width: w, height: w > 600 ? 900 : 844 }, deviceScaleFactor: w > 600 ? 1 : 2, colorScheme: theme });
    const page = await ctx.newPage();
    const screenCalls = [];
    page.on("request", (r) => r.url().includes("/api/screen") && screenCalls.push(r.url()));
    page.on("pageerror", (e) => console.log("pageerror", e.message));
    page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && console.log(`console.${m.type()}`, m.text().slice(0, 300)));
    await page.goto(base, { waitUntil: "load" });
    if (!question) {
      await page.waitForFunction(() => /updated/.test(document.querySelector(".fresh")?.textContent ?? ""), null, { timeout: 60_000 }).catch(() => {});
      await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 15_000 }).catch(() => {});
      await page.screenshot({ path: `${out}${name}-${w}.png`, fullPage: true });
      report[w] = { screenCalls: screenCalls.length };
      await ctx.close();
      continue;
    }
    if (preset) await page.getByRole("button", { name: question }).first().click();
    else {
      await page.getByLabel("Ask about football").fill(question);
      await page.screenshot({ path: `${out}${name}-${w}-start.png` });
      await page.getByLabel("Ask about football").press("Enter");
    }
    if (preset) await page.screenshot({ path: `${out}${name}-${w}-start.png` });
    // Mid-stream: the first finished block is on screen while the status is still busy.
    const t0 = Date.now();
    // Stops waiting as soon as the stream ends, so fast answers don't cost a timeout.
    await page.waitForFunction(() => !document.querySelector(".status.is-busy") || document.querySelectorAll(".screen__body > *").length >= 1, null, { timeout: 120_000, polling: 30 });
    if (await page.$(".status.is-busy")) await page.screenshot({ path: `${out}${name}-${w}-mid.png` });
    else console.log("no mid-stream frame caught");
    await page.waitForSelector(".status.is-busy", { state: "detached", timeout: 120_000 });
    const streamMs = Date.now() - t0;
    // Done when every Query has answered: the freshness line shows "updated ...".
    // (A screen with no Query, such as "not covered", has no freshness line.)
    await page.waitForFunction(() => !document.querySelector(".live .fresh") || /updated/.test(document.querySelector(".live .fresh")?.textContent ?? ""), null, { timeout: 120_000 }).catch(() => console.log("data not loaded in 120 s"));
    await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}${name}-${w}-done.png`, fullPage: true });
    report[w] = {
      streamMs,
      status: await page.locator(".status").textContent().catch(() => ""),
      sections: await page.locator(".screen .section").count(),
      parts: await page.evaluate(() => [...new Set([...document.querySelectorAll(".screen [class]")].map((e) => e.className.split(" ")[0]).filter((c) => /^(teamhead|form|score|scores|fixtures|table|versus|statbar|h2h|metric|picker|stepper|followups|note)$/.test(c)))]),
      errors: await page.locator(".error").count(),
    };
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify({ name, question, report }));
