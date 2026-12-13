import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { initSentry, wrapWithSentry } from "./src/sentry";
import { palette } from "./src/theme";
import { ConsentProvider, useConsent } from "./src/ConsentContext";
import { OnboardingScreen } from "./src/components/OnboardingScreen";
import { identifyUser, trackScreen } from "./src/analytics";
import { noteAppOpen } from "./src/reviewPrompt";

initSentry();
import { LoadingScreen } from "./src/components/LoadingScreen";
import { TopBar, type ScreenName } from "./src/components/TopBar";
import { DrawerMenu } from "./src/components/DrawerMenu";
import { BottomTabBar } from "./src/components/BottomTabBar";
import { AppNavigationProvider, useAppNavigation } from "./src/AppNavigationContext";
import { LocationProvider, useLocation } from "./src/LocationContext";
import { SavedLocationsProvider } from "./src/SavedLocationsContext";
import { AuthProvider, useAuth } from "./src/AuthContext";
import { AuthScreenProvider } from "./src/AuthScreenContext";
import { LoginOverlay } from "./src/components/LoginOverlay";
import { AboutScreenProvider } from "./src/AboutScreenContext";
import { AboutScreen } from "./src/components/AboutScreen";
import NewPasswordScreen from "./src/screens/NewPasswordScreen";
import { NotificationProvider } from "./src/NotificationContext";
import { NotificationPrefsProvider, useNotificationPrefs } from "./src/NotificationPrefsContext";
import { useNotificationGenerator } from "./src/useNotificationGenerator";
import { registerForPushNotificationsAsync } from "./src/pushNotifications";
import { NotificationsSheet } from "./src/components/NotificationsSheet";
import { LocationPickerProvider } from "./src/LocationPickerContext";
import { LocationChangeScreen } from "./src/components/LocationChangeScreen";
import { SpeciesDetailProvider } from "./src/SpeciesDetailContext";
import { SpeciesDetailSheet } from "./src/components/SpeciesDetailSheet";
import { SubscriptionProvider } from "./src/SubscriptionContext";
import { PaywallProvider } from "./src/PaywallContext";
import { PaywallModal } from "./src/components/PaywallModal";
import HomeScreen from "./src/screens/HomeScreen";
import MapScreen from "./src/screens/MapScreen";
import PredpovedScreen from "./src/screens/PredpovedScreen";
import HoubyScreen from "./src/screens/HoubyScreen";
import MojeScreen from "./src/screens/MojeScreen";
import SettingsScreen from "./src/screens/SettingsScreen";

const SCREENS: Record<ScreenName, React.ComponentType> = {
  Domů: HomeScreen,
  Mapa: MapScreen,
  Předpověď: PredpovedScreen,
  Houby: HoubyScreen,
  Moje: MojeScreen,
  Nastavení: SettingsScreen,
};

