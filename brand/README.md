# Ductmap brand

Open `index.html` for the brand book: the logo and its meaning, construction, clear space, versions, do's and
don'ts, colour, type, shapes, voice, and which file to use where.

- `logo/`: SVG masters (mark, horizontal lockup, stacked lockup; colour, `-dark`, `-black`, `-white`). Text is outlined.
- `png/`: exports for uploads (app icons, Google OAuth 120 px, round-crop avatars, transparent mark and lockups).
- `favicon/`: `favicon.svg` (follows dark mode), `favicon.ico` (16/32/48), apple-touch-icon, manifest icons.
- `og/`: the 1200×630 link preview for ductmap.com.
- `patterns/`: seamless SVG tiles and 2400 px wallpapers.
- `social/`: profile banners and post layouts as PNGs; the editable HTML templates are in `social/src/`.

## Rebuilding

```sh
python3 -m venv .venv && .venv/bin/pip install fonttools brotli uharfbuzz
.venv/bin/python brand/tools/build_svg.py path/to/GoogleSansFlex.ttf   # SVG masters and export sources
node brand/tools/export.mjs                                            # PNGs and favicon.ico (sharp)
node brand/tools/og.mjs                                                # Open Graph image (npm i --no-save playwright-core)
node brand/tools/patterns.mjs                                          # pattern tiles and wallpapers (sharp)
node brand/tools/social.mjs                                            # social images from social/src (playwright-core)
npx tsx brand/tools/book.ts                                            # colours and wordmark into index.html
```

`build_svg.py` explains where the font comes from. `book.ts` reads the colours from `src/lib/palette.ts`, so the
brand book always matches the app.
