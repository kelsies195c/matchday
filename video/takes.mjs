// The demo video's takes. Usage: node video/takes.mjs <ask|league|hook>
//   ask     a typed question answered by the live model, then an edit ("add their top scorer")
//   league  a preset (recorded answer, live data), its Program, a league chip, Pin, reload
//   hook    "Today's matches" left open in rewind mode (server with MATCHDAY_REWIND=1) until goals land
import { BASE, setup } from "./rec.mjs";

const take = process.argv[2];
const t = await setup(take);
const { page, cur, mark, start, stop, scroll, done, data } = t;
const pause = (ms) => page.waitForTimeout(ms);

await page.goto(BASE, { waitUntil: "load" });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => /updated/.test(document.querySelector(".rightnow .fresh")?.textContent ?? ""), null, { timeout: 90_000 }).catch(() => {});
await pause(800);

if (take === "ask") {
  await start();
  await pause(600);
  const box = page.getByLabel("Ask about football");
  await cur.click(box);
  await box.pressSequentially("How is Liverpool doing lately?", { delay: 55 });
  await pause(300);
  mark("ask");
  await box.press("Enter");
  await cur.hide();
  await page.waitForSelector(".screen__body > *", { timeout: 60_000 });
  mark("first-block");
  await done();
  mark("written");
  await data();
  mark("data");
  await pause(2500);
  await scroll(420, 1400);
  await pause(1800);
  const edit = page.getByLabel("Change this screen");
  await cur.hide(false);
  await cur.click(edit);
  await edit.pressSequentially("add their top scorer", { delay: 55 });
  await pause(300);
  mark("edit");
  await edit.press("Enter");
  await cur.hide();
  await done();
  mark("edited");
  await data();
  mark("edit-data");
  await pause(1200);
  await page.locator(".screen__body > *").last().scrollIntoViewIfNeeded();
  await pause(2500);
} else if (take === "league") {
  await start();
  await pause(600);
  await cur.click(page.getByRole("button", { name: "Show me the relegation fight in La Liga" }));
  mark("ask");
  await page.waitForSelector(".screen__body > *", { timeout: 60_000 });
  mark("first-block");
  await done();
  mark("written");
  await data();
  mark("data");
  await pause(2200);
  await cur.click(page.getByRole("button", { name: "Program" }));
  mark("program");
  await pause(3800);
  await cur.click(page.getByRole("button", { name: "Program" }));
  mark("program-closed");
  await pause(600);
  const chip = page.locator('.picker [role="radio"]', { hasText: "Premier League" }).first();
  await cur.click(chip);
  mark("chip");
  await page.waitForFunction(() => /Arsenal|Chelsea|Liverpool|Everton|Wolves|Burnley|Leeds|Sunderland|West Ham|Nottingham|Brentford|Fulham|Bournemouth|Brighton|Crystal|Newcastle|Aston|Tottenham|Man/.test(document.querySelector(".table")?.textContent ?? ""), null, { timeout: 60_000 });
  mark("chip-data");
  await pause(2600);
  await cur.click(page.locator('.picker [role="radio"]', { hasText: "La Liga" }).first());
  await page.waitForFunction(() => /Getafe|Elche|Espanyol/.test(document.querySelector(".table")?.textContent ?? ""), null, { timeout: 60_000 });
  mark("chip-back");
  await pause(1200);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await pause(700);
  await cur.click(page.getByRole("button", { name: "Pin", exact: true }));
  mark("pin");
  await pause(900);
  await cur.click(page.locator(".top__nav button", { hasText: "My Matchday" }));
  mark("home");
  await page.waitForSelector(".pin .table tbody tr", { timeout: 60_000 });
  await pause(1600);
  await cur.hide();
  mark("reload");
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".pin .table tbody tr", { timeout: 60_000 });
  mark("back");
  await pause(2800);
} else if (take === "hook") {
  await start();
  await pause(500);
  await cur.click(page.getByRole("button", { name: "Today's matches" }));
  await cur.hide();
  mark("ask");
  await done();
  await data();
  mark("data");
  // the screen's Query refreshes every 60 s; goals land on the refresh
  await page.waitForSelector(".score__goals.is-new", { timeout: 150_000 });
  mark("goal");
  await pause(5000);
} else throw new Error("take: ask | league | hook");

await stop();
