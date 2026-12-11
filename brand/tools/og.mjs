// Render the 1200×630 Open Graph image for ductmap.com (brand/og/ductmap-og.png) in a headless Chromium.
//
//   node brand/tools/og.mjs [path/to/chrome]
//
// Needs playwright-core (npm i --no-save playwright-core), and the network for Google Sans Flex (the logo itself is outlined).
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = path.join(import.meta.dirname, "..");
const svg = (f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/<title>.*?<\/title>/, "");

const lockup = svg("logo/ductmap-lockup.svg").replace(/width="[^"]*" height="[^"]*"/, 'height="68"');
const mark = svg("logo/ductmap-mark.svg").replace(/width="[^"]*" height="[^"]*"/, 'width="560" height="560"');

const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,wdth,wght,ROND@6..144,75..125,300..900,0..100&display=block" rel="stylesheet">
<style>
  html, body { margin: 0; }
  body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: #f1ecfb; color: #1c1a25;
    font-family: 'Google Sans Flex', sans-serif; font-variation-settings: 'ROND' 100; }
  .big { position: absolute; left: 790px; top: 150px; }
  .copy { position: absolute; left: 88px; top: 84px; width: 700px; }
  .lockup { display: block; margin-bottom: 64px; }
  h1 { margin: 0; font-size: 64px; line-height: 70px; font-weight: 650; letter-spacing: -0.015em; }
  p { margin: 24px 0 0; font-size: 30px; line-height: 40px; color: #474553; font-weight: 450; max-width: 620px; }
  .foot { position: absolute; left: 88px; bottom: 72px; display: flex; gap: 12px; }
  .chip { font-size: 22px; line-height: 28px; font-weight: 600; padding: 10px 20px; border-radius: 999px; background: #e5dfff; color: #3f00dc; }
  .chip.n { background: #fcf8ff; color: #474553; }
</style></head><body>
  <div class="big">${mark}</div>
  <div class="copy"><span class="lockup">${lockup}</span>
    <h1>Your public roadmap, requests and changelog</h1>
    <p>When an idea ships, everyone who asked for it gets an email.</p>
  </div>
  <div class="foot"><span class="chip">ductmap.com</span><span class="chip n">Open source</span><span class="chip n">Self-host free</span></div>
</body></html>`;

(async () => {
  const exe = process.argv[2] || path.join(process.env.HOME, ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
  const browser = await chromium.launch({ executablePath: exe });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const out = path.join(ROOT, "og/ductmap-og.png");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out, type: "png" });
  await browser.close();
  console.log(`og/ductmap-og.png  1200x630  ${fs.statSync(out).size} B`);
})();
