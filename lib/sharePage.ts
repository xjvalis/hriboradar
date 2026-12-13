/**
 * The page behind a shared houbový index link: https://hriboradar.app/s?i=42&p=Praha
 *
 * Its job is the link preview. WhatsApp, Messenger, iMessage and Facebook read
 * the og: tags below and show the pre-rendered card for that index value
 * (public/share/<i>.png, see scripts/gen-share-cards.mjs) with the place in the
 * title. A person who opens the link gets the same card and a way into the app.
 */

const SITE = "https://hriboradar.app";
const FB_APP_ID = "1145465031689512"; // public Meta app id, not a secret
const APP_STORE = "https://apps.apple.com/app/id6805550756";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function tierLabel(v: number): string {
  if (v === 0) return "Teď nerostou";
  return v >= 55 ? "Dobré podmínky" : v >= 28 ? "Slabší šance" : "Nepravděpodobné";
}

/** Query values come from anyone with the link: clamp the index, trim the place. */
export function parseShareQuery(q: { i?: unknown; p?: unknown }): { index: number; place: string } | null {
  if (typeof q.i !== "string" || !/^\d{1,3}$/.test(q.i)) return null;
  const index = Number(q.i);
  if (index < 0 || index > 100) return null;
  const place =
    typeof q.p === "string"
      ? q.p
          .replace(/[\u0000-\u001f\u007f<>]/g, "")
          .trim()
          .slice(0, 60)
      : "";
  return { index, place };
}

export function buildSharePage({ index, place }: { index: number; place: string }): string {
  const label = tierLabel(index);
  const title = place ? `Houbový index ${index}/100, ${place}` : `Houbový index ${index}/100`;
  const desc = `${label}. Zjistěte, jak to vypadá v lese u vás: počasí, půda a druh lesa v jednom čísle.`;
  const image = `${SITE}/share/${index}.png`;
  const t = esc(title);
  const d = esc(desc);
  return `<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${t} | Hřiboradar</title>
<meta name="description" content="${d}" />
<meta name="robots" content="noindex" />
<link rel="icon" href="/app-icon.png" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Hřiboradar" />
<meta property="fb:app_id" content="${FB_APP_ID}" />
<meta property="og:locale" content="cs_CZ" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:image" content="${image}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${t}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${t}" />
<meta name="twitter:description" content="${d}" />
<meta name="twitter:image" content="${image}" />
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #EDE6D6; color: #24261D; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  main { max-width: 640px; padding: 24px; text-align: center; }
  img { width: 100%; height: auto; border-radius: 16px; }
  h1 { font-family: Georgia, serif; font-size: 24px; margin: 20px 0 6px; }
  p { margin: 0 0 18px; color: #54563E; }
  a.btn { display: inline-block; padding: 12px 22px; border-radius: 12px; background: #33482C; color: #F7F2E7; text-decoration: none; font-weight: 600; }
  a.btn:focus-visible { outline: 3px solid #B5652E; outline-offset: 3px; }
  a.alt { display: block; margin-top: 14px; color: #54563E; }
</style>
</head>
<body>
<main>
<img src="/share/${index}.png" width="1200" height="630" alt="${t}" />
<h1>${t}</h1>
<p>${esc(label)}</p>
<a class="btn" href="${APP_STORE}">Stáhnout Hřiboradar</a>
<a class="alt" href="/">Víc o aplikaci</a>
</main>
</body>
</html>`;
}
