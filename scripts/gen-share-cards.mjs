// Generates the link-preview cards used when a houbový index is shared:
//   public/share/<0..100>.png  - gauge + the number, one file per index value
//   public/share/default.png   - brand card for hriboradar.app itself
//
// Pre-rendered on purpose: Vercel Hobby caps a deployment at 12 serverless
// functions (api/ is already at 12), and a static PNG on the CDN is what
// WhatsApp/Facebook/iMessage crawlers fetch fastest. The place name is not on
// the image (it would need one file per place); it is in the page title and
// description that api/map.ts?mode=share renders (see lib/sharePage.ts).
//
// Run: node scripts/gen-share-cards.mjs
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "share");
mkdirSync(outDir, { recursive: true });

// Same tokens as mobile/src/theme.ts - kept literal here because this is a
// build-time script outside the app bundle.
const C = {
  bg: "#EDE6D6",
  surface: "#F7F2E7",
  ink: "#24261D",
  inkSoft: "#54563E",
  inkFaint: "#8C8A6E",
  line: "#DBCFA9",
  primary: "#33482C",
  accent: "#B5652E",
  danger: "#A23B2E",
  success: "#4F7A3D",
};

const fonts = ["Fraunces-Bold.ttf", "Manrope-Regular.ttf", "Manrope-SemiBold.ttf", "Manrope-Bold.ttf"].map((f) =>
  join(root, "mobile", "assets", "fonts", f),
);
const logo = readFileSync(join(root, "public", "logo-mark.png")).toString("base64");

// Mirrors scoreTier()/scoreLabel() in mobile/src/theme.ts.
function tier(v) {
  return v >= 55 ? "good" : v >= 28 ? "medium" : "poor";
}
function color(v) {
  const t = tier(v);
  return t === "good" ? C.success : t === "medium" ? C.accent : C.danger;
}
function label(v) {
  if (v === 0) return "Teď nerostou";
  const t = tier(v);
  return t === "good" ? "Dobré podmínky" : t === "medium" ? "Slabší šance" : "Nepravděpodobné";
}

const ZONES = [
  { from: 0, to: 28, color: C.danger },
  { from: 28, to: 55, color: C.accent },
  { from: 55, to: 100, color: C.success },
];

function polar(cx, cy, r, deg) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy - r * Math.sin(rad) };
}
function arc(cx, cy, r, a0, a1) {
  const s = polar(cx, cy, r, a0);
  const e = polar(cx, cy, r, a1);
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 ${a0 - a1 > 180 ? 1 : 0} 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
}

// Gauge geometry (card is 1200x630).
const CX = 330;
const CY = 400;
const R = 230;
const SW = 44;

function gauge(value) {
  const parts = [];
  for (const z of ZONES) {
    parts.push(
      `<path d="${arc(CX, CY, R, 180 - (z.from / 100) * 180, 180 - (z.to / 100) * 180)}" stroke="${z.color}" stroke-width="${SW}" fill="none" opacity="0.88"/>`,
    );
  }
  for (let v = 0; v <= 100; v += 10) {
    const a = 180 - (v / 100) * 180;
    const major = v === 0 || v === 50 || v === 100;
    const p0 = polar(CX, CY, R + SW / 2 + 10, a);
    const p1 = polar(CX, CY, R + SW / 2 + (major ? 30 : 24), a);
    parts.push(
      `<line x1="${p0.x.toFixed(1)}" y1="${p0.y.toFixed(1)}" x2="${p1.x.toFixed(1)}" y2="${p1.y.toFixed(1)}" stroke="${major ? C.inkFaint : C.line}" stroke-width="${major ? 5 : 3.5}" stroke-linecap="round"/>`,
    );
  }
  const needleLen = R - SW / 2 - 14;
  const a = 180 - (value / 100) * 180;
  const tip = polar(CX, CY, needleLen, a);
  parts.push(
    `<line x1="${CX}" y1="${CY}" x2="${tip.x.toFixed(1)}" y2="${tip.y.toFixed(1)}" stroke="${color(value)}" stroke-width="9" stroke-linecap="round"/>`,
    `<circle cx="${CX}" cy="${CY}" r="21" fill="${C.surface}" stroke="${color(value)}" stroke-width="9"/>`,
  );
  return parts.join("\n");
}

function frame(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="${C.bg}"/>
<rect x="28" y="28" width="1144" height="574" rx="28" fill="${C.surface}" stroke="${C.line}" stroke-width="3"/>
${inner}
<image x="76" y="500" width="62" height="57" href="data:image/png;base64,${logo}"/>
<text x="156" y="542" font-family="Fraunces" font-weight="700" font-size="40" fill="${C.ink}">Hřiboradar</text>
<text x="1124" y="540" text-anchor="end" font-family="Manrope" font-weight="600" font-size="30" fill="${C.inkSoft}">hriboradar.app</text>
</svg>`;
}

function indexCard(v) {
  const col = color(v);
  return frame(`
${gauge(v)}
<text x="620" y="170" font-family="Manrope" font-weight="600" font-size="34" fill="${C.inkFaint}">Houbový index</text>
<text x="612" y="340" font-family="Fraunces" font-weight="700" font-size="190" fill="${col}">${v}</text>
<text x="${620 + String(v).length * 118 + 30}" y="340" font-family="Manrope" font-weight="600" font-size="52" fill="${C.inkFaint}">/ 100</text>
<text x="620" y="420" font-family="Fraunces" font-weight="700" font-size="54" fill="${col}">${label(v)}</text>`);
}

function defaultCard() {
  return frame(`
${gauge(64)}
<text x="620" y="300" font-family="Fraunces" font-weight="700" font-size="112" fill="${C.ink}">Rostou?</text>
<text x="620" y="372" font-family="Manrope" font-weight="500" font-size="38" fill="${C.inkSoft}">Houbový index pro vaše místo.</text>
<text x="620" y="424" font-family="Manrope" font-weight="500" font-size="38" fill="${C.inkSoft}">Počasí, půda a druh lesa.</text>`);
}

function render(svg, file) {
  const png = new Resvg(svg, {
    font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: "Manrope" },
    fitTo: { mode: "width", value: 1200 },
  })
    .render()
    .asPng();
  writeFileSync(join(outDir, file), png);
}

render(defaultCard(), "default.png");
for (let v = 0; v <= 100; v++) render(indexCard(v), `${v}.png`);
console.log("wrote 102 cards to", outDir);
