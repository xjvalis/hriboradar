import { describe, expect, it } from "vitest";
import { indexFromParts, locationIndex, scoreSpeciesDay, weatherPotential, MODEL_VERSION, type Species } from "./scoring";
import type { DayWeather } from "./weather";
import type { TerrainInfo } from "./terrain";

// Golden-snapshot guard against the exact failure mode a 2026-09-01 review
// flagged: api/feedback.ts recomputes a historical prediction from scratch
// with whatever scoring.ts is live *right now*, not a value captured at
// forecast time - which only stays honest if MODEL_VERSION is bumped every
// single time the formula's math changes. Nothing enforces that by hand.
// This test runs scoreSpeciesDay on fixed synthetic inputs (never real
// species.json/live weather - those can change for unrelated reasons) and
// snapshots the result. If a formula change shifts these numbers, this
// test fails - the fix is to bump MODEL_VERSION *and* run `npx vitest -u`
// to accept the new snapshot in the same commit, not to just silence it.
// A snapshot updated without a version bump is a bug, not a chore.

const SPECIES: Species = {
  id: "test-species",
  name_cz: "Testovací hříbek",
  name_latin: "Testus fixturus",
  group: "mykorhizní",
  host_trees: ["smrk", "borovice"],
  habitat: "test",
  soil: "test",
  moisture_need: "střední",
  temp_range_c: [12, 20],
  days_after_rain: [3, 8],
  min_rain_mm: 5,
  season_months: [8, 9, 10],
  season_peak_months: [9],
  gbif_occurrence_count_cz: 1000,
  edibility: "jedlá",
  model_confidence: "vysoká",
  confidence_note: "",
};

const TERRAIN_MATCH: TerrainInfo = {
  hasForestNearby: true,
  dominantType: "jehličnatý",
  treeGenera: ["smrk"],
  polygonsFound: 1,
  isUrban: false,
  source: "osm-grid",
};

const TERRAIN_UNKNOWN: TerrainInfo = {
  hasForestNearby: true,
  dominantType: null,
  treeGenera: [],
  polygonsFound: 1,
  isUrban: false,
  source: "osm-grid",
};

const TERRAIN_URBAN: TerrainInfo = { ...TERRAIN_MATCH, isUrban: true };

// 10 days: a dry spell, then a moderate rain event 4 days before "today"
// (index 9), so rain_timing sits mid-window and the antecedent/soil
// factors both have real (non-zero, non-maxed) values to snapshot.
function buildDays(): DayWeather[] {
  const days: DayWeather[] = [];
  for (let i = 0; i < 10; i++) {
    // Built directly as a UTC date string, not new Date(y,m,d).toISOString()
    // - that constructs the date at LOCAL midnight and converts to UTC,
    // which silently shifts the calendar day backwards for anyone west of
    // UTC (found 2026-09-10: passed on a CEST dev machine, failed in CI's
    // UTC runner with an off-by-one "date" field in the snapshot - the
    // actual scored values were identical, only this string differed).
    const date = `2026-09-${String(i + 1).padStart(2, "0")}`;
    const isRainDay = i === 5;
    days.push({
      date,
      precipMm: isRainDay ? 12 : 0,
      tempAvgC: 16,
      soilMoisturePct: isRainDay ? 22 : 14 + i * 0.3,
      antecedentWaterMm: isRainDay ? 9 : 2 + i * 0.5,
      isForecast: false,
    });
  }
  return days;
}

