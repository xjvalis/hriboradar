// Historical daily weather (Open-Meteo archive, ERA5-based reanalysis) for
// every 0.5° cell and year that holds a find of one of the app's species
// (from dataset.json, so run 03_build_dataset.ts first).
// Each cell-year covers Feb 1 - Dec 31: the fruiting season plus the
// 35-day look-back the model needs before its first day.
//
// 0.5° (about 55 x 35 km) rather than the reanalysis' own ~0.1-0.25°: it
// halves the request budget, and the regional signal the model needs (when
// it rained, when it froze) is the same across a cell. Temperature differs
// with elevation inside a cell; 03_build_dataset corrects it per find with
// a lapse rate.
//
// Open-Meteo's free tier counts a long request as several calls (about one
// per two weeks of data per 10 variables), capped at 5,000 an hour and
// 10,000 a day, so this throttles itself and resumes where it stopped:
// finished cell-years are kept in raw/weather/<cell>_<year>.json.
//
// Run: node data-prep/fruiting-model/02_download_weather.mjs [--dry-run]

import fs from "node:fs";
import path from "node:path";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.join(HERE, "../..");
const RAW = path.join(HERE, "raw");
const OUT_DIR = path.join(RAW, "weather");
const CELL = 0.5;
const VARS = [
  "precipitation_sum",
  "temperature_2m_mean",
  "temperature_2m_min",
  "et0_fao_evapotranspiration",
  "soil_moisture_0_to_7cm_mean",
];
const LAST_ARCHIVE_DAY = "2026-12-03"; // the archive trails today by ~5 days
const CALLS_PER_HOUR = 4000; // stay under the 5,000 hourly cap
const CALLS_PER_MINUTE = 400; // and under the 600-a-minute cap

export const cellId = (c) => `${c.lat.toFixed(3)}_${c.lon.toFixed(3)}`;

// Cell-years come from 03_build_dataset's output (run that first).
const want = new Map(); // "cell|year" -> {cell, year}
for (const f of JSON.parse(fs.readFileSync(path.join(HERE, "dataset.json"), "utf8"))) {
  const [lat, lon] = f.cell.split("_").map(Number);
  const year = Number(f.date.slice(0, 4));
  want.set(`${f.cell}|${year}`, { cell: { lat, lon }, year });
}

const jobs = [...want.values()].sort((a, b) => a.year - b.year || cellId(a.cell).localeCompare(cellId(b.cell)));
const dayCount = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const span = (year) => {
  const end = `${year}-12-31` > LAST_ARCHIVE_DAY ? LAST_ARCHIVE_DAY : `${year}-12-31`;
  return [`${year}-02-01`, end];
};
const weight = (year) => Math.max(1, (dayCount(...span(year)) / 14) * (VARS.length / 10));
const todo = jobs.filter((j) => !fs.existsSync(path.join(OUT_DIR, `${cellId(j.cell)}_${j.year}.json`)));
const totalWeight = todo.reduce((s, j) => s + weight(j.year), 0);
console.log(`${jobs.length} cell-years, ${todo.length} to fetch, ~${Math.round(totalWeight)} Open-Meteo calls`);
if (process.argv.includes("--dry-run")) process.exit(0);

fs.mkdirSync(OUT_DIR, { recursive: true });
let usedThisHour = 0;
let hourStart = Date.now();
let done = 0;
for (const j of todo) {
  const w = weight(j.year);
  if (usedThisHour + w > CALLS_PER_HOUR) {
    const wait = 3600e3 - (Date.now() - hourStart) + 5000;
    console.log(`hourly budget used, waiting ${Math.round(wait / 60000)} min`);
    await new Promise((r) => setTimeout(r, Math.max(0, wait)));
    usedThisHour = 0;
    hourStart = Date.now();
  }
  const [start, end] = span(j.year);
  const u = new URL("https://archive-api.open-meteo.com/v1/archive");
  u.searchParams.set("latitude", j.cell.lat);
  u.searchParams.set("longitude", j.cell.lon);
  u.searchParams.set("start_date", start);
  u.searchParams.set("end_date", end);
  u.searchParams.set("daily", VARS.join(","));
  u.searchParams.set("timezone", "Europe/Prague");
  let data = null;
  for (let attempt = 0; attempt < 6 && !data; attempt++) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(60000) });
      if (r.status === 429) {
        console.log("429 rate limited, waiting 10 min");
        await new Promise((res) => setTimeout(res, 600e3));
        continue;
      }
      if (r.ok) data = await r.json();
    } catch {}
    if (!data) await new Promise((res) => setTimeout(res, 3000 * (attempt + 1)));
  }
  if (!data) {
    console.log("failed", cellId(j.cell), j.year);
    continue;
  }
  fs.writeFileSync(
    path.join(OUT_DIR, `${cellId(j.cell)}_${j.year}.json`),
    JSON.stringify({ cell: j.cell, year: j.year, elevation: data.elevation, daily: data.daily })
  );
  usedThisHour += w;
  if (++done % 50 === 0) console.log(`${done}/${todo.length}`);
  // Pace each request by its weight so a minute never exceeds the cap.
  await new Promise((r) => setTimeout(r, (w / CALLS_PER_MINUTE) * 60000));
}
console.log("DONE", done, "of", todo.length);
