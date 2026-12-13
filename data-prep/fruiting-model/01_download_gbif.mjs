// Downloads Czech fungal occurrence records from GBIF's public search API
// (no account needed) for fitting the fruiting model (variant B).
//
// Only records that say something about a fruiting body on a given day:
// field observations and herbarium specimens with a full date and
// coordinates. Environmental DNA soil samples (MATERIAL_SAMPLE, ~80% of
// Czech fungal records in GBIF) are excluded: they don't tell us when
// mushrooms were fruiting.
//
// Output: raw/gbif_fungi_cz.jsonl, one compact record per line.
// Run: node data-prep/fruiting-model/01_download_gbif.mjs

import fs from "node:fs";
import path from "node:path";

const OUT_DIR = path.join(path.dirname(new URL(import.meta.url).pathname), "raw");
const OUT = path.join(OUT_DIR, "gbif_fungi_cz.jsonl");
const API = "https://api.gbif.org/v1/occurrence/search";
const PAGE = 300;
const YEARS = [2000, 2026];

fs.mkdirSync(OUT_DIR, { recursive: true });
const out = fs.createWriteStream(OUT);

async function get(params) {
  const u = new URL(API);
  for (const [k, v] of Object.entries(params)) u.searchParams.append(k, String(v));
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(30000) });
      if (r.ok) return r.json();
    } catch {}
    await new Promise((res) => setTimeout(res, 1000 * (attempt + 1)));
  }
  throw new Error("GBIF request failed: " + u);
}

let total = 0;
for (let year = YEARS[0]; year <= YEARS[1]; year++) {
  for (const basis of ["HUMAN_OBSERVATION", "PRESERVED_SPECIMEN"]) {
    let offset = 0;
    for (;;) {
      const d = await get({
        country: "CZ", taxonKey: 5, year, basisOfRecord: basis,
        hasCoordinate: true, hasGeospatialIssue: false, limit: PAGE, offset,
      });
      for (const o of d.results) {
        if (!o.year || !o.month || !o.day) continue; // need the exact day
        out.write(JSON.stringify({
          key: o.key, basis,
          lat: o.decimalLatitude, lon: o.decimalLongitude,
          unc: o.coordinateUncertaintyInMeters ?? null,
          date: `${o.year}-${String(o.month).padStart(2, "0")}-${String(o.day).padStart(2, "0")}`,
          classKey: o.classKey ?? null, orderKey: o.orderKey ?? null, order: o.order ?? null,
          familyKey: o.familyKey ?? null, speciesKey: o.speciesKey ?? null, species: o.species ?? null,
          dataset: o.datasetKey,
        }) + "\n");
        total++;
      }
      offset += PAGE;
      if (d.endOfRecords || offset >= d.count || offset >= 100000) break;
    }
    console.log(`${year} ${basis}: done, total so far ${total}`);
  }
}
out.end();
console.log("DONE", total, "records ->", OUT);