function AppShell() {
  const [fontsLoaded] = useFonts({
    "Fraunces-SemiBold": require("./assets/fonts/Fraunces-SemiBold.ttf"),
    "Fraunces-Bold": require("./assets/fonts/Fraunces-Bold.ttf"),
    "Manrope-Regular": require("./assets/fonts/Manrope-Regular.ttf"),
    "Manrope-Medium": require("./assets/fonts/Manrope-Medium.ttf"),
    "Manrope-SemiBold": require("./assets/fonts/Manrope-SemiBold.ttf"),
    "Manrope-Bold": require("./assets/fonts/Manrope-Bold.ttf"),
    "Manrope-ExtraBold": require("./assets/fonts/Manrope-ExtraBold.ttf"),
  });

  const { active, setActive } = useAppNavigation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user, loading: authLoading, passwordRecovery } = useAuth();
  const { resolved: locationResolved } = useLocation();
  const { monthlyTipsEnabled, loaded: prefsLoaded } = useNotificationPrefs();
  const { onboarded, loaded: consentLoaded } = useConsent();
  useNotificationGenerator();

  // Tab views and the signed-in user id for analytics. Both are no-ops
  // until the person has consented (analytics.ts), so they are safe to call
  // unconditionally here.
  useEffect(() => {
    trackScreen(active);
  }, [active]);
  useEffect(() => {
    identifyUser(user?.id ?? null);
  }, [user?.id]);
  useEffect(() => {
    noteAppOpen();
  }, []);

  // Asked right away rather than waiting for someone to touch a
  // notification-related switch first - on request, since "kdo bude appku
  // vůbec chtít, ať se rovnou zeptá" was the explicit call. Already-
  // granted/denied permission is a no-op (see pushNotifications.ts), so
  // this is safe to re-run - it also re-fires when `user` goes from
  // null to signed-in, which is what actually lets the token reach the
  // server (registerForPushNotificationsAsync needs a session).
  useEffect(() => {
    // Held until the intro is done so the system permission dialog doesn't
    // pop up on top of the onboarding screen.
    if (!prefsLoaded || !consentLoaded || !onboarded) return;
    void registerForPushNotificationsAsync(monthlyTipsEnabled);
  }, [user, prefsLoaded, consentLoaded, onboarded]);

  if (!fontsLoaded || authLoading) {
    return (
      <SafeAreaView style={styles.screen}>
        <LoadingScreen />
      </SafeAreaView>
    );
  }

  // A password-recovery link does hand back a real session, but the
  // standard flow is "set a new password first," not "drop straight into
  // the app."
  if (passwordRecovery) {
    return (
      <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
        <StatusBar style="dark" />
        <NewPasswordScreen />
      </SafeAreaView>
    );
  }

  // No longer gated behind login below this point (Apple guideline
  // 5.1.1(v): non-account features must stay reachable without
  // registering, found in App Review feedback 2026-09-07) - browsing
  // Domů/Mapa/Předpověď/Houby works signed out. LoginOverlay (rendered
  // below) opens on demand from whatever genuinely account-based feature
  // needs it (Moje's saved locations, Nastavení's account section),
  // instead of blocking the whole app up front.

  // Held only briefly (LocationContext caps this at GPS_RESOLVE_TIMEOUT_MS)
  // - see LocationContext.tsx's `resolved` comment for why: without this,
  // Domů/Mapa/Předpověď all render against the Smržovka default first and
  // then visibly jump to the user's real GPS position a moment later,
  // mid-read.
  if (!locationResolved) {
    return (
      <SafeAreaView style={styles.screen}>
        <LoadingScreen />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <StatusBar style="dark" />
      <TopBar onMenuPress={() => setDrawerOpen(true)} onBrandPress={() => setActive("Domů")} />
      {/* Every screen stays mounted permanently, just hidden - swapping
          `active` used to fully unmount/remount the outgoing/incoming
          screen, which meant Mapa (the heaviest one: a huge inline-HTML
          WebView, a nationwide grid fetch, a 36k-polygon choropleth) paid
          its full load cost again on every single visit, not just the
          first. display:none keeps React state, the WebView/iframe
          instance, and any in-flight data alive across tab switches - the
          other screens' one-shot fetch-on-mount effects benefit the same
          way (weather doesn't need re-fetching every time you glance at
          Domů). See AppNavigationContext for how Mapa's one-shot "jump to
          this species/region" requests still work now that it isn't
          guaranteed to remount on every visit. */}
      {/* Its own flex:1 wrapper (not a direct child of the SafeAreaView) so
          BottomTabBar below takes its own space in normal flow instead of
          overlapping the last bit of scrollable content - no per-screen
          padding changes needed for any of the 6 screens above. */}
      <View style={styles.screensArea}>
        {(Object.keys(SCREENS) as ScreenName[]).map((name) => {
          const Screen = SCREENS[name];
          return (
            <View key={name} style={active === name ? styles.activeScreen : styles.hiddenScreen}>
              <Screen />
            </View>
          );
        })}
      </View>
      <BottomTabBar active={active} onNavigate={setActive} />
      <SpeciesDetailSheet />
      <NotificationsSheet />
      <LocationChangeScreen />
      <PaywallModal />
      <LoginOverlay />
      <AboutScreen />
      <DrawerMenu
        visible={drawerOpen}
        active={active}
        onNavigate={(screen) => {
          setActive(screen);
          setDrawerOpen(false);
        }}
        onClose={() => setDrawerOpen(false)}
      />
    </SafeAreaView>
  );
}

function App() {
  return (
    <SafeAreaProvider>
      <ConsentProvider>
      <AuthProvider>
        <SubscriptionProvider>
          <PaywallProvider>
            <LocationProvider>
              <SavedLocationsProvider>
                <NotificationProvider>
                  <NotificationPrefsProvider>
                    <LocationPickerProvider>
                      <SpeciesDetailProvider>
                        <AppNavigationProvider>
                          <AuthScreenProvider>
                            <AboutScreenProvider>
                              <AppShell />
                              <OnboardingScreen />
                            </AboutScreenProvider>
                          </AuthScreenProvider>
                        </AppNavigationProvider>
                      </SpeciesDetailProvider>
                    </LocationPickerProvider>
                  </NotificationPrefsProvider>
                </NotificationProvider>
              </SavedLocationsProvider>
            </LocationProvider>
          </PaywallProvider>
        </SubscriptionProvider>
      </AuthProvider>
      </ConsentProvider>
    </SafeAreaProvider>
  );
}

export default wrapWithSentry(App);

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  screensArea: { flex: 1 },
  activeScreen: { flex: 1 },
  hiddenScreen: { display: "none" },
});
