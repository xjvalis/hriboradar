// Fits the shared fruiting constants (lib/scoring.ts FruitingParams) and
// each species' relative abundance against real finds paired with the
// historical weather of the week(s) before them, using the app's own
// fruitingFactors() so what is fitted is exactly what runs.
//
// Two questions, two likelihoods, both free of observer effort:
//
//  "Which species" - given that somebody recorded one of our species at
//    this spot on this day, which one was it? P(s) ∝ w_s · habitat_s ·
//    fruiting_s(day). How often people go out cancels: it is the same
//    trip whichever species they found. This is the ranking the app shows.
//
//  "When" - given that species s was found in this cell this year, why on
//    this day and not another day of the season? P(day) ∝ fruiting_s(day)
//    · effort(day), effort = 1 + β on weekends. This is what tells frost,
//    rain lag and dryness apart from the calendar.
//
// Training: finds up to 2024. Test: 2025 and 2026, never seen in fitting.
//
// Run: npx tsx data-prep/fruiting-model/04_fit.ts

import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_FRUITING_PARAMS,
  fruitingFactors,
  abundanceFactor,
  type FruitingParams,
  type Species,
} from "../../lib/scoring";
import type { DayWeather } from "../../lib/weather";
import speciesFile from "../../api/data/species.json";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const WEATHER = path.join(HERE, "raw/weather");
const TEST_FROM_YEAR = 2025;
const LAPSE_C_PER_M = -0.0065;
const ANTECEDENT_DECAY = 0.97; // as lib/weather.ts
const ANTECEDENT_WINDOW_DAYS = 30;
const LOOKBACK_DAYS = 35; // first usable day of a cell-year file
const EPS = 1e-4; // fruiting floor inside logs: "very unlikely", not impossible

const species: Species[] = (Array.isArray(speciesFile) ? speciesFile : (speciesFile as { species: Species[] }).species) as Species[];
const S = species.length;
const spIndex = new Map(species.map((s, i) => [s.id, i]));

interface Find { sp: string; date: string; cell: string; elev: number; urban: boolean; hab: Record<string, number> }
const finds: Find[] = JSON.parse(fs.readFileSync(path.join(HERE, "dataset.json"), "utf8"));

// ---- weather ---------------------------------------------------------------

interface CellYear { elevation: number; daily: Record<string, (number | null)[]> & { time: string[] } }
const cellYears = new Map<string, CellYear>();
function cellYear(cell: string, year: number): CellYear | null {
  const k = `${cell}_${year}`;
  if (!cellYears.has(k)) {
    const f = path.join(WEATHER, `${k}.json`);
    cellYears.set(k, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null);
  }
  return cellYears.get(k)!;
}

function toDays(cy: CellYear, tempShiftC: number): DayWeather[] {
  const d = cy.daily;
  const n = d.time.length;
  const net = d.time.map((_, i) => (d.precipitation_sum[i] ?? 0) - (d.et0_fao_evapotranspiration[i] ?? 0));
  return d.time.map((date, i) => {
    let ant = 0;
    for (let j = 0; j <= ANTECEDENT_WINDOW_DAYS && i - j >= 0; j++) ant += net[i - j] * ANTECEDENT_DECAY ** j;
    return {
      date,
      precipMm: d.precipitation_sum[i] ?? 0,
      tempAvgC: (d.temperature_2m_mean[i] ?? 0) + tempShiftC,
      tempMinC: (d.temperature_2m_min[i] ?? 0) + tempShiftC,
      soilMoisturePct: (d.soil_moisture_0_to_7cm_mean[i] ?? 0) * 100,
      antecedentWaterMm: ant,
      isForecast: false,
    } as DayWeather;
  }).slice(0, n);
}

