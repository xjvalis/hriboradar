import type { ForecastResponse } from "./api";
import { scoreTier } from "./theme";
import speciesData from "./data/species.json";

// Same "overall conditions" definition as api/grid.ts's overallScore() -
// a weighted average of a location's own best 3 species, not the single
// best species (that's a different question) and not a flat mean across
// all 15 (a saprotroph-heavy species list would permanently drag that
// near zero). Recomputed here client-side because /api/forecast returns
// per-species days, not a precomputed daily overall the way /api/grid
// does for "today" - this is the same shape of number applied across the
// week instead of one snapshot.
const OVERALL_WEIGHTS = [0.5, 0.3, 0.2];

// See lib/grid.ts's UNGATED_SPECIES_IDS comment - bedla vysoká, václavka
// obecná, čirůvka fialová and smrž obecný have no host tree, so they're
// never gated by terrain and would otherwise crowd out every
// terrain-dependent species near the top of "overall" on any decently wet
// day. Kept in sync with the same cap grid.ts and leafletHtml.ts use, so
// Domů's daily index and the map's "Všechny houby" tell the same story.
const UNGATED_SPECIES_IDS = new Set(
  speciesData.species.filter((s) => s.host_trees.length === 0).map((s) => s.id)
);
const MAX_UNGATED_IN_TOP = 1;

export interface DayOverall {
  date: string;
  overall: number;
}

export function computeDailyOverall(detail: ForecastResponse): DayOverall[] {
  // Model 2.0+ servers send the index itself (it needs habitat and
  // abundance weights the client doesn't have). The top-3 blend below is
  // only the fallback for an older server.
  if (detail.index) {
    return detail.index
      .filter((d) => d.date >= detail.today)
      .map((d) => ({ date: d.date, overall: d.index_pct }));
  }
  // /api/forecast's weather[] starts at yesterday (needed server-side for
  // days-since-rain lookback) - not relevant to a forward-looking forecast.
  return detail.weather
    .filter((w) => w.date >= detail.today)
    .map((w) => {
      const sorted = detail.species
        .map((sp) => ({ id: sp.id, v: sp.days.find((d) => d.date === w.date)?.probability_pct ?? 0 }))
        .sort((a, b) => b.v - a.v);
      const scores: number[] = [];
      let ungatedUsed = 0;
      for (const entry of sorted) {
        if (scores.length >= OVERALL_WEIGHTS.length) break;
        if (UNGATED_SPECIES_IDS.has(entry.id)) {
          if (ungatedUsed >= MAX_UNGATED_IN_TOP) continue;
          ungatedUsed++;
        }
        scores.push(entry.v);
      }
      const weightUsed = OVERALL_WEIGHTS.slice(0, scores.length).reduce((a, b) => a + b, 0);
      const weighted = scores.reduce((sum, v, i) => sum + v * OVERALL_WEIGHTS[i], 0);
      return { date: w.date, overall: weightUsed > 0 ? Math.round(weighted / weightUsed) : 0 };
    });
}

export type NextOpportunity =
  | { type: "now"; value: number }
  | { type: "upcoming"; date: string; daysAhead: number }
  | { type: "none" };

// "Notable" = clears the same medium-tier bar the rest of the app already
// uses for a badge to stop reading as background noise (scoreTier, theme.ts)
// - not a separate, newly-invented threshold.
export function findNextOpportunity(daily: DayOverall[], todayStr: string): NextOpportunity {
  const todayIdx = daily.findIndex((d) => d.date === todayStr);
  if (todayIdx === -1) return { type: "none" };
  if (scoreTier(daily[todayIdx].overall) !== "poor") return { type: "now", value: daily[todayIdx].overall };
  for (let i = todayIdx + 1; i < daily.length; i++) {
    if (scoreTier(daily[i].overall) !== "poor") {
      return { type: "upcoming", date: daily[i].date, daysAhead: i - todayIdx };
    }
  }
  return { type: "none" };
}

const WEEKDAYS_CZ = ["Ne", "Po", "Út", "St", "Čt", "Pá", "So"];

export function weekdayLabel(dateStr: string, todayStr: string): string {
  if (dateStr === todayStr) return "Dnes";
  const d = new Date(dateStr + "T00:00:00");
  return WEEKDAYS_CZ[d.getDay()];
}

export function dayMonthLabel(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}
