import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { setAnalyticsConsent, track } from "./analytics";

// Two things live here because they are decided in the same first-launch
// flow (OnboardingScreen): whether the person has seen the intro, and
// whether they allow anonymous usage statistics + ad measurement.
//
// The consent choice is stored per install and can be changed any time in
// Nastavení. Until it is "granted", analytics.ts sends nothing - that is the
// whole GDPR/ePrivacy story, so keep every SDK call behind that module.
const CONSENT_KEY = "hr_analytics_consent_v1"; // "granted" | "denied"
const ONBOARDED_KEY = "hr_onboarded_v1";

type ConsentStatus = "granted" | "denied" | null; // null = not asked yet

interface ConsentContextValue {
  loaded: boolean;
  onboarded: boolean;
  consent: ConsentStatus;
  completeOnboarding: () => void;
  /** Persists the choice, runs the iOS ATT prompt when it matters, and switches the SDKs. */
  setConsent: (granted: boolean) => Promise<void>;
}

const ConsentContext = createContext<ConsentContextValue | null>(null);

// ATT only matters when an ad network (Meta) is configured in this build;
// asking for tracking permission without using it is both pointless and
// a needless prompt for the user.
const META_CONFIGURED = !!process.env.EXPO_PUBLIC_META_APP_ID;

async function askTracking(prompt: boolean): Promise<boolean> {
  if (Platform.OS !== "ios") return true;
  if (!META_CONFIGURED) return false;
  try {
    const att = await import("expo-tracking-transparency");
    const current = await att.getTrackingPermissionsAsync();
    if (current.status === "undetermined" && prompt) {
      const asked = await att.requestTrackingPermissionsAsync();
      return asked.granted;
    }
    return current.granted;
  } catch {
    return false; // native module missing in an older dev build
  }
}

export function ConsentProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [onboarded, setOnboarded] = useState(false);
  const [consent, setConsentState] = useState<ConsentStatus>(null);

  useEffect(() => {
    (async () => {
      try {
        const [c, o] = await Promise.all([AsyncStorage.getItem(CONSENT_KEY), AsyncStorage.getItem(ONBOARDED_KEY)]);
        const status: ConsentStatus = c === "granted" || c === "denied" ? c : null;
        setConsentState(status);
        setOnboarded(o === "1");
        if (status === "granted") {
          // Returning launch: re-enable without prompting again.
          setAnalyticsConsent(true, await askTracking(false));
        }
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  const setConsent = useCallback(async (granted: boolean) => {
    setConsentState(granted ? "granted" : "denied");
    AsyncStorage.setItem(CONSENT_KEY, granted ? "granted" : "denied").catch(() => {});
    if (granted) {
      const advertiser = await askTracking(true);
      setAnalyticsConsent(true, advertiser);
      track("consent_granted", { advertiser_tracking: advertiser });
    } else {
      setAnalyticsConsent(false);
    }
  }, []);

  const completeOnboarding = useCallback(() => {
    setOnboarded(true);
    AsyncStorage.setItem(ONBOARDED_KEY, "1").catch(() => {});
  }, []);

  const value = useMemo(
    () => ({ loaded, onboarded, consent, completeOnboarding, setConsent }),
    [loaded, onboarded, consent, completeOnboarding, setConsent]
  );
  return <ConsentContext.Provider value={value}>{children}</ConsentContext.Provider>;
}

export function useConsent(): ConsentContextValue {
  const ctx = useContext(ConsentContext);
  if (!ctx) throw new Error("useConsent must be used within ConsentProvider");
  return ctx;
}