// One "case" per find with weather available. Temperature is shifted by
// the lapse rate to the find's own elevation, rounded to 100 m so cases
// can share a weather series.
interface Case { s: number; year: number; dayIndex: number; days: DayWeather[]; hab: number[]; weekend: boolean[] }
const seriesCache = new Map<string, DayWeather[]>();
const cases: Case[] = [];
let skipped = 0;
for (const f of finds) {
  const year = Number(f.date.slice(0, 4));
  const cy = cellYear(f.cell, year);
  if (!cy) { skipped++; continue; }
  const dz = Math.round((f.elev - cy.elevation) / 100) * 100;
  const key = `${f.cell}_${year}_${dz}`;
  if (!seriesCache.has(key)) seriesCache.set(key, toDays(cy, dz * LAPSE_C_PER_M));
  const days = seriesCache.get(key)!;
  const dayIndex = days.findIndex((d) => d.date === f.date);
  if (dayIndex < LOOKBACK_DAYS) { skipped++; continue; }
  cases.push({
    s: spIndex.get(f.sp)!,
    year,
    dayIndex,
    days,
    hab: species.map((sp) => f.hab[sp.id] ?? 0),
    weekend: days.map((d) => { const w = new Date(d.date + "T12:00:00Z").getUTCDay(); return w === 0 || w === 6; }),
  });
}
const train = cases.filter((c) => c.year < TEST_FROM_YEAR);
const test = cases.filter((c) => c.year >= TEST_FROM_YEAR);
console.log(`cases: ${cases.length} (train ${train.length}, test ${test.length}), skipped ${skipped} without weather`);

// ---- model -----------------------------------------------------------------

interface Model { p: FruitingParams; logW: number[]; weekendBoost: number }

// Fruiting of every species on every day of a series, computed once per
// (series, params) and shared by all cases on that series.
function fruitTable(days: DayWeather[], p: FruitingParams, cache: Map<DayWeather[], Float64Array[]>) {
  let t = cache.get(days);
  if (!t) {
    t = species.map((sp) => {
      const a = new Float64Array(days.length);
      for (let i = LOOKBACK_DAYS; i < days.length; i++) a[i] = fruitingFactors(days, i, sp, p).fruiting;
      return a;
    });
    cache.set(days, t);
  }
  return t;
}

// "Which species" log-likelihood of one case.
function llWhich(c: Case, ft: Float64Array[], logW: number[]) {
  let den = 0;
  let num = 0;
  for (let s = 0; s < S; s++) {
    const v = Math.exp(logW[s]) * Math.max(c.hab[s], 0.02) * (ft[s][c.dayIndex] + EPS);
    den += v;
    if (s === c.s) num = v;
  }
  return Math.log(num / den);
}

// "When" log-likelihood of one case.
function llWhen(c: Case, ft: Float64Array[], weekendBoost: number) {
  const f = ft[c.s];
  const e = (i: number) => (c.weekend[i] ? 1 + weekendBoost : 1);
  let den = 0;
  for (let i = LOOKBACK_DAYS; i < f.length; i++) den += (f[i] + EPS) * e(i);
  return Math.log(((f[c.dayIndex] + EPS) * e(c.dayIndex)) / den);
}

// Abundance weights for given fruiting tables: the conditional-logit MLE,
// by the standard minorisation-maximisation fixed point (a few rounds from
// a warm start are plenty).
function fitAbundance(cs: Case[], tables: Float64Array[][], logW: number[], rounds = 8) {
  const w = logW.map(Math.exp);
  const count = new Array(S).fill(0.5); // +0.5: keeps a species with no finds finite
  for (const c of cs) count[c.s]++;
  for (let r = 0; r < rounds; r++) {
    const exp = new Array(S).fill(0);
    cs.forEach((c, k) => {
      const ft = tables[k];
      let den = 0;
      const g = new Array(S);
      for (let s = 0; s < S; s++) { g[s] = Math.max(c.hab[s], 0.02) * (ft[s][c.dayIndex] + EPS); den += w[s] * g[s]; }
      for (let s = 0; s < S; s++) exp[s] += g[s] / den;
    });
    for (let s = 0; s < S; s++) w[s] = count[s] / exp[s];
    const m = Math.max(...w);
    for (let s = 0; s < S; s++) w[s] /= m;
  }
  return w.map(Math.log);
}

