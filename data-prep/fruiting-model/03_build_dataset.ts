// Turns the raw GBIF finds into the fitting dataset: one row per find of an
// app species, with its 0.5° weather cell, elevation (for the temperature
// lapse correction) and the habitat factor every species would get at that
// spot (lib/terrain.ts, the same lookup the app uses).
//
// Run: npx tsx data-prep/fruiting-model/03_build_dataset.ts

import fs from "node:fs";
import path from "node:path";
import { fetchTerrain, terrainMatchFactor } from "../../lib/terrain";
import speciesFile from "../../api/data/species.json";
import phen from "../../api/data/gbif_phenology_raw.json";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const RAW = path.join(HERE, "raw");
const CELL = 0.5;
const LAST_ARCHIVE_DAY = "2026-12-03";

type Sp = { id: string; name_latin: string; host_trees: string[]; outside_forest?: number };
const species: Sp[] = Array.isArray(speciesFile) ? (speciesFile as Sp[]) : (speciesFile as { species: Sp[] }).species;
const keyToId = new Map<number, string>();
for (const s of species) {
  const k = (phen as Record<string, { gbif_key: number }>)[s.name_latin]?.gbif_key;
  if (k) keyToId.set(k, s.id);
}

// Finds GBIF files under a different name than species.json's: synonyms,
// and for václavka the whole Armillaria complex that pickers call
// "václavka" (A. mellea, ostoyae, gallica, borealis fruit alike).
const EXTRA_NAMES: Record<string, string[]> = {
  "holubinka-nazelenala": ["Russula virescens"],
  "kremenac-osikovy": ["Leccinum aurantiacum", "Leccinum rufum", "Leccinum albostipitatum"],
  "smrz-obecny": ["Morchella esculenta", "Morchella vulgaris"],
  "vaclavka-obecna": ["Armillaria mellea", "Armillaria ostoyae", "Armillaria gallica", "Armillaria borealis"],
  "ciruvka-fialova": ["Lepista nuda", "Collybia nuda", "Clitocybe nuda"],
  "penizovka-sametonoha": ["Flammulina velutipes"],
  "hliva-ustricna": ["Pleurotus ostreatus"],
};
const nameToId = new Map<string, string>();
for (const [id, names] of Object.entries(EXTRA_NAMES)) for (const n of names) nameToId.set(n, id);
const spOf = (r: Raw) =>
  (r.speciesKey != null ? keyToId.get(r.speciesKey) : undefined) ?? (r.species ? nameToId.get(r.species) : undefined);

interface Raw { key: number; basis: string; lat: number; lon: number; unc: number | null; date: string; speciesKey: number | null; species: string | null; dataset: string }
const rows: Raw[] = fs
  .readFileSync(path.join(RAW, "gbif_fungi_cz.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));

// Same species, same day, same ~1 km spot = one find (duplicate herbarium
// sheets, re-uploads across datasets).
const seen = new Set<string>();
const finds = rows.filter((r) => {
  const sp = spOf(r);
  if (!sp) return false;
  if (r.unc != null && r.unc > 5000) return false;
  if (r.date < "2000-01-01" || r.date > LAST_ARCHIVE_DAY) return false;
  const k = `${sp}|${r.date}|${r.lat.toFixed(2)}|${r.lon.toFixed(2)}`;
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
});
console.log(`${finds.length} finds of app species after de-duplication`);

async function main() {
// Elevation of each find (Open-Meteo elevation API, 90 m DEM), cached.
const elevFile = path.join(RAW, "elevations.json");
const elev: Record<string, number> = fs.existsSync(elevFile) ? JSON.parse(fs.readFileSync(elevFile, "utf8")) : {};
const ek = (r: Raw) => `${r.lat.toFixed(4)},${r.lon.toFixed(4)}`;
const missing = [...new Set(finds.map(ek).filter((k) => elev[k] == null))];
for (let i = 0; i < missing.length; i += 100) {
  const batch = missing.slice(i, i + 100);
  const u = new URL("https://api.open-meteo.com/v1/elevation");
  u.searchParams.set("latitude", batch.map((k) => k.split(",")[0]).join(","));
  u.searchParams.set("longitude", batch.map((k) => k.split(",")[1]).join(","));
  // Each coordinate counts against Open-Meteo's per-minute cap: on a 429,
  // wait out the minute and retry; progress is saved after every batch.
  let r = await fetch(u);
  while (r.status === 429) {
    await new Promise((res) => setTimeout(res, 65000));
    r = await fetch(u);
  }
  if (!r.ok) throw new Error("elevation API " + r.status);
  const d = (await r.json()) as { elevation: number[] };
  batch.forEach((k, j) => (elev[k] = d.elevation[j]));
  fs.writeFileSync(elevFile, JSON.stringify(elev));
  await new Promise((res) => setTimeout(res, 2000));
}
fs.writeFileSync(elevFile, JSON.stringify(elev));

const out = [];
for (const r of finds) {
  const terrain = await fetchTerrain(r.lat, r.lon);
  const hab: Record<string, number> = {};
  for (const s of species) hab[s.id] = Math.round(terrainMatchFactor(s.host_trees, terrain, s.outside_forest ?? 0) * 1000) / 1000;
  const cellLat = Math.floor(r.lat / CELL) * CELL + CELL / 2;
  const cellLon = Math.floor(r.lon / CELL) * CELL + CELL / 2;
  out.push({
    sp: spOf(r)!,
    date: r.date,
    lat: r.lat,
    lon: r.lon,
    basis: r.basis,
    cell: `${cellLat.toFixed(3)}_${cellLon.toFixed(3)}`,
    elev: elev[ek(r)],
    urban: terrain.isUrban,
    forest: terrain.hasForestNearby,
    hab,
  });
}
fs.writeFileSync(path.join(HERE, "dataset.json"), JSON.stringify(out));
const by = new Map<string, number>();
for (const o of out) by.set(o.sp, (by.get(o.sp) ?? 0) + 1);
console.log([...by].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", "));
console.log("no forest nearby:", out.filter((o) => !o.forest).length, " urban:", out.filter((o) => o.urban).length);
}

main();
