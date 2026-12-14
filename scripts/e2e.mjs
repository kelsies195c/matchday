// End-to-end checks in one headless, muted Chromium against a running server:
//  1. pin a screen, reload: it renders with fresh data and no model call;
//  2. a Picker ($state) re-runs its Query with no model call;
//  3. an edit ("add their top scorer") merges into the current screen;
//  4. a live screen refreshes its Query by itself, with no model call.
// Usage: node scripts/e2e.mjs [--base http://127.0.0.1:3100] [--skip-edit] [--live-wait 130]
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const base = opt("--base", "http://127.0.0.1:3100");
const shots = new URL("../docs/shots/", import.meta.url).pathname;
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};

const browser = await chromium.launch({ headless: true, args: ["--mute-audio"], executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const calls = { screen: 0, tools: [] };
page.on("request", (r) => {
  const u = r.url();
  if (u.includes("/api/screen")) calls.screen++;
  if (u.includes("/api/tools/")) calls.tools.push({ t: Date.now(), name: u.split("/api/tools/")[1].split("?")[0], args: decodeURIComponent(new URL(u).searchParams.get("args") ?? "") });
});
page.on("pageerror", (e) => console.log("pageerror", e.message));
const done = () => page.waitForSelector(".status.is-busy", { state: "detached", timeout: 120_000 });

try {
  // 1. Pin, then reload.
  await page.goto(base, { waitUntil: "load" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "load" });
  await page.getByRole("button", { name: "Compare Bayern and Dortmund this season" }).click();
  await done();
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.getByRole("button", { name: "Pin", exact: true }).click();
  check("pin button shows pinned", (await page.locator(".pinbtn.is-pinned").count()) === 1);
  await page.goto(base, { waitUntil: "load" });
  calls.screen = 0;
  calls.tools = [];
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".pin .versus", { timeout: 30_000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".pin .statbar__nums .num")].some((n) => /\d/.test(n.textContent ?? "")), null, { timeout: 30_000 });
  await page.screenshot({ path: `${shots}e2e-pinned-home-1440.png`, fullPage: true });
  check("pinned screen renders after reload with no model call", calls.screen === 0, `screen calls ${calls.screen}, tool calls ${calls.tools.length}`);
  check("pinned screen fetched fresh data", calls.tools.some((c) => c.name === "team") && calls.tools.some((c) => c.name === "head2head"));

  // 2. A Picker re-runs its Query without the model.
  await page.getByRole("button", { name: "Who plays this weekend in the Premier League?" }).click();
  await done();
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  const before = calls.screen;
  const chip = page.locator('.picker [role="radio"]', { hasText: "La Liga" }).first();
  const select = page.locator(".picker select").first();
  if ((await chip.count()) || (await select.count())) {
    const toolsBefore = calls.tools.length;
    if (await chip.count()) await chip.click();
    else await select.selectOption({ label: "La Liga" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(800);
    const fresh = calls.tools.slice(toolsBefore);
    await page.screenshot({ path: `${shots}e2e-picker-laliga-1440.png`, fullPage: true });
    check("Picker change re-ran the Query", fresh.some((c) => c.name === "matches" && c.args.includes('"PD"')), JSON.stringify(fresh.map((c) => c.args)));
    check("Picker change made no model call", calls.screen === before);
    const text = await page.locator(".fixtures").innerText();
    check("La Liga fixtures on screen", /Barça|Real Madrid|Atleti|Sevilla|Valencia|Betis|Villarreal|Girona|Celta|Getafe|Osasuna|Espanyol|Alavés|Levante|Elche|Rayo|Mallorca|Oviedo|Athletic|Real Sociedad/.test(text));
  } else check("weekend screen has a Picker", false);

  // 3. An edit merges into the current screen (live model).
  if (!argv.includes("--skip-edit")) {
    await page.goto(base, { waitUntil: "load" });
    await page.getByRole("button", { name: "How is Arsenal doing lately?" }).click();
    await done();
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    const blocks = await page.locator(".screen__body > *").count();
    await page.getByLabel("Change this screen").fill("add their top scorer");
    await page.getByLabel("Change this screen").press("Enter");
    await done();
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(1000);
    const after = await page.locator(".screen__body > *").count();
    const body = await page.locator(".screen").innerText();
    await page.screenshot({ path: `${shots}e2e-edit-topscorer-1440.png`, fullPage: true });
    check("edit kept the screen and added a block", after > blocks && body.includes("Arsenal"), `${blocks} -> ${after} blocks`);
    check("edit shows a scorer", calls.tools.some((c) => c.name === "scorers"));
  }

  // 4. Live refresh without the model.
  await page.goto(base, { waitUntil: "load" });
  await page.getByRole("button", { name: "Today's matches" }).click();
  await done();
  const screenCalls = calls.screen;
  const t0 = Date.now();
  const wait = Number(opt("--live-wait", "130")) * 1000;
  await page.waitForTimeout(wait);
  const refreshes = calls.tools.filter((c) => c.t > t0 && c.name === "matches").length;
  check("today screen refreshed its Query by itself", refreshes >= Math.floor(wait / 60_000), `${refreshes} refreshes in ${wait / 1000}s`);
  check("refreshes made no model call", calls.screen === screenCalls);
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