function evaluate(cs: Case[], m: Model) {
  const cache = new Map<DayWeather[], Float64Array[]>();
  let which = 0, when = 0, top1 = 0, top3 = 0, auc = 0;
  for (const c of cs) {
    const ft = fruitTable(c.days, m.p, cache);
    which += llWhich(c, ft, m.logW);
    when += llWhen(c, ft, m.weekendBoost);
    const scores = species.map((_, s) => Math.exp(m.logW[s]) * Math.max(c.hab[s], 0.02) * ft[s][c.dayIndex]);
    const rank = scores.filter((v) => v > scores[c.s]).length;
    if (rank === 0) top1++;
    if (rank < 3) top3++;
    // share of the season's days that rate below the find's own day
    const f = ft[c.s];
    let below = 0, n = 0;
    for (let i = LOOKBACK_DAYS; i < f.length; i++) { n++; if (f[i] < f[c.dayIndex]) below++; else if (f[i] === f[c.dayIndex]) below += 0.5; }
    auc += below / n;
  }
  const n = cs.length;
  return { which: which / n, when: when / n, top1: top1 / n, top3: top3 / n, auc: auc / n };
}

// ---- parameters to fit -----------------------------------------------------

// Each fitted constant maps an unbounded optimiser coordinate to its
// physically sensible range.
const SPEC: [keyof FruitingParams, number, number][] = [
  ["seasonTailMonths", 0.1, 2],
  ["seasonResidual", 0.001, 0.2],
  ["thermalWindowDays", 1, 14],
  ["thermalEdge", 0.2, 1],
  ["thermalFalloffC", 1, 12],
  ["frostMemoryDays", 1, 10],
  ["frostLight", 0, 1],
  ["frostHard", 0, 1],
  ["triggerTailDays", 0, 21],
  ["triggerTailMinWeight", 0, 1],
  ["moistureAntecedentWeight", 0, 1],
];
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const logit = (y: number) => Math.log(y / (1 - y));
function decode(x: number[]): { p: FruitingParams; weekendBoost: number } {
  const p = { ...DEFAULT_FRUITING_PARAMS };
  SPEC.forEach(([k, lo, hi], i) => ((p as Record<string, number>)[k] = lo + (hi - lo) * sig(x[i])));
  return { p, weekendBoost: 5 * sig(x[SPEC.length]) };
}
function encode(p: FruitingParams, weekendBoost: number): number[] {
  const clampU = (u: number) => Math.min(0.98, Math.max(0.02, u));
  return [...SPEC.map(([k, lo, hi]) => logit(clampU(((p[k] as number) - lo) / (hi - lo)))), logit(clampU(weekendBoost / 5))];
}

let logW = species.map((s) => Math.log(abundanceFactor(s)));
function objective(x: number[]) {
  const { p, weekendBoost } = decode(x);
  const cache = new Map<DayWeather[], Float64Array[]>();
  const tables = train.map((c) => fruitTable(c.days, p, cache));
  logW = fitAbundance(train, tables, logW, 3);
  let ll = 0;
  train.forEach((c, k) => (ll += llWhich(c, tables[k], logW) + llWhen(c, tables[k], weekendBoost)));
  return -ll / train.length;
}

function nelderMead(f: (x: number[]) => number, x0: number[], iters: number, step = 0.8) {
  const n = x0.length;
  let pts = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + step : v)))].map((x) => ({ x, v: f(x) }));
  for (let it = 0; it < iters; it++) {
    pts.sort((a, b) => a.v - b.v);
    if (it % 25 === 0) console.log(`  iter ${it}  -ll/case ${pts[0].v.toFixed(4)}`);
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += pts[i].x[j] / n;
    const worst = pts[n];
    const at = (t: number) => c.map((cj, j) => cj + t * (worst.x[j] - cj));
    const r = { x: at(-1), v: 0 }; r.v = f(r.x);
    if (r.v < pts[0].v) {
      const e = { x: at(-2), v: 0 }; e.v = f(e.x);
      pts[n] = e.v < r.v ? e : r;
    } else if (r.v < pts[n - 1].v) {
      pts[n] = r;
    } else {
      const k = { x: at(0.5), v: 0 }; k.v = f(k.x);
      if (k.v < worst.v) pts[n] = k;
      else pts = pts.map((q, i) => (i === 0 ? q : (() => { const x = q.x.map((v, j) => pts[0].x[j] + 0.5 * (v - pts[0].x[j])); return { x, v: f(x) }; })()));
    }
  }
  pts.sort((a, b) => a.v - b.v);
  return pts[0];
}

