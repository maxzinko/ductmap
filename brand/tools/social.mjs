// Render the social templates in brand/social/src/*.html to PNGs in brand/social/.
//
//   node brand/tools/social.mjs [path/to/chrome]
//
// Each template declares its size in <meta name="size" content="WxH">. Needs playwright-core (npm i --no-save playwright-core), a Chromium, and
// the network for Google Sans Flex. Edit the text in the HTML, then run this again.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const SRC = path.join(import.meta.dirname, "../social/src");
const OUT = path.join(import.meta.dirname, "../social");

(async () => {
  const exe = process.argv[2] || path.join(process.env.HOME, ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
  const browser = await chromium.launch({ executablePath: exe });
  for (const file of fs.readdirSync(SRC).filter((f) => f.endsWith(".html")).sort()) {
    const html = fs.readFileSync(path.join(SRC, file), "utf8");
    const [w, h] = html.match(/<meta name="size" content="(\d+)x(\d+)">/).slice(1).map(Number);
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto("file://" + path.join(SRC, file), { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const out = path.join(OUT, file.replace(/\.html$/, `-${w}x${h}.png`));
    await page.screenshot({ path: out, type: "png" });
    await page.close();
    console.log(`social/${path.basename(out)}  ${fs.statSync(out).size} B`);
  }
  await browser.close();
})();
