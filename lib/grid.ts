import { fetchWeather } from "./weather";
import { abundanceFactor, weatherIndex, weatherPotential, type Species } from "./scoring";
import { buildGridPoints, GRID_SPACING_M } from "./gridPoints";
import speciesData from "../api/data/species.json";

// Shared by api/grid.ts (JSON, for the app's own map screen) and api/map.ts
// (HTML, for the WebView-rendered map page) - both need the exact same
// today's-probability-per-point data, just presented differently. Splitting
// this out avoids running the (expensive - two external fetches per point)
// computation twice or letting the two endpoints drift apart.
export { GRID_SPACING_M };

export interface GridPointResult {
  lat: number;
  lon: number;
  overall: number;
  scores: Record<string, number>;
}

export interface GridData {
  generated_at: string;
  gridSpacingM: number;
  speciesList: { id: string; name_cz: string; host_trees: string[]; abundance: number; outside_forest: number }[];
  points: GridPointResult[];
}

// Per-point "overall": the houbový index from weather alone (habitat
// assumed present for every species, since terrain isn't known at a sparse
// grid point). See lib/scoring.ts's indexFromParts for the definition. The
// map re-derives it per forest polygon once that polygon's own habitat is
// applied (leafletHtml.ts's scoreForPolygon).
export function overallScore(scores: Record<string, number>): number {
  return weatherIndex(scores, speciesData.species as Species[]);
}

// Deliberately weather-only, no terrain lookup at all - these points are
// ~15km apart (GRID_SPACING_M), spaced far too sparsely for their own
// individual terrain to mean anything (a real forest polygon is almost
// never within a few hundred meters of one of these fixed sample points).
// Weather genuinely is smooth over that distance, so interpolating it
// (leafletHtml.ts's interpolate()) is honest; terrain is not smooth (sharp
// forest edges), so it's looked up exactly per forest polygon instead - see
// api/forest.ts, which attaches each real polygon's own precise terrain
// once, and leafletHtml.ts's computeScored, which combines the two. Found
// 2026-08-28: applying terrain at this sparse-grid stage (even with a wider
// search radius) let real forest several km from a sample point get
// credited to that point, producing pulsing "hotspot" markers that read
// high on the map but a precise tap right next to them showed ~28%.
// The full grid fires ~350 concurrent Open-Meteo requests in one
// Promise.all (one per point, see below) - at that concurrency a handful
// reliably hit a transient failure (rate limit, one slow/dropped
// connection) even though the same point succeeds a moment later. Without
// a retry those points silently vanished from the result (found
// 2026-09-01: comparing two grid computations a minute apart showed 75
// different points missing each time, in no consistent geographic
// pattern), leaving real gaps in the map's forest-polygon interpolation -
// not a genuine "no data here" area, just bad luck on that one fetch.
// The retry itself now lives in lib/weather.ts's fetchWeather (moved there
// 2026-09-02 so every caller benefits, not just this one) - this comment
// stays here since this is still the highest-concurrency caller and the
// reason the retry exists at all.
export async function computeGrid(): Promise<GridData> {
  const species = speciesData.species as Species[];
  const points = buildGridPoints();
  const todayStr = new Date().toISOString().slice(0, 10);

  const results = await Promise.all(
    points.map(async (pt): Promise<GridPointResult | null> => {
      try {
        const days = await fetchWeather(pt.lat, pt.lon);
        const todayIndex = days.findIndex((d) => d.date === todayStr);
        if (todayIndex < 0) return null;

        const scores: Record<string, number> = {};
        for (const sp of species) {
          scores[sp.id] = weatherPotential(days, todayIndex, sp);
        }
        return { lat: pt.lat, lon: pt.lon, overall: overallScore(scores), scores };
      } catch {
        return null;
      }
    })
  );

  return {
    generated_at: new Date().toISOString(),
    gridSpacingM: GRID_SPACING_M,
    speciesList: species.map((sp) => ({
      id: sp.id,
      name_cz: sp.name_cz,
      host_trees: sp.host_trees,
      abundance: abundanceFactor(sp),
      outside_forest: sp.outside_forest ?? 0,
    })),
    points: results.filter((r): r is GridPointResult => !!r),
  };
}