// ---- run -------------------------------------------------------------------

const fmt = (e: ReturnType<typeof evaluate>) =>
  `which ${e.which.toFixed(3)}  when ${e.when.toFixed(3)}  top1 ${(e.top1 * 100).toFixed(1)}%  top3 ${(e.top3 * 100).toFixed(1)}%  day-AUC ${e.auc.toFixed(3)}`;

const baseline: Model = { p: DEFAULT_FRUITING_PARAMS, logW: species.map((s) => Math.log(abundanceFactor(s))), weekendBoost: 0 };
console.log("model A as shipped (hand-set):");
console.log("  train", fmt(evaluate(train, baseline)));
console.log("  test ", fmt(evaluate(test, baseline)));

const iters = Number(process.env.ITERS ?? 300);
console.log(`fitting (${iters} Nelder-Mead iterations)...`);
// EVAL_ONLY=1 reuses the parameters already saved in fitted.json.
const prev = process.env.EVAL_ONLY ? JSON.parse(fs.readFileSync(path.join(HERE, "fitted.json"), "utf8")) : null;
const { p, weekendBoost } = prev
  ? { p: prev.params as FruitingParams, weekendBoost: prev.weekend_boost as number }
  : decode(nelderMead(objective, encode(DEFAULT_FRUITING_PARAMS, 0.5), iters).x);
{
  const cache = new Map<DayWeather[], Float64Array[]>();
  logW = fitAbundance(train, train.map((c) => fruitTable(c.days, p, cache)), logW, 30);
}
const fitted: Model = { p, logW, weekendBoost };
console.log("fitted:");
console.log("  train", fmt(evaluate(train, fitted)));
console.log("  test ", fmt(evaluate(test, fitted)));
// Variants: GBIF reporting bias (kotrč, muchomůrka are over-reported) makes the
// fitted abundance suspect, so check the fitted timing with the shipped abundance,
// and with the shipped frost penalty restored.
const baseLogW = species.map((s) => Math.log(abundanceFactor(s)));
const variants: [string, Model][] = [
  ["fitted timing + shipped abundance", { p, logW: baseLogW, weekendBoost }],
  ["... + shipped frost", { p: { ...p, frostLight: DEFAULT_FRUITING_PARAMS.frostLight, frostHard: DEFAULT_FRUITING_PARAMS.frostHard, frostMemoryDays: DEFAULT_FRUITING_PARAMS.frostMemoryDays }, logW: baseLogW, weekendBoost }],
];
for (const [name, m] of variants) {
  console.log(name + ":");
  console.log("  train", fmt(evaluate(train, m)));
  console.log("  test ", fmt(evaluate(test, m)));
}
// Per-species check of the shipped model on every find (train + test).
console.log("per species, shipped model (all years): n  top3  day-AUC");
species.forEach((sp, i) => {
  const cs = cases.filter((c) => c.s === i);
  if (cs.length === 0) return;
  const r = evaluate(cs, baseline);
  console.log(`  ${sp.id.padEnd(22)} ${String(cs.length).padStart(4)}  ${(r.top3 * 100).toFixed(0).padStart(3)}%  ${r.auc.toFixed(3)}`);
});
console.log("params:", Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v * 1000) / 1000])));
console.log("weekend effort boost:", weekendBoost.toFixed(2));
console.log("abundance (fitted vs. GBIF sqrt):");
species.forEach((s, i) => console.log(`  ${s.id.padEnd(22)} ${Math.exp(logW[i]).toFixed(3)}   ${abundanceFactor(s).toFixed(3)}`));

fs.writeFileSync(
  path.join(HERE, "fitted.json"),
  JSON.stringify(
    {
      fitted_on: new Date().toISOString().slice(0, 10),
      train_cases: train.length,
      test_cases: test.length,
      params: p,
      weekend_boost: weekendBoost,
      abundance: Object.fromEntries(species.map((s, i) => [s.id, Math.round(Math.exp(logW[i]) * 1000) / 1000])),
      metrics: { baseline: { train: evaluate(train, baseline), test: evaluate(test, baseline) }, fitted: { train: evaluate(train, fitted), test: evaluate(test, fitted) } },
    },
    null,
    2
  )
);
console.log("-> fitted.json");
