import type { DayWeather } from "./weather";
import { daysSinceRain } from "./weather";
import { terrainMatchFactor, type TerrainInfo } from "./terrain";
import speciesData from "../api/data/species.json";

// Stamped on every feedback row and calibration-stats bucket (see
// api/feedback.ts, api/cron/recalibrate.ts) so a change to the scoring
// formula starts its own calibration cohort instead of silently mixing with
// data the old formula produced. Bump this whenever the math below changes
// in a way that shifts probabilities, including a species.json correction.
//
// 2.0.0 (2026-12-10): structural rework, see "The model" below. The 1.x
// line averaged temperature, rain and moisture, so a frozen December day
// with wet soil still scored ~50% of ideal, and never applied a habitat
// penalty to saprotrophs, so bedla/václavka/čirůvka topped every list.
// 2.1.0 (2026-12-10): DEFAULT_FRUITING_PARAMS fitted on GBIF finds;
// winter species penízovka and hlíva, with seasons spanning New Year and
// per-species frost_tolerance.
export const MODEL_VERSION = "2.1.0";

/*
 * The model
 * =========
 * The chance of finding species s at place x on day t is the product of
 * three independent questions:
 *
 *   P(s, x, t) = abundance(s) × habitat(s, x) × fruiting(s, t)
 *
 * - abundance: how common the species is at all, relative to the commonest
 *   one we track. A perfect day for a rare species is still a rare find.
 * - habitat:   does the species' habitat exist here (lib/terrain.ts's
 *   terrainMatchFactor), times the built-up-area penalty.
 * - fruiting:  is the mycelium producing mushrooms right now. Each
 *   condition is LIMITING, not compensating: frost, the wrong month, no
 *   trigger rain or dry soil each stop fruiting on their own, so they are
 *   multiplied, never averaged. (The 1.x weighted average let wet soil buy
 *   back a frost - the core reason forecasts stayed high out of season.)
 *
 *   fruiting = season × thermal × frost × trigger × moisture
 *
 * The houbový index (locationIndex) is the abundance- and habitat-weighted
 * mean of fruiting across species: "how good are conditions for the
 * mushrooms that actually live here". One definition, used by Domů,
 * Předpověď, the map and the watchdog.
 *
 * All thresholds are literature-informed estimates, not fitted values -
 * the fitted model (variant B) replaces them with ones estimated from real
 * finds paired with historical weather.
 */

export interface Species {
  id: string;
  name_cz: string;
  name_latin: string;
  group: string;
  host_trees: string[];
  // Habitat factor outside forest for species without host trees
  // (lib/terrain.ts). Absent = 0.
  outside_forest?: number;
  habitat: string;
  soil: string;
  moisture_need: "vysoká" | "střední" | string;
  temp_range_c: number[];
  days_after_rain: number[];
  min_rain_mm: number;
  season_months: number[];
  season_peak_months: number[];
  gbif_occurrence_count_cz: number;
  edibility: string;
  model_confidence: "vysoká" | "střední" | "nízká" | string;
  confidence_note: string;
  // 0-1, how much of the frost penalty the species shrugs off. Winter
  // wood fungi (penízovka, hlíva) freeze and keep growing after a thaw.
  // Absent = 0.
  frost_tolerance?: number;
}

export interface DayScore {
  date: string;
  probability_pct: number;
  factors: {
    season: number;
    temp: number;
    frost: number;
    rain_timing: number;
    moisture: number;
    fruiting: number;
    terrain: number;
    urban: number;
    prevalence: number;
    days_since_rain: number | null;
  };
}

// A built-up area drags every species down, saprotrophs included. Not a
// hard zero: a park can sit inside a landuse=residential polygon the 250m
// grid doesn't resolve.
const URBAN_PENALTY = 0.15;

// No user-facing number claims certainty (product decision 2026-09-02).
const MAX_DISPLAY_PCT = 95;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

// ---------------------------------------------------------------------------
// Abundance
// ---------------------------------------------------------------------------

// Relative to the commonest tracked species, from GBIF's Czech occurrence
// counts. Square root, not linear: GBIF counts measure what people
// photograph and upload as much as what grows, so the raw ~25x spread
// (28 to 654) is taken only half-way in log space. Floor so no species
// disappears entirely.
const MAX_OCCURRENCE = Math.max(
  ...(speciesData.species as { gbif_occurrence_count_cz: number }[]).map((s) => s.gbif_occurrence_count_cz)
);
const MIN_ABUNDANCE = 0.1;

export function abundanceFactor(species: Pick<Species, "gbif_occurrence_count_cz">): number {
  const n = species.gbif_occurrence_count_cz;
  if (!(n > 0) || !(MAX_OCCURRENCE > 0)) return MIN_ABUNDANCE;
  return clamp(Math.sqrt(n / MAX_OCCURRENCE), MIN_ABUNDANCE, 1);
}

