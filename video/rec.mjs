// Shared recorder for the demo video: one headless, muted Chromium; CDP screencast frames (JPEG, 1920x1080)
// with timestamps, event marks, a drawn cursor, and a ledger of every request to /api/screen (model calls).
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");

export const BASE = process.env.BASE ?? "http://127.0.0.1:3100";
const HERE = new URL(".", import.meta.url).pathname;
const LEDGER = `${HERE}takes/model-calls.log`;

export async function setup(name, { theme = "light" } = {}) {
  const dir = `${HERE}takes/${name}`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(`${dir}/frames`, { recursive: true });
  const browser = await chromium.launch({ headless: true, args: ["--mute-audio", "--window-size=1440,810", "--force-device-scale-factor=1.3333333"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 1.3333333, colorScheme: theme });
  await ctx.addInitScript(`(() => {
    const mk = () => {
      if (document.getElementById('__cur')) return;
      const c = document.createElement('div');
      c.id = '__cur';
      c.innerHTML = '<svg width="26" height="30" viewBox="0 0 26 30"><path d="M3 2 L3 24 L9 18.5 L13 27.5 L17 25.8 L13 17 L21 17 Z" fill="#fff" stroke="#131a17" stroke-width="2" stroke-linejoin="round"/></svg><span id="__rip"></span>';
      c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(720px,520px);transition:transform 520ms cubic-bezier(.4,0,.2,1);filter:drop-shadow(0 2px 3px rgba(0,0,0,.3))';
      const r = c.querySelector('#__rip');
      r.style.cssText = 'position:absolute;left:-14px;top:-14px;width:30px;height:30px;border-radius:50%;border:3px solid #f2c200;opacity:0;transform:scale(.3);transition:transform 380ms ease-out, opacity 380ms ease-out';
      document.documentElement.appendChild(c);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mk); else mk();
    window.__curMove = (x, y, ms) => { const c = document.getElementById('__cur'); if (!c) return; c.style.transitionDuration = (ms || 520) + 'ms'; c.style.transform = 'translate(' + x + 'px,' + y + 'px)'; };
    window.__curHide = (h) => { const c = document.getElementById('__cur'); if (c) c.style.opacity = h ? '0' : '1'; };
    window.__curClick = () => { const r = document.getElementById('__rip'); if (!r) return; r.style.transition = 'none'; r.style.opacity = '1'; r.style.transform = 'scale(.3)'; r.offsetWidth; r.style.transition = 'transform 380ms ease-out, opacity 380ms ease-out'; r.style.opacity = '0'; r.style.transform = 'scale(1.4)'; };
  })();`);
  const page = await ctx.newPage();
  const calls = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/screen") && r.method() === "POST") {
      let q = "";
      try {
        const b = JSON.parse(r.postData() || "{}");
        q = `${b.current ? "edit" : "screen"}${b.replay ? " (recorded answer)" : ""}: ${b.question}`;
      } catch {}
      const line = `${new Date().toISOString()} ${name} ${q}`;
      calls.push(line);
      fs.appendFileSync(LEDGER, line + "\n");
    }
  });
  const marks = [];
  const frames = [];
  let n = 0;
  let recording = false;
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    if (!recording) return;
    const f = `frames/${String(n++).padStart(6, "0")}.jpg`;
    fs.writeFileSync(`${dir}/${f}`, Buffer.from(data, "base64"));
    frames.push({ f, t: metadata.timestamp });
  });
  const mark = (label) => {
    marks.push({ label, t: Date.now() / 1000 });
    console.log("mark", label, (Date.now() / 1000 - (marks[0]?.t ?? 0)).toFixed(2));
  };
  const start = async () => {
    recording = true;
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
    mark("rec-start");
  };
  const cur = {
    async to(locator, ms = 520) {
      await locator.scrollIntoViewIfNeeded().catch(() => {});
      const bb = await locator.boundingBox();
      if (!bb) throw new Error("no box");
      const x = bb.x + Math.min(bb.width / 2, 60);
      const y = bb.y + bb.height / 2;
      await page.evaluate(([x, y, ms]) => window.__curMove(x, y, ms), [x, y, ms]);
      await page.waitForTimeout(ms + 120);
    },
    async click(locator, ms) {
      await cur.to(locator, ms);
      await page.evaluate(() => window.__curClick());
      await locator.click();
    },
    async xy(x, y, ms = 520) {
      await page.evaluate(([x, y, ms]) => window.__curMove(x, y, ms), [x, y, ms]);
      await page.waitForTimeout(ms + 100);
    },
    hide: (h = true) => page.evaluate((h) => window.__curHide(h), h),
  };
  /** Smooth scroll, so the screencast gets frames all the way. */
  const scroll = async (dy, ms = 1200) => {
    const steps = Math.max(1, Math.round(ms / 16));
    for (let i = 0; i < steps; i++) {
      await page.mouse.wheel(0, dy / steps);
      await page.waitForTimeout(16);
    }
  };
  const done = () => page.waitForSelector(".status.is-busy", { state: "detached", timeout: 120_000 });
  const data = () => page.waitForFunction(() => /updated/.test(document.querySelector(".fresh")?.textContent ?? ""), null, { timeout: 120_000 });
  const stop = async () => {
    mark("rec-end");
    await cdp.send("Page.stopScreencast").catch(() => {});
    recording = false;
    fs.writeFileSync(`${dir}/frames.json`, JSON.stringify(frames));
    fs.writeFileSync(`${dir}/marks.json`, JSON.stringify(marks, null, 1));
    fs.writeFileSync(`${dir}/calls.json`, JSON.stringify(calls, null, 1));
    await browser.close();
    console.log(`${name}: ${frames.length} frames, ${calls.length} model request(s)`);
  };
  return { page, mark, start, stop, cur, scroll, done, data, dir };
}
