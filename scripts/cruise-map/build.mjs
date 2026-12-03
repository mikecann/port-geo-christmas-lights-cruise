/* global process, console, fetch, Buffer -- Node script, outside the browser globals */
// A printable A3 map of this year's approved entries for the cruise boats:
// each house gets a numbered pin, with a numbered list of names and addresses
// down the side. Rerun it as more entries are approved.
//
//   node scripts/cruise-map/build.mjs              reads live (prod)
//   CONVEX_URL=https://... node scripts/cruise-map/build.mjs
//
// It only calls the public entries query the website's map uses, so it never
// writes anything. Writes work/cruise-map/: cruise-map.pdf, cruise-map.png and
// the HTML they're printed from. OpenStreetMap tiles are cached in
// work/cruise-map/tiles. Needs a Chromium, like scripts/signs.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ConvexHttpClient } from "convex/browser";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const outDir = join(root, "work/cruise-map");
const tileDir = join(outDir, "tiles");

const PROD_URL = "https://shocking-robin-810.ap-southeast-2.convex.cloud";
const NAVY = "#0b1c3a";
const RED = "#c8102e";

// A3 landscape, in mm
const W = 420;
const H = 297;
const MARGIN = 10;
const LIST_W = 128;
const GAP = 8;
const MAP = {
  x: MARGIN,
  y: MARGIN,
  w: W - MARGIN * 2 - LIST_W - GAP,
  h: H - MARGIN * 2,
};

// At zoom 17 the tiles' street names print at a readable size for this area
const ZOOM = 17;
const TILE = 256;
const PIN_R = 3.4;
const DOT_R = 0.9;

const convex = new ConvexHttpClient(process.env.CONVEX_URL ?? PROD_URL);
const [competition, rows] = await Promise.all([
  convex.query("public/competitions:current", {}),
  convex.query("public/entries:listWithFirstPhoto", {}),
]);
const entries = rows
  .map(({ entry }) => ({
    number: entry.entryNumber,
    name: entry.name.trim() || "(no name)",
    address: shortAddress(entry.houseAddress.address),
    lat: entry.houseAddress.lat,
    lng: entry.houseAddress.lng,
  }))
  .sort((a, b) => a.number - b.number);
if (entries.length === 0) throw new Error("No approved entries yet");

function shortAddress(address) {
  return address
    .replace(/,\s*Geographe WA.*$/i, "")
    .replace(/\bBlvd\b/, "Boulevard")
    .replace(/\bGrn\b/, "Green");
}

// Web Mercator pixels at ZOOM
function project(lat, lng) {
  const n = TILE * 2 ** ZOOM;
  const s = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((lng + 180) / 360) * n,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n,
  };
}

// Fit every entry into the map box, with room for pins at the edges
const pts = entries.map((e) => project(e.lat, e.lng));
const pad = 160;
const minX = Math.min(...pts.map((p) => p.x)) - pad;
const maxX = Math.max(...pts.map((p) => p.x)) + pad;
const minY = Math.min(...pts.map((p) => p.y)) - pad;
const maxY = Math.max(...pts.map((p) => p.y)) + pad;
const scale = Math.min(MAP.w / (maxX - minX), MAP.h / (maxY - minY)); // mm per px
const cx = (minX + maxX) / 2;
const cy = (minY + maxY) / 2;
const toMm = (p) => ({
  x: MAP.w / 2 + (p.x - cx) * scale,
  y: MAP.h / 2 + (p.y - cy) * scale,
});

// Tiles covering the map box
const left = cx - MAP.w / 2 / scale;
const top = cy - MAP.h / 2 / scale;
const right = cx + MAP.w / 2 / scale;
const bottom = cy + MAP.h / 2 / scale;
mkdirSync(tileDir, { recursive: true });
const tiles = [];
for (let tx = Math.floor(left / TILE); tx <= Math.floor(right / TILE); tx++) {
  for (let ty = Math.floor(top / TILE); ty <= Math.floor(bottom / TILE); ty++) {
    const file = join(tileDir, `${ZOOM}-${tx}-${ty}.png`);
    if (!existsSync(file)) await downloadTile(tx, ty, file);
    const { x, y } = toMm({ x: tx * TILE, y: ty * TILE });
    tiles.push({ file, x, y, size: TILE * scale });
  }
}