// ---------------------------------------------------------------------------
// Fruiting parameters
// ---------------------------------------------------------------------------

// The shared (not per-species) constants of the fruiting model, in one
// object so data-prep/fruiting-model can fit them against real finds using
// exactly this code. Per-species parameters live in species.json.
export interface FruitingParams {
  seasonTailMonths: number; // descent past season_months' edge
  seasonResidual: number; // off-season floor
  thermalWindowDays: number; // days averaged for temperature
  thermalEdge: number; // factor at the edge of temp_range_c
  thermalFalloffC: number; // °C beyond the range to reach zero
  frostMemoryDays: number; // days a frost keeps suppressing fruiting
  frostLight: number; // factor after a light frost (0 to -2 °C)
  frostHard: number; // factor after a moderate frost (-2 to -5 °C)
  triggerTailDays: number; // days past days_after_rain that still count
  triggerTailMinWeight: number; // weight of the oldest of those days
  moistureAntecedentWeight: number; // vs. same-day soil moisture
}

// Timing constants fitted against 2,677 dated GBIF finds in Czechia
// (2000-2024 train, 2025-2026 held out) by data-prep/fruiting-model/04_fit.ts.
// On the held-out seasons day-AUC rose 0.828 -> 0.846 and top-1 species
// accuracy 27.3% -> 28.9% over the hand-set 2.0.0 values. The frost
// constants are kept hand-set: the data barely constrains them (finds right
// after a frost are rare either way) and the fit is no better without them.
export const DEFAULT_FRUITING_PARAMS: FruitingParams = {
  // Seasons end close to season_months' edge (hand-set was 0.75).
  seasonTailMonths: 0.1,
  seasonResidual: 0.036,
  // Fruiting tracks the past two weeks' temperature, and tolerates a wider
  // margin outside temp_range_c than the hand-set 5 °C.
  thermalWindowDays: 13,
  thermalEdge: 0.57,
  thermalFalloffC: 11.8,
  // Frost damages fruiting bodies and halts new ones; the effect fades
  // over a few frost-free days. <= -5 °C stops fruiting outright.
  frostMemoryDays: 5,
  frostLight: 0.6,
  frostHard: 0.25,
  // A flush keeps producing for about two weeks past days_after_rain.
  triggerTailDays: 15,
  triggerTailMinWeight: 0.14,
  moistureAntecedentWeight: 0.43,
};

// ---------------------------------------------------------------------------
// Fruiting: season
// ---------------------------------------------------------------------------

// Continuous month position (Sept 16 -> ~9.5), so the season curve has no
// day-to-day cliff at month boundaries.
function monthPosition(dateStr: string): number {
  const [year, month, day] = dateStr.split("-").map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  return month + (day - 1) / daysInMonth;
}

// 1.0 across season_peak_months, then a raised-cosine descent over the
// shoulder to season_months' edge plus seasonTailMonths. Seasons may span
// New Year (penízovka, hlíva: October-March).
// Month numbers re-based so a season spanning New Year (Oct-Mar) reads
// as one contiguous run: months after the largest gap in the list come
// first, and anything numerically before them gets +12.
function unwrapMonths(months: number[]): number[] {
  const sorted = [...new Set(months)].sort((a, b) => a - b);
  if (sorted.length <= 1 || sorted.length >= 12) return sorted;
  let start = sorted[0];
  let gap = sorted[0] + 12 - sorted[sorted.length - 1];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] > gap) {
      gap = sorted[i] - sorted[i - 1];
      start = sorted[i];
    }
  }
  return sorted.map((m) => (m < start ? m + 12 : m)).sort((a, b) => a - b);
}

function seasonFactor(dateStr: string, species: Species, p: FruitingParams): number {
  const season = unwrapMonths(species.season_months);
  // Peak months use the season's own origin so both live on one axis.
  const origin = season[0];
  const peak = species.season_peak_months.map((m) => (m < origin ? m + 12 : m));
  const peakStart = Math.min(...peak);
  const peakEnd = Math.max(...peak) + 1; // exclusive
  const seasonStart = season[0];
  const seasonEnd = season[season.length - 1] + 1; // exclusive

  const center = (peakStart + peakEnd) / 2;
  const peakHalfWidth = (peakEnd - peakStart) / 2;
  // Signed distance on the 12-month circle, in [-6, 6).
  const d = ((((monthPosition(dateStr) - center + 6) % 12) + 12) % 12) - 6;
  const dist = Math.abs(d);
  if (dist <= peakHalfWidth) return 1;

  const shoulder = Math.max(0, (d < 0 ? center - seasonStart : seasonEnd - center) - peakHalfWidth);
  const decaySpan = shoulder + p.seasonTailMonths;
  const t = Math.min(1, (dist - peakHalfWidth) / decaySpan);
  return p.seasonResidual + (1 - p.seasonResidual) * 0.5 * (1 + Math.cos(Math.PI * t));
}

