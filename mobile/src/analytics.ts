import { Platform } from "react-native";
import PostHog from "posthog-react-native";

// The ONE place app code talks to analytics. Nothing else imports PostHog or
// the Meta SDK directly, so consent is enforced in a single spot: until
// setAnalyticsConsent(true) runs, track()/screen()/identify() do nothing and
// neither SDK is initialized for sending anything.
//
// Both SDKs are optional, same convention as Sentry/RevenueCat here: no key
// in mobile/.env means that SDK stays fully off (local dev, CI, forks).
//   - PostHog: product analytics (funnels, retention, paywall conversion).
//   - Meta SDK: install attribution + conversion events for Meta ads. Needs
//     the native module AND Info.plist keys from app.config.js, so it is a
//     guarded require() like react-native-purchases in SubscriptionContext -
//     a dev build made before the module was added must not crash on launch.

const POSTHOG_KEY = process.env.EXPO_PUBLIC_POSTHOG_KEY;
const POSTHOG_HOST = process.env.EXPO_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com";
const META_APP_ID = process.env.EXPO_PUBLIC_META_APP_ID;

type Props = Record<string, string | number | boolean | null | undefined>;

let posthog: PostHog | null = null;
let consent = false;
let userId: string | null = null;

// Meta is native-only; on web the require would just throw, so skip it.
type MetaModule = typeof import("react-native-fbsdk-next");
let meta: MetaModule | null = null;
let metaStarted = false;
if (META_APP_ID && Platform.OS !== "web") {
  try {
    meta = require("react-native-fbsdk-next");
  } catch {
    meta = null; // native module not linked into this build
  }
}

function getPosthog(): PostHog | null {
  if (!POSTHOG_KEY) return null;
  if (!posthog) {
    posthog = new PostHog(POSTHOG_KEY, {
      host: POSTHOG_HOST,
      // Nothing is sent before the user says yes (see ConsentContext); this
      // makes a stored "yes" from a previous launch the only way events flow.
      defaultOptIn: false,
      captureAppLifecycleEvents: true,
      // IP-derived location is not needed; region-level analytics is enough
      // and it is one less personal-data item to declare.
      disableGeoip: true,
    });
  }
  return posthog;
}

function startMeta(advertiserTracking: boolean) {
  if (!meta) return;
  try {
    meta.Settings.initializeSDK();
    meta.Settings.setAutoLogAppEventsEnabled(true);
    meta.Settings.setAdvertiserIDCollectionEnabled(advertiserTracking);
    // iOS only: whether Meta may use the advertising ID (the ATT answer).
    // Without it Meta still gets aggregated, privacy-preserving signals.
    void meta.Settings.setAdvertiserTrackingEnabled(advertiserTracking).catch(() => {});
    metaStarted = true;
  } catch {
    // Native module present but misconfigured (missing Info.plist keys) -
    // analytics must never break the app.
  }
}

/**
 * Called by ConsentContext whenever the stored decision is known or changes.
 * `advertiserTracking` is the iOS ATT answer (true on Android/web).
 */
export function setAnalyticsConsent(granted: boolean, advertiserTracking = false): void {
  consent = granted;
  const ph = getPosthog();
  if (granted) {
    ph?.optIn();
    if (userId) ph?.identify(userId);
    startMeta(advertiserTracking);
  } else {
    ph?.optOut();
    if (metaStarted && meta) {
      try {
        meta.Settings.setAutoLogAppEventsEnabled(false);
        meta.Settings.setAdvertiserIDCollectionEnabled(false);
      } catch {
        // see startMeta
      }
    }
  }
}

/** Supabase user id only - never an e-mail or name. null on sign-out. */
export function identifyUser(id: string | null): void {
  userId = id;
  if (!consent) return;
  const ph = getPosthog();
  if (id) ph?.identify(id);
  else ph?.reset();
}

export function track(event: string, props?: Props): void {
  if (!consent) return;
  try {
    getPosthog()?.capture(event, props as Record<string, string | number | boolean | null>);
  } catch {
    // never let analytics throw into UI code
  }
}

export function trackScreen(name: string): void {
  if (!consent) return;
  try {
    getPosthog()?.screen(name);
  } catch {
    // see track
  }
}

/**
 * Conversion events Meta optimizes ad delivery on. Kept to Meta's standard
 * event names so they work in Ads Manager without custom-conversion setup.
 * No-op unless the user consented and the Meta SDK is running.
 */
export type MetaEvent = "CompleteRegistration" | "StartTrial" | "Subscribe";
const META_EVENT_NAMES: Record<MetaEvent, string> = {
  CompleteRegistration: "fb_mobile_complete_registration",
  StartTrial: "StartTrial",
  Subscribe: "Subscribe",
};

export function trackMeta(event: MetaEvent, value?: { amount: number; currency: string }): void {
  if (!consent || !metaStarted || !meta) return;
  try {
    // Purchase value lets Meta optimize for revenue, not just conversions.
    if (value) meta.AppEventsLogger.logEvent(META_EVENT_NAMES[event], value.amount, { fb_currency: value.currency });
    else meta.AppEventsLogger.logEvent(META_EVENT_NAMES[event]);
  } catch {
    // see track
  }
}
