// The takes of the Matchday v2 film. Usage: node takes.mjs <ask|league|phone|hook>
//   ask     typed question answered by the live model ("How is Liverpool doing lately?"), its Program,
//           then a live edit ("add their top scorer")                                  -> 2 model requests
//   league  preset "Show me the relegation fight in La Liga" (recorded answer, live data), a league chip,
//           Pin, My Matchday, reload                                                   -> 0 model requests
//   phone   390 px, dark: preset "Compare Bayern and Dortmund this season", scrolled   -> 0 model requests
//   hook    "Today's matches" open in rewind mode (server with MATCHDAY_REWIND=1) until goals land -> 0
import { BASE, setup } from "./rec.mjs";

const take = process.argv[2];
const opts = take === "phone" ? { w: 390, h: 844, theme: "dark", dpr: 2 } : { w: 1280, h: take === "ask" ? 1000 : 900, theme: "light", dpr: 2 };
const t = await setup(take, opts);
const { page, cur, mark, start, stop, scroll, done, data, rects } = t;
const pause = (ms) => page.waitForTimeout(ms);
const BLOCKS = ".main .screen__body > *";

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => /updated/.test(document.querySelector(".rightnow .fresh")?.textContent ?? ""), null, { timeout: 90_000 }).catch(() => {});
await pause(1000);

if (take === "ask") {
  await start();
  await pause(700);
  const box = page.getByLabel("Ask about football");
  await rects("askbox", "form.ask");
  await cur.click(box, "ask");
  await pause(350);
  await cur.hide();
  mark("typing");
  await box.pressSequentially("How is Liverpool doing lately?", { delay: 62 });
  await pause(450);
  mark("ask");
  await box.press("Enter");
  await cur.hide();
  await page.waitForSelector(BLOCKS, { timeout: 60_000 });
  mark("first-block");
  await done();
  mark("written");
  await data();
  mark("data");
  await pause(300);
  await rects("blocks", BLOCKS);
  await rects("view", ".main .view");
  await pause(2600);
  await cur.click(page.getByRole("button", { name: "Program" }), "program");
  await page.waitForSelector("figure.program pre");
  mark("program");
  await pause(200);
  await rects("program", "figure.program pre");
  await rects("programfig", "figure.program");
  await cur.hide();
  await pause(4200);
  await cur.click(page.getByRole("button", { name: "Program" }), "program-close");
  mark("program-closed");
  await pause(900);
  await rects("blocks2", BLOCKS);
  const edit = page.getByLabel("Change this screen");
  await edit.scrollIntoViewIfNeeded();
  await pause(300);
  await rects("blocks3", BLOCKS);
  await rects("editbox", "form.edit");
  await cur.click(edit, "edit");
  await pause(350);
  await cur.hide();
  mark("edit-typing");
  await edit.pressSequentially("add their top scorer", { delay: 62 });
  await pause(450);
  mark("edit");
  await edit.press("Enter");
  await cur.hide();
  await done();
  mark("edited");
  await data();
  mark("edit-data");
  await rects("blocks4", BLOCKS);
  await pause(900);
  // bring the new block fully into view, the screen's header still on top
  const dy = await page.evaluate(() => { const b = [...document.querySelectorAll(".main .screen__body > *")]; const nb = (b.find((x) => /scorer/i.test(x.textContent || "")) ?? b[b.length - 2]).getBoundingClientRect(); return Math.max(0, Math.round(nb.bottom + 40 - innerHeight)); });
  await scroll(dy, 1100);
  await pause(300);
  await rects("blocks5", BLOCKS);
  mark("shown");
  await pause(3200);
} else if (take === "league") {
  await start();
  await pause(700);
  await cur.click(page.getByRole("button", { name: "Show me the relegation fight in La Liga" }), "ask");
  mark("ask");
  await cur.hide();
  await page.waitForSelector(BLOCKS, { timeout: 60_000 });
  mark("first-block");
  await done();
  mark("written");
  await data();
  mark("data");
  await pause(300);
  await rects("blocks", BLOCKS);
  await rects("picker", ".main .picker");
  await pause(2800);
  const chip = page.locator('.main .picker [role="radio"]', { hasText: "Premier League" }).first();
  await cur.click(chip, "chip");
  mark("chip");
  await page.waitForFunction(() => /Arsenal|Chelsea|Liverpool|Everton|Wolves|Burnley|Leeds|Sunderland|West Ham|Nottingham|Brentford|Fulham|Bournemouth|Brighton|Crystal|Newcastle|Aston|Tottenham|Man /.test(document.querySelector(".main .table")?.textContent ?? ""), null, { timeout: 60_000 });
  mark("chip-data");
  await rects("blocks-pl", BLOCKS);
  await pause(3000);
  const chip2 = page.locator('.main .picker [role="radio"]', { hasText: "Bundesliga" }).first();
  await cur.click(chip2, "chip2");
  mark("chip2");
  await page.waitForFunction(() => /Bayern|Dortmund|Leipzig|Leverkusen|Freiburg|Mainz|Heidenheim|Bochum|Augsburg|Wolfsburg|Bremen|Gladbach|Union|Hoffenheim|Stuttgart|Frankfurt|Köln|Hamburg|Pauli/.test(document.querySelector(".main .table")?.textContent ?? ""), null, { timeout: 180_000 });
  mark("chip2-data");
  await pause(2600);
  await cur.click(page.locator('.main .picker [role="radio"]', { hasText: "La Liga" }).first(), "chip3");
  await page.waitForFunction(() => /Getafe|Elche|Espanyol|Levante|Málaga|Mallorca|Oviedo|Alavés/.test(document.querySelector(".main .table")?.textContent ?? ""), null, { timeout: 60_000 });
  mark("chip3-data");
  await pause(1200);
  await rects("pinbtn", ".view__bar .pinbtn");
  await cur.click(page.locator(".view__bar .pinbtn"), "pin");
  mark("pin");
  await pause(1300);
  await cur.click(page.locator(".view__bar .ghost", { hasText: "My Matchday" }), "home");
  mark("home");
  await page.waitForSelector(".pin .table tbody tr", { timeout: 60_000 });
  mark("home-data");
  await rects("pins", ".pin");
  await pause(1800);
  await cur.hide();
  mark("reload");
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".pin .table tbody tr", { timeout: 60_000 });
  mark("back");
  await rects("pins2", ".pin");
  await pause(3000);
} else if (take === "phone") {
  await start();
  await pause(700);
  await scroll(520, 900);
  await pause(300);
  await cur.click(page.getByRole("button", { name: /Compare Bayern and Dortmund/ }), "ask");
  mark("ask");
  await cur.hide();
  await page.waitForSelector(BLOCKS, { timeout: 60_000 });
  mark("first-block");
  await done();
  mark("written");
  await data();
  mark("data");
  await pause(2000);
  await scroll(700, 2600);
  await pause(1200);
  await scroll(700, 2600);
  await pause(1500);
  mark("end");
} else if (take === "hook") {
  await start();
  await pause(700);
  await cur.click(page.getByRole("button", { name: "Today's matches" }).first(), "ask");
  mark("ask");
  await cur.hide();
  await done();
  mark("written");
  await data();
  mark("data");
  await rects("scores", ".main .score");
  await rects("rewind", ".rewind");
  // the screen's Query refreshes every 60 s; in rewind the goals land on that refresh
  await page.waitForSelector(".main .score__goals.is-new", { timeout: 150_000 });
  mark("goal");
  await rects("new", ".main .score__goals.is-new");
  await rects("scores2", ".main .score");
  await pause(6000);
  mark("end");
} else throw new Error("take: ask | league | phone | hook");

await stop();
