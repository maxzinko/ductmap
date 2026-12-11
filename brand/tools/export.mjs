// Export Ductmap's PNGs and favicon.ico from the SVG masters (run build_svg.py first).
//
//   node brand/tools/export.mjs            (from the repo root, after npm install: uses sharp)
//
// The Open Graph image is rendered separately by og.mjs, which needs a headless Chromium.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.join(import.meta.dirname, "..");
const src = (f) => fs.readFileSync(path.join(ROOT, f));

/** Render an SVG to an exactly size×size (or width-wide) PNG. */
async function png(svgFile, out, width, height = width) {
  const svg = src(svgFile);
  const meta = await sharp(svg).metadata();
  const density = (72 * width) / meta.width;
  const file = path.join(ROOT, out);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await sharp(svg, { density }).resize(width, height, { fit: "fill" }).png({ compressionLevel: 9 }).toFile(file);
  console.log(`${out}  ${width}x${height}  ${fs.statSync(file).size} B`);
  return file;
}

/** favicon.ico with PNG-compressed 16, 32 and 48 px images. */
async function ico(svgFile, out, sizes) {
  const svg = src(svgFile);
  const meta = await sharp(svg).metadata();
  const images = [];
  for (const s of sizes) images.push(await sharp(svg, { density: (72 * s) / meta.width }).resize(s, s).png().toBuffer());
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(s >= 256 ? 0 : s, e);
    head.writeUInt8(s >= 256 ? 0 : s, e + 1);
    head.writeUInt8(0, e + 2);
    head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(images[i].length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += images[i].length;
  });
  const buf = Buffer.concat([head, ...images]);
  fs.writeFileSync(path.join(ROOT, out), buf);
  console.log(`${out}  ${sizes.join("/")}  ${buf.length} B`);
}

(async () => {
  // App icons: violet square (GitHub OAuth app, general use), pale version, and a pre-rounded one.
  for (const s of [1024, 512]) {
    await png("tools/src/icon.svg", `png/ductmap-icon-${s}.png`, s);
    await png("tools/src/icon-light.svg", `png/ductmap-icon-light-${s}.png`, s);
    await png("tools/src/icon-rounded.svg", `png/ductmap-icon-rounded-${s}.png`, s);
  }
  // Google OAuth consent screen: square, 120 px.
  await png("tools/src/icon.svg", "png/ductmap-google-oauth-120.png", 120);
  // Avatars with room for a round crop (Vercel, Resend, GitHub org, social profiles).
  for (const s of [1024, 512, 400]) {
    await png("tools/src/avatar.svg", `png/ductmap-avatar-${s}.png`, s);
    await png("tools/src/avatar-light.svg", `png/ductmap-avatar-light-${s}.png`, s);
  }
  // Transparent mark and lockups.
  for (const s of [1024, 512]) {
    await png("tools/src/mark-transparent.svg", `png/ductmap-mark-${s}.png`, s);
    await png("tools/src/mark-transparent-dark.svg", `png/ductmap-mark-dark-${s}.png`, s);
  }
  for (const v of ["", "-dark", "-violet", "-white", "-black"]) {
    const svg = src(`logo/ductmap-lockup${v}.svg`);
    const m = await sharp(svg).metadata();
    await png(`logo/ductmap-lockup${v}.svg`, `png/ductmap-lockup${v}-1200.png`, 1200, Math.round((1200 * m.height) / m.width));
  }
  for (const v of ["", "-dark"]) {
    const m = await sharp(src(`logo/ductmap-stacked${v}.svg`)).metadata();
    await png(`logo/ductmap-stacked${v}.svg`, `png/ductmap-stacked${v}-800.png`, 800, Math.round((800 * m.height) / m.width));
  }
  // Favicons: the 48-grid SVG lands on whole pixels at 16, 32 and 48.
  await ico("favicon/favicon.svg", "favicon/favicon.ico", [16, 32, 48]);
  await png("tools/src/icon.svg", "favicon/apple-touch-icon.png", 180);
  await png("tools/src/icon.svg", "favicon/icon-192.png", 192);
  await png("tools/src/icon.svg", "favicon/icon-512.png", 512);
  await png("tools/src/maskable.svg", "favicon/icon-maskable-512.png", 512);
})();