// OpenStreetMap's tile policy asks for a real User-Agent and local caching
async function downloadTile(x, y, file) {
  const url = `https://tile.openstreetmap.org/${ZOOM}/${x}/${y}.png`;
  const res = await fetch(url, {
    headers: { "User-Agent": "portgeo-christmas-lights-cruise-map/1.0" },
  });
  if (!res.ok) throw new Error(`Tile ${url} failed: ${res.status}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

// Neighbouring houses sit a few mm apart at this scale, so push the numbered
// pins apart and draw a short line back to the house when one has moved.
const anchors = pts.map(toMm);
const pins = anchors.map((a, i) => ({
  x: a.x + Math.cos(i * 2.4) * 0.01,
  y: a.y + Math.sin(i * 2.4) * 0.01,
}));
const minPinGap = PIN_R * 2 + 0.6;
for (let step = 0; step < 600; step++) {
  for (let i = 0; i < pins.length; i++) {
    for (let j = i + 1; j < pins.length; j++) {
      const dx = pins[j].x - pins[i].x;
      const dy = pins[j].y - pins[i].y;
      const d = Math.hypot(dx, dy) || 0.01;
      if (d < minPinGap) {
        const push = (minPinGap - d) / 2;
        pins[i].x -= (dx / d) * push;
        pins[i].y -= (dy / d) * push;
        pins[j].x += (dx / d) * push;
        pins[j].y += (dy / d) * push;
      }
    }
    // Keep pins off other houses' dots
    for (let j = 0; j < anchors.length; j++) {
      if (i === j) continue;
      const dx = pins[i].x - anchors[j].x;
      const dy = pins[i].y - anchors[j].y;
      const d = Math.hypot(dx, dy) || 0.01;
      const min = PIN_R + DOT_R + 0.4;
      if (d < min) {
        pins[i].x += (dx / d) * (min - d) * 0.5;
        pins[i].y += (dy / d) * (min - d) * 0.5;
      }
    }
    pins[i].x += (anchors[i].x - pins[i].x) * 0.02;
    pins[i].y += (anchors[i].y - pins[i].y) * 0.02;
    pins[i].x = Math.min(Math.max(pins[i].x, PIN_R), MAP.w - PIN_R);
    pins[i].y = Math.min(Math.max(pins[i].y, PIN_R), MAP.h - PIN_R);
  }
}

const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const f = (n) => n.toFixed(2);

const pinSvg = entries
  .map((e, i) => {
    const a = anchors[i];
    const p = pins[i];
    const moved = Math.hypot(p.x - a.x, p.y - a.y) > PIN_R * 0.5;
    const line = moved
      ? `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(p.x)}" y2="${f(p.y)}" stroke="${NAVY}" stroke-width="0.35"/>
<circle cx="${f(a.x)}" cy="${f(a.y)}" r="${DOT_R}" fill="${RED}" stroke="#fff" stroke-width="0.3"/>`
      : "";
    return `${line}
<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${PIN_R}" fill="${RED}" stroke="#fff" stroke-width="0.5"/>
<text x="${f(p.x)}" y="${f(p.y)}" dy="0.36em" text-anchor="middle" font-size="${e.number > 99 ? 2.8 : 3.6}">${e.number}</text>`;
  })
  .join("\n");

const tileHtml = tiles
  .map(
    (t) =>
      `<img src="${pathToFileURL(t.file).href}" style="left:${f(t.x)}mm;top:${f(t.y)}mm;width:${f(t.size + 0.05)}mm;height:${f(t.size + 0.05)}mm">`,
  )
  .join("");

// One column while it fits, two once the list gets long
const listTop = 38;
const listH = H - MARGIN - listTop;
const cols = entries.length > 34 ? 2 : 1;
const perCol = Math.ceil(entries.length / cols);
const rowH = Math.min(7.4, listH / perCol);
const listHtml = entries
  .map(
    (e) => `<li style="height:${f(rowH)}mm">
<span class="n">${e.number}</span>
<span class="t"><b>${esc(e.name)}</b><br>${esc(e.address)}</span></li>`,
  )
  .join("");

const updated = new Date().toLocaleDateString("en-AU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Australia/Perth",
});

const html = `<!doctype html><html><head><meta charset="utf-8">
<style>
@font-face { font-family: "Merriweather Sans"; src: url("${pathToFileURL(join(root, "scripts/signs/fonts/MerriweatherSans.ttf")).href}"); font-weight: 300 800; }
@page { size: ${W}mm ${H}mm; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${W}mm; height: ${H}mm; }
body { position: relative; overflow: hidden; background: #fff; color: ${NAVY};
  font-family: "Merriweather Sans", sans-serif;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.map { position: absolute; left: ${MAP.x}mm; top: ${MAP.y}mm; width: ${MAP.w}mm; height: ${MAP.h}mm;
  overflow: hidden; border: 0.4mm solid ${NAVY}; }
.map img { position: absolute; image-rendering: auto; }
.map svg { position: absolute; inset: 0; }
.map text { fill: #fff; font-weight: 800; font-family: "Merriweather Sans", sans-serif; }
.credit { position: absolute; right: 1.5mm; bottom: 1mm; font-size: 2.2mm; background: rgba(255,255,255,0.8); padding: 0.3mm 1mm; }
.north { position: absolute; left: 3mm; top: 3mm; font-size: 3.5mm; font-weight: 800; text-align: center;
  background: rgba(255,255,255,0.85); padding: 1mm 1.5mm; border-radius: 1mm; }
.side { position: absolute; left: ${W - MARGIN - LIST_W}mm; top: ${MARGIN}mm; width: ${LIST_W}mm; }
h1 { font-size: 7mm; font-weight: 800; line-height: 1.1; }
.sub { font-size: 3.4mm; font-weight: 400; margin-top: 1.5mm; }
ol { position: absolute; top: ${listTop - MARGIN}mm; list-style: none; width: ${LIST_W}mm;
  column-count: ${cols}; column-gap: 4mm; column-fill: balance; height: ${f(listH)}mm; }
li { display: flex; align-items: center; gap: 2.5mm; break-inside: avoid; border-top: 0.2mm solid #d5dbe5; }
.n { flex: none; width: 7mm; height: 7mm; max-height: ${f(rowH - 0.6)}mm; max-width: ${f(rowH - 0.6)}mm; border-radius: 50%; background: ${RED}; color: #fff;
  font-weight: 800; font-size: ${f(Math.min(3.6, rowH * 0.5))}mm; display: flex; align-items: center; justify-content: center; }
.t { font-size: ${f(Math.min(3.1, rowH * 0.42))}mm; line-height: 1.2; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.t b { font-weight: 800; }
</style></head><body>
<div class="map">${tileHtml}
<svg viewBox="0 0 ${f(MAP.w)} ${f(MAP.h)}" width="${f(MAP.w)}mm" height="${f(MAP.h)}mm">${pinSvg}</svg>
<div class="north">N<br>↑</div>
<div class="credit">© OpenStreetMap contributors</div>
</div>
<div class="side">
<h1>Port Geographe Christmas Lights ${competition.year}</h1>
<p class="sub">${entries.length} entries · updated ${updated}</p>
<ol>${listHtml}</ol>
</div>
</body></html>`;

const htmlPath = join(outDir, "cruise-map.html");
writeFileSync(htmlPath, html);

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  const dirs = existsSync(cache)
    ? readdirSync(cache)
        .filter((d) => d.startsWith("chromium_headless_shell-"))
        .sort()
        .reverse()
    : [];
  for (const d of dirs) {
    const bin = join(
      cache,
      d,
      "chrome-headless-shell-mac-arm64/chrome-headless-shell",
    );
    if (existsSync(bin)) return bin;
  }
  throw new Error(
    "No Chromium found. Set CHROME to a Chrome or Chromium binary.",
  );
}

const chrome = findChrome();
const common = [
  "--headless",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--virtual-time-budget=5000",
];
execFileSync(
  chrome,
  [
    ...common,
    "--no-pdf-header-footer",
    `--print-to-pdf=${join(outDir, "cruise-map.pdf")}`,
    pathToFileURL(htmlPath).href,
  ],
  { stdio: "ignore" },
);
// 96 px per inch at 2x, about 190 dpi
execFileSync(
  chrome,
  [
    ...common,
    "--hide-scrollbars",
    "--force-device-scale-factor=2",
    `--window-size=${Math.round((W / 25.4) * 96)},${Math.round((H / 25.4) * 96)}`,
    `--screenshot=${join(outDir, "cruise-map.png")}`,
    pathToFileURL(htmlPath).href,
  ],
  { stdio: "ignore" },
);

console.log(
  `Mapped ${entries.length} entries (${tiles.length} tiles) to ${outDir}/cruise-map.pdf and .png`,
);
