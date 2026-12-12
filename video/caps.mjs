// Renders captions and the end card as transparent 1920x1080 PNGs (video/caps/) with the app's own fonts and colours:
// it opens the running app and swaps the body, so the next/font faces and CSS variables are the real ones.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
import { BASE } from "./rec.mjs";

const HERE = new URL(".", import.meta.url).pathname;
export const CAPS = {
  hook: ["Goals land on an open screen. 0 model calls.", "Replay of the evening of 12 Dec 2026, from football-data.org responses recorded that night"],
  ask: ["A model writes the screen in OpenUI Lang"],
  data: ["The numbers come from Queries, not from the model"],
  edit: ["Change it in plain words. The rest stays."],
  league: ["Another question, another screen"],
  program: ["The program behind the screen"],
  chip: ["Another league: the Query runs again. 0 model calls."],
  pin: ["Pinned. Reload: back at once, still live. 0 model calls."],
};
fs.mkdirSync(`${HERE}caps`, { recursive: true });
const b = await chromium.launch({ headless: true, args: ["--mute-audio"] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto(BASE, { waitUntil: "load" });
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const paint = (html, bg = "transparent") =>
  p.evaluate(
    ([html, bg]) => {
      document.documentElement.style.background = bg;
      document.body.style.cssText = `margin:0;width:1920px;height:1080px;position:relative;background:${bg};overflow:hidden`;
      document.body.innerHTML = html;
      return document.fonts.ready.then(() => true);
    },
    [html, bg],
  );
for (const [id, [line, small]] of Object.entries(CAPS)) {
  await paint(`<div style="position:absolute;left:50%;bottom:40px;transform:translateX(-50%);white-space:nowrap;padding:16px 34px 18px;background:#103724;color:#fff;border-bottom:6px solid #f2c200;box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:center">
    <div style="font:800 52px/1.1 var(--display);letter-spacing:.3px">${esc(line)}</div>
    ${small ? `<div style="margin-top:8px;font:500 25px/1.3 var(--body);color:#cfe3d6">${esc(small)}</div>` : ""}
  </div>`);
  await p.screenshot({ path: `${HERE}caps/${id}.png`, omitBackground: true });
}
await paint(
  `<div style="position:absolute;inset:0;background:repeating-linear-gradient(90deg,rgba(255,255,255,.045) 0 144px,transparent 144px 288px),#103724;border-bottom:10px solid #f2c200;color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 240px">
    <div style="font:800 230px/0.9 var(--display);letter-spacing:-2px">Matchday</div>
    <div style="margin-top:44px;font:600 58px/1.25 var(--body);max-width:1300px">Ask about any club. Get a live screen you can keep, not a chat reply.</div>
    <div style="margin-top:70px;font:600 40px/1.4 var(--body);color:#cfe3d6">Built with OpenUI by Thesys. Data by football-data.org.</div>
  </div>`,
  "#103724",
);
await p.screenshot({ path: `${HERE}caps/endcard.png` });
await b.close();
console.log("caps:", fs.readdirSync(`${HERE}caps`).join(" "));
