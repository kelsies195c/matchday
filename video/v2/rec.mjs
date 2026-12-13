// Recorder for the Matchday v2 film: one headless, muted Chromium (fresh profile), CDP screencast at 2x density,
// a drawn in-page cursor, an event log (marks, clicks, element rects in CSS px) and a ledger of every POST to
// /api/screen (a "recorded answer" replay is flagged; everything else is a real model request).
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");

export const BASE = process.env.BASE ?? "http://127.0.0.1:3100";
const HERE = new URL(".", import.meta.url).pathname;

export async function setup(name, { w = 1280, h = 900, theme = "light", dpr = 2 } = {}) {
  const dir = `${HERE}takes/${name}`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(`${dir}/frames`, { recursive: true });
  const browser = await chromium.launch({ headless: true, args: ["--mute-audio", "--hide-scrollbars", `--force-device-scale-factor=${dpr}`] });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, colorScheme: theme, isMobile: w < 600, hasTouch: false });
  await ctx.addInitScript(`(() => {
    try { localStorage.setItem('matchday.theme', '${theme}'); } catch {}
    const mk = () => {
      if (document.getElementById('__cur')) return;
      const c = document.createElement('div');
      c.id = '__cur';
      c.innerHTML = '<svg width="24" height="28" viewBox="0 0 26 30"><path d="M3 2 L3 24 L9 18.5 L13 27.5 L17 25.8 L13 17 L21 17 Z" fill="#fff" stroke="#131a17" stroke-width="2" stroke-linejoin="round"/></svg><span id="__rip"></span>';
      c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;opacity:0;transform:translate(${Math.round(w * 0.55)}px,${Math.round(h * 0.6)}px);transition:transform 560ms cubic-bezier(.45,0,.25,1), opacity 200ms;filter:drop-shadow(0 2px 3px rgba(0,0,0,.3))';
      const r = c.querySelector('#__rip');
      r.style.cssText = 'position:absolute;left:-15px;top:-15px;width:32px;height:32px;border-radius:50%;border:3px solid #f2c200;opacity:0;transform:scale(.3)';
      document.documentElement.appendChild(c);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mk); else mk();
    window.__curMove = (x, y, ms) => { const c = document.getElementById('__cur'); if (!c) return; c.style.transitionDuration = (ms || 560) + 'ms, 200ms'; c.style.transform = 'translate(' + x + 'px,' + y + 'px)'; };
    window.__curHide = (hd) => { const c = document.getElementById('__cur'); if (c) c.style.opacity = hd ? '0' : '1'; };
    window.__curClick = () => { const r = document.getElementById('__rip'); if (!r) return; r.style.transition = 'none'; r.style.opacity = '1'; r.style.transform = 'scale(.3)'; r.offsetWidth; r.style.transition = 'transform 420ms ease-out, opacity 420ms ease-out'; r.style.opacity = '0'; r.style.transform = 'scale(1.5)'; };
  })();`);
  const page = await ctx.newPage();
  const ev = [];
  const log = (o) => {
    const e = { t: Date.now() / 1000, ...o };
    ev.push(e);
    if (o.type === "mark") console.log("mark", o.id, (e.t - (ev[0]?.t ?? e.t)).toFixed(2));
    return e;
  };
  page.on("request", (r) => {
    if (r.url().includes("/api/screen") && r.method() === "POST") {
      let kind = "screen", q = "", replay = false;
      try {
        const b = JSON.parse(r.postData() || "{}");
        kind = b.current ? "edit" : "screen";
        q = b.question ?? "";
        replay = !!b.replay;
      } catch {}
      log({ type: "call", kind, q, replay });
      fs.appendFileSync(`${HERE}takes/model-calls.log`, `${new Date().toISOString()} ${name} ${kind}${replay ? " (recorded answer, no model)" : " (model)"}: ${q}\n`);
    }
  });
  const frames = [];
  let n = 0;
  let recording = false;
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    if (!recording) return;
    const f = `f${String(n++).padStart(6, "0")}.jpg`;
    fs.writeFileSync(`${dir}/frames/${f}`, Buffer.from(data, "base64"));
    frames.push([f, metadata.timestamp, metadata.scrollOffsetY ?? 0]);
  });
  const mark = (id, extra = {}) => log({ type: "mark", id, ...extra });
  const start = async () => {
    recording = true;
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: w * dpr, maxHeight: h * dpr, everyNthFrame: 1 });
    log({ type: "start" });
  };
  /** Bounding boxes in viewport CSS px. */
  const rects = async (id, selector) => {
    const r = await page.evaluate((sel) => [...document.querySelectorAll(sel)].map((el) => { const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), (el.textContent || "").trim().slice(0, 40)]; }), selector);
    log({ type: "rects", id, selector, rects: r });
    return r;
  };
  const cur = {
    async to(locator, ms = 560, label = "") {
      await locator.scrollIntoViewIfNeeded().catch(() => {});
      const bb = await locator.boundingBox();
      if (!bb) throw new Error("no box");
      const x = bb.x + Math.min(bb.width / 2, 70);
      const y = bb.y + bb.height / 2;
      await page.evaluate(() => window.__curHide(false));
      await page.evaluate(([x, y, ms]) => window.__curMove(x, y, ms), [x, y, ms]);
      log({ type: "glide", label, to: { x, y }, dur: ms / 1000 });
      await page.waitForTimeout(ms + 140);
      return { x, y };
    },
    async click(locator, label = "", ms) {
      const p = await cur.to(locator, ms, label);
      await page.evaluate(() => window.__curClick());
      log({ type: "press", label, ...p });
      await locator.click();
      // park the real mouse on the empty page margin so nothing stays hovered
      await page.mouse.move(w - 3, Math.round(h * 0.5));
    },
    hide: (hd = true) => page.evaluate((hd) => window.__curHide(hd), hd),
  };
  const scroll = async (dy, ms = 1200) => {
    log({ type: "scroll", dy, dur: ms / 1000 });
    const steps = Math.max(1, Math.round(ms / 16));
    for (let i = 0; i < steps; i++) {
      // ease in-out
      const a = 0.5 - 0.5 * Math.cos((Math.PI * i) / steps), b = 0.5 - 0.5 * Math.cos((Math.PI * (i + 1)) / steps);
      await page.mouse.wheel(0, dy * (b - a));
      await page.waitForTimeout(16);
    }
  };
  const done = () => page.waitForSelector(".status.is-busy", { state: "detached", timeout: 120_000 });
  const data = () => page.waitForFunction(() => /updated/.test(document.querySelector(".main .fresh")?.textContent ?? ""), null, { timeout: 120_000 });
  const stop = async () => {
    log({ type: "stop" });
    await page.waitForTimeout(300);
    await cdp.send("Page.stopScreencast").catch(() => {});
    recording = false;
    fs.writeFileSync(`${dir}/frames.txt`, frames.map((f) => f.join(" ")).join("\n") + "\n");
    fs.writeFileSync(`${dir}/events.jsonl`, ev.map((e) => JSON.stringify(e)).join("\n") + "\n");
    fs.writeFileSync(`${dir}/meta.json`, JSON.stringify({ w, h, dpr, theme }));
    await browser.close();
    const calls = ev.filter((e) => e.type === "call");
    console.log(`${name}: ${frames.length} frames, ${calls.filter((c) => !c.replay).length} model request(s), ${calls.filter((c) => c.replay).length} recorded answer(s)`);
  };
  return { page, mark, start, stop, cur, scroll, done, data, rects, log, dir };
}