// ---------------------------------------------------------------------------
// Fruiting: temperature
// ---------------------------------------------------------------------------

// A single warm day after a cold week doesn't start a flush, and one cold
// day mid-flush doesn't end it - hence a multi-day mean.
function recentMeanTemp(days: DayWeather[], dayIndex: number, windowDays: number): number {
  const from = Math.max(0, dayIndex - Math.round(windowDays) + 1);
  let sum = 0;
  for (let i = from; i <= dayIndex; i++) sum += days[i].tempAvgC;
  return sum / (dayIndex - from + 1);
}

function thermalFactor(meanTempC: number, [tmin, tmax]: number[], p: FruitingParams): number {
  const mid = (tmin + tmax) / 2;
  const halfRange = Math.max(0.5, (tmax - tmin) / 2);
  const d = Math.abs(meanTempC - mid);
  if (d <= halfRange) {
    return p.thermalEdge + (1 - p.thermalEdge) * 0.5 * (1 + Math.cos((Math.PI * d) / halfRange));
  }
  return p.thermalEdge * clamp(1 - (d - halfRange) / p.thermalFalloffC, 0, 1);
}

// ---------------------------------------------------------------------------
// Fruiting: frost
// ---------------------------------------------------------------------------

function dayMinTemp(day: DayWeather): number {
  // Rows cached before tempMinC existed: a typical Czech autumn diurnal
  // range puts the minimum ~4 °C under the daily mean.
  return day.tempMinC ?? day.tempAvgC - 4;
}

function frostSeverity(tminC: number, p: FruitingParams): number {
  if (tminC > 0) return 1;
  if (tminC > -2) return p.frostLight;
  if (tminC > -5) return p.frostHard;
  return 0;
}

function frostFactor(days: DayWeather[], dayIndex: number, p: FruitingParams): number {
  const memory = Math.max(1, Math.round(p.frostMemoryDays));
  let factor = 1;
  for (let age = 0; age < memory && dayIndex - age >= 0; age++) {
    const g = frostSeverity(dayMinTemp(days[dayIndex - age]), p);
    const recovered = g + (1 - g) * (age / memory);
    factor = Math.min(factor, recovered);
  }
  return factor;
}

// ---------------------------------------------------------------------------
// Fruiting: water
// ---------------------------------------------------------------------------

// Saturating response: `target` reads as targetFactor, more keeps helping
// with diminishing returns.
function saturating(x: number, target: number, targetFactor = 0.85): number {
  if (target <= 0) return x > 0 ? 1 : 0;
  const k = target / -Math.log(1 - targetFactor);
  return 1 - Math.exp(-Math.max(0, x) / k);
}

// Rain that fell inside the species' lag window (days_after_rain days ago)
// is what triggers today's fruiting. Rain from the last day or two hasn't
// had time to do anything yet, so it doesn't count here - it shows up in
// the following days' trigger instead. Replaces the old "days since the
// single most recent qualifying rain" signal, which read a drizzle today as
// "rain 0 days ago, too soon" even after a soaking week.
function triggerFactor(days: DayWeather[], dayIndex: number, species: Species, p: FruitingParams): number {
  const [dmin, dmax] = species.days_after_rain;
  let mm = 0;
  const tail = Math.max(0, Math.round(p.triggerTailDays));
  for (let k = dmin; k <= dmax + tail; k++) {
    const i = dayIndex - k;
    if (i < 0) break;
    const w = k <= dmax ? 1 : 1 - (1 - p.triggerTailMinWeight) * ((k - dmax) / Math.max(1, tail));
    mm += days[i].precipMm * w;
  }
  return saturating(mm, species.min_rain_mm);
}

// Sustained wetness: the 30-day decay-weighted net water balance
// (lib/weather.ts's antecedentWaterMm) blended with today's modelled soil
// moisture - two partly independent measures of the same thing.
function moistureFactor(day: DayWeather, need: string, p: FruitingParams): number {
  const idealMm = need === "vysoká" ? 16 : need === "střední" ? 11 : 8;
  const idealPct = need === "vysoká" ? 20 : need === "střední" ? 14 : 12;
  const antecedent = saturating(day.antecedentWaterMm, idealMm);
  const soil = saturating(day.soilMoisturePct, idealPct);
  const wA = clamp(p.moistureAntecedentWeight, 0, 1);
  return clamp(antecedent * wA + soil * (1 - wA), 0, 1);
}

// ---------------------------------------------------------------------------
// Combining
// ---------------------------------------------------------------------------