describe("scoreSpeciesDay (golden snapshot)", () => {
  it("matches the exact-genus-match, non-urban case", () => {
    const days = buildDays();
    const result = scoreSpeciesDay(days, 9, SPECIES, TERRAIN_MATCH);
    expect(result).toMatchSnapshot();
  });

  it("matches the unknown-forest-type case", () => {
    const days = buildDays();
    const result = scoreSpeciesDay(days, 9, SPECIES, TERRAIN_UNKNOWN);
    expect(result).toMatchSnapshot();
  });

  it("matches the urban-penalty case", () => {
    const days = buildDays();
    const result = scoreSpeciesDay(days, 9, SPECIES, TERRAIN_URBAN);
    expect(result).toMatchSnapshot();
  });

  it("matches the weather-only potential used by the map grid", () => {
    const days = buildDays();
    const result = weatherPotential(days, 9, SPECIES);
    expect(result).toMatchSnapshot();
  });

  it("never shows 100% - a near-textbook-perfect day still stays under the display ceiling", () => {
    // Peak season month, temp dead center of the ideal range, rain
    // landing exactly mid-window, and a huge recent storm - about as
    // favorable as real inputs get. Explicit product decision
    // (2026-09-02): no forecast should visibly claim certainty, so this
    // must land under 100 regardless of how good conditions are.
    const days: DayWeather[] = [];
    for (let i = 0; i < 10; i++) {
      // Built directly as a UTC date string, not new Date(y,m,d).toISOString()
    // - that constructs the date at LOCAL midnight and converts to UTC,
    // which silently shifts the calendar day backwards for anyone west of
    // UTC (found 2026-09-10: passed on a CEST dev machine, failed in CI's
    // UTC runner with an off-by-one "date" field in the snapshot - the
    // actual scored values were identical, only this string differed).
    const date = `2026-09-${String(i + 1).padStart(2, "0")}`;
      days.push({
        date,
        precipMm: i === 5 ? 45 : 0,
        tempAvgC: 16, // exact center of temp_range_c [12, 20]
        soilMoisturePct: 30,
        antecedentWaterMm: 25,
        isForecast: false,
      });
    }
    const result = scoreSpeciesDay(days, 9, SPECIES, TERRAIN_MATCH);
    expect(result.probability_pct).toBeLessThan(100);
    expect(result.probability_pct).toBeLessThanOrEqual(95);
    expect(weatherPotential(days, 9, SPECIES)).toBeLessThanOrEqual(95);
  });

  it("handles a season spanning New Year and per-species frost tolerance", () => {
    // Penízovka/hlíva-style winter species: season Oct-Mar, peak Dec-Jan.
    const WINTER: Species = {
      ...SPECIES,
      host_trees: [],
      temp_range_c: [0, 10],
      season_months: [10, 11, 12, 1, 2, 3],
      season_peak_months: [12, 1],
    };
    const day = (date: string, tempMinC = 2): DayWeather => ({
      date, precipMm: 0, tempAvgC: 4, tempMinC, soilMoisturePct: 20, antecedentWaterMm: 10, isForecast: false,
    });
    const season = (date: string, sp = WINTER) => scoreSpeciesDay([day(date)], 0, sp, TERRAIN_MATCH).factors.season;
    expect(season("2026-01-10")).toBe(1);
    expect(season("2026-12-20")).toBe(1);
    expect(season("2026-07-15")).toBeLessThan(0.05);
    expect(season("2026-03-01")).toBeGreaterThan(season("2026-04-15"));
    // Dec 31 -> Jan 1 is one day, not a jump across the calendar.
    expect(Math.abs(season("2026-12-31") - season("2026-01-01"))).toBeLessThan(0.01);

    const hardFrost = [day("2026-12-09", -8), day("2026-12-10", -1)];
    const frost = (sp: Species) => scoreSpeciesDay(hardFrost, 1, sp, TERRAIN_MATCH).factors.frost;
    expect(frost(WINTER)).toBeLessThan(0.3);
    expect(frost({ ...WINTER, frost_tolerance: 0.9 })).toBeGreaterThan(0.9);
  });

  it("season factor changes smoothly across a month boundary, not in a single-day cliff", () => {
    // User feedback 2026-09-16: the old 3-bucket seasonFactor(month) jumped
    // straight from 0.05 (out of season_months) to 0.6 (in season_months)
    // the instant the calendar crossed into a new month - real mycelium
    // doesn't know what day it is. SPECIES here has season_months=[8,9,10],
    // so Aug 31 and Sep 1 are one calendar day apart but used to differ by
    // 12x in this factor alone. Build two adjacent-day fixtures (otherwise
    // identical weather) straddling that exact boundary and assert the
    // season factor's day-over-day change is now small, not a cliff.
    const dayBefore: DayWeather = {
      date: "2026-08-31",
      precipMm: 0,
      tempAvgC: 16,
      soilMoisturePct: 20,
      antecedentWaterMm: 10,
      isForecast: false,
    };
    const dayAfter: DayWeather = {
      date: "2026-09-01",
      precipMm: 0,
      tempAvgC: 16,
      soilMoisturePct: 20,
      antecedentWaterMm: 10,
      isForecast: false,
    };
    const before = scoreSpeciesDay([dayBefore], 0, SPECIES, TERRAIN_MATCH);
    const after = scoreSpeciesDay([dayAfter], 0, SPECIES, TERRAIN_MATCH);
    const seasonBefore = before.factors.season;
    const seasonAfter = after.factors.season;
    expect(Math.abs(seasonAfter - seasonBefore)).toBeLessThan(0.1);
    // And the smooth curve should still clearly favor the peak month over
    // a species' genuine off-season, not just be flat everywhere.
    const deepOffSeason = scoreSpeciesDay(
      [{ date: "2026-02-01", precipMm: 0, tempAvgC: 16, soilMoisturePct: 20, antecedentWaterMm: 10, isForecast: false }],
      0,
      SPECIES,
      TERRAIN_MATCH
    );
    expect(deepOffSeason.factors.season).toBeLessThan(seasonBefore);
  });

  it("a frozen week stops fruiting even when the soil is wet", () => {
    // The 1.x bug (found 2026-12-10): temperature/rain/moisture were
    // averaged, so a December day with temp factor 0 and wet soil still
    // scored ~50% of ideal. Conditions are limiting now - frost alone ends it.
    const frozen: DayWeather[] = buildDays().map((d) => ({
      ...d,
      tempAvgC: 0,
      tempMinC: -4,
      precipMm: 10,
      soilMoisturePct: 35,
      antecedentWaterMm: 30,
    }));
    const r = scoreSpeciesDay(frozen, 9, SPECIES, TERRAIN_MATCH);
    expect(r.factors.temp).toBeLessThan(0.05);
    expect(r.probability_pct).toBeLessThanOrEqual(1);
  });

  it("habitat applies to species without host trees too", () => {
    // 1.x gave saprotrophs a flat 1.0 anywhere, which is why bedla, václavka
    // and čirůvka topped every list. Outside forest they now get only their
    // own outside_forest factor.
    const sapro: Species = { ...SPECIES, host_trees: [], outside_forest: 0.4 };
    const noForest: TerrainInfo = { ...TERRAIN_UNKNOWN, hasForestNearby: false, polygonsFound: 0 };
    const inForest = scoreSpeciesDay(buildDays(), 9, sapro, TERRAIN_UNKNOWN);
    const outside = scoreSpeciesDay(buildDays(), 9, sapro, noForest);
    expect(inForest.factors.terrain).toBe(1);
    expect(outside.factors.terrain).toBe(0.4);
    expect(outside.probability_pct).toBeLessThan(inForest.probability_pct);
  });

  it("an unknown forest is judged by how likely the host tree grows there", () => {
    // 1.x: flat 0.5 for every mycorrhizal species. A spruce associate is
    // near-certain to find a host in an unknown Czech forest, an aspen one isn't.
    const spruce = scoreSpeciesDay(buildDays(), 9, { ...SPECIES, host_trees: ["smrk"] }, TERRAIN_UNKNOWN);
    const aspen = scoreSpeciesDay(buildDays(), 9, { ...SPECIES, host_trees: ["topol osika"] }, TERRAIN_UNKNOWN);
    expect(spruce.factors.terrain).toBeGreaterThan(0.6);
    expect(aspen.factors.terrain).toBeLessThan(0.4);
  });

  it("a rare species reads lower than a common one on the same day, but weather still decides", () => {
    const rare: Species = { ...SPECIES, gbif_occurrence_count_cz: 30 };
    const common: Species = { ...SPECIES, gbif_occurrence_count_cz: 600 };
    const good = buildDays();
    const bad = good.map((d) => ({ ...d, precipMm: 0, soilMoisturePct: 2, antecedentWaterMm: -20 }));
    const rareGood = scoreSpeciesDay(good, 9, rare, TERRAIN_MATCH);
    const commonGood = scoreSpeciesDay(good, 9, common, TERRAIN_MATCH);
    const commonBad = scoreSpeciesDay(bad, 9, common, TERRAIN_MATCH);
    expect(rareGood.probability_pct).toBeLessThan(commonGood.probability_pct);
    expect(rareGood.probability_pct).toBeGreaterThan(commonBad.probability_pct);
  });

  it("the index ignores species that cannot grow at this place", () => {
    // A species with zero habitat carries zero weight - no special-case cap
    // on saprotrophs needed any more.
    expect(
      indexFromParts([
        { abundance: 1, habitat: 1, fruiting: 0.6 },
        { abundance: 1, habitat: 0, fruiting: 0 },
      ])
    ).toBe(60);
    expect(indexFromParts([{ abundance: 1, habitat: 1, fruiting: 0.6 }], 0.15)).toBe(9);
    expect(locationIndex(buildDays(), 9, [SPECIES], TERRAIN_MATCH)).toBe(weatherPotential(buildDays(), 9, SPECIES));
  });

  it("stays pinned to the version this snapshot was written under", () => {
    // If this fails, the formula changed AND the version was bumped, which
    // is correct - update this literal alongside deleting the stale
    // snapshot file (not just `vitest -u`), so the version bump is visible
    // in the diff instead of buried in a regenerated snapshot.
    expect(MODEL_VERSION).toBe("2.1.0");
  });
});
