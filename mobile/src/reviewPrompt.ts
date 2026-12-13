import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { track } from "./analytics";

// Asks for an App Store / Play rating, but only once the person has shown
// they actually use the app: several launches AND several species looked at.
// Asking on first launch gets one-star "just let me in" ratings. iOS itself
// caps the system dialog at 3 shows per year, so this is a gentle filter on
// top of that, not the only limit.
const KEY = "hr_review_state_v1";
const MIN_OPENS = 5;
const MIN_SPECIES_VIEWS = 3;
const COOLDOWN_MS = 90 * 24 * 60 * 60 * 1000;

interface ReviewState {
  opens: number;
  speciesViews: number;
  lastAskedAt: number | null;
}

async function load(): Promise<ReviewState> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) return { opens: 0, speciesViews: 0, lastAskedAt: null, ...JSON.parse(raw) };
  } catch {
    // fall through to a fresh state
  }
  return { opens: 0, speciesViews: 0, lastAskedAt: null };
}

function save(s: ReviewState) {
  AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => {});
}

export async function noteAppOpen(): Promise<void> {
  const s = await load();
  save({ ...s, opens: s.opens + 1 });
}

/** Call when a species sheet is closed: a good moment, the person just finished reading something. */
export async function noteSpeciesViewedAndMaybeAsk(): Promise<void> {
  const s = await load();
  const next = { ...s, speciesViews: s.speciesViews + 1 };
  const eligible =
    Platform.OS !== "web" &&
    next.opens >= MIN_OPENS &&
    next.speciesViews >= MIN_SPECIES_VIEWS &&
    (next.lastAskedAt === null || Date.now() - next.lastAskedAt > COOLDOWN_MS);
  if (!eligible) {
    save(next);
    return;
  }
  try {
    const StoreReview = await import("expo-store-review");
    if (await StoreReview.hasAction()) {
      save({ ...next, lastAskedAt: Date.now() });
      track("review_prompt_shown");
      await StoreReview.requestReview();
      return;
    }
  } catch {
    // native module missing in an older dev build - just don't ask
  }
  save(next);
}