export interface FruitingFactors {
  season: number;
  thermal: number;
  frost: number;
  trigger: number;
  moisture: number;
  fruiting: number;
}

export function fruitingFactors(
  days: DayWeather[],
  dayIndex: number,
  species: Species,
  p: FruitingParams = DEFAULT_FRUITING_PARAMS
): FruitingFactors {
  const day = days[dayIndex];
  const season = seasonFactor(day.date, species, p);
  const thermal = thermalFactor(recentMeanTemp(days, dayIndex, p.thermalWindowDays), species.temp_range_c, p);
  const tolerance = clamp(species.frost_tolerance ?? 0, 0, 1);
  const frost = 1 - (1 - frostFactor(days, dayIndex, p)) * (1 - tolerance);
  const trigger = triggerFactor(days, dayIndex, species, p);
  const moisture = moistureFactor(day, species.moisture_need, p);
  const fruiting = season * thermal * frost * trigger * moisture;
  return { season, thermal, frost, trigger, moisture, fruiting };
}

/**
 * Fruiting potential (0-100) for one species/day: weather and calendar
 * only, no place, no abundance. What lib/grid.ts's sparse weather grid
 * stores per point; the map multiplies it by abundance and each forest
 * polygon's own habitat factor client-side.
 */
export function weatherPotential(days: DayWeather[], dayIndex: number, species: Species): number {
  return clamp(Math.round(fruitingFactors(days, dayIndex, species).fruiting * 100), 0, MAX_DISPLAY_PCT);
}

function habitatFactor(species: Species, terrain: TerrainInfo): number {
  return terrainMatchFactor(species.host_trees, terrain, species.outside_forest ?? 0);
}

/**
 * Chance of finding one species at one place on one day.
 * `terrain` is looked up once per location and passed in.
 */
export function scoreSpeciesDay(
  days: DayWeather[],
  dayIndex: number,
  species: Species,
  terrain: TerrainInfo
): DayScore {
  const f = fruitingFactors(days, dayIndex, species);
  const habitat = habitatFactor(species, terrain);
  const urban = terrain.isUrban ? URBAN_PENALTY : 1;
  const abundance = abundanceFactor(species);

  const probability = clamp(Math.round(abundance * habitat * urban * f.fruiting * 100), 0, MAX_DISPLAY_PCT);

  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    date: days[dayIndex].date,
    probability_pct: probability,
    factors: {
      season: r2(f.season),
      temp: r2(f.thermal),
      frost: r2(f.frost),
      rain_timing: r2(f.trigger),
      moisture: r2(f.moisture),
      fruiting: r2(f.fruiting),
      terrain: r2(habitat),
      urban,
      prevalence: r2(abundance),
      // Still reported for the UI's "N. den po dešti" line; no longer an
      // input to the score itself (see triggerFactor).
      days_since_rain: daysSinceRain(days, dayIndex, species.min_rain_mm),
    },
  };
}

// ---------------------------------------------------------------------------
// Houbový index
// ---------------------------------------------------------------------------

export interface IndexPart {
  abundance: number;
  habitat: number;
  fruiting: number; // 0-1
}

/**
 * Abundance- and habitat-weighted mean fruiting (0-100): how good the
 * conditions are for the mushrooms that live here. A species that can't
 * grow here carries no weight, so a place with only spruce isn't judged by
 * oak species and saprotrophs need no special-case cap. Times the urban
 * penalty: even good weather doesn't make a housing estate a forest.
 */
export function indexFromParts(parts: IndexPart[], urban = 1): number {
  let num = 0;
  let den = 0;
  for (const p of parts) {
    const w = p.abundance * p.habitat;
    num += w * p.fruiting;
    den += w;
  }
  if (den <= 0) return 0;
  return clamp(Math.round((num / den) * urban * 100), 0, MAX_DISPLAY_PCT);
}

export function locationIndex(days: DayWeather[], dayIndex: number, species: Species[], terrain: TerrainInfo): number {
  const parts = species.map((sp) => ({
    abundance: abundanceFactor(sp),
    habitat: habitatFactor(sp, terrain),
    fruiting: fruitingFactors(days, dayIndex, sp).fruiting,
  }));
  return indexFromParts(parts, terrain.isUrban ? URBAN_PENALTY : 1);
}

/**
 * The index from weather alone (habitat assumed present for every
 * species), for the sparse map grid's per-point `overall`. `fruitingPct`
 * maps species id to weatherPotential().
 */
export function weatherIndex(fruitingPct: Record<string, number>, species: Species[]): number {
  return indexFromParts(
    species.map((sp) => ({ abundance: abundanceFactor(sp), habitat: 1, fruiting: (fruitingPct[sp.id] ?? 0) / 100 }))
  );
}
