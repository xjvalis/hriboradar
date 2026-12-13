import { useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { palette, radius, space, type } from "../theme";
import { BrandMark } from "./BrandMark";
import { PaperBackground } from "./PaperBackground";
import { PrimaryButton } from "./PrimaryButton";
import { useConsent } from "../ConsentContext";
import { track } from "../analytics";

// Shown once, on first launch (and for existing users once, after this
// update ships - they have never been asked about statistics either).
// Three short steps: what the app does, how to read the index, and the
// consent choice. The choice is the last step on purpose: by then the
// person knows what they are using, and "Ne, děkuji" is as prominent as
// "Souhlasím" - consent that is steered is not valid consent.
const PRIVACY_URL = "https://hriboradar.app/privacy.html";

const STEPS = [
  {
    title: "Rostou?",
    body: "Hřiboradar každý den spočítá, jestli se v okolí vyplatí vyrazit na houby. Počítá s počasím, půdou i druhem lesa.",
  },
  {
    title: "Houbový index",
    body: "Číslo od 0 do 100 říká, jak dobré jsou podmínky. Není to záruka, ale spolehlivý základ pro to, kam a kdy vyrazit. Pak už začíná to nejlepší: samotné hledání.",
  },
] as const;

export function OnboardingScreen() {
  const { onboarded, loaded, completeOnboarding, setConsent } = useConsent();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);

  if (!loaded || onboarded) return null;

  const isConsentStep = step === STEPS.length;

  async function choose(granted: boolean) {
    if (busy) return;
    setBusy(true);
    await setConsent(granted);
    track("onboarding_completed", { consent: granted });
    completeOnboarding();
  }

  return (
    <View style={styles.overlay}>
      <PaperBackground style={{ flex: 1 }}>
        <SafeAreaView style={styles.safe}>
          <View style={styles.top}>
            <BrandMark />
          </View>

          <View style={styles.body}>
            {isConsentStep ? (
              <>
                <Text style={styles.title}>Pomozte nám appku zlepšit</Text>
                <Text style={styles.text}>
                  Pokud vám nevadí sdílet s vývojáři základní informace o používání aplikace, souhlaste.
                  Pokud ne, fungování aplikace to nijak neovlivní.
                </Text>
                <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} accessibilityRole="link" hitSlop={8}>
                  <Text style={styles.link}>Zásady ochrany soukromí</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.title}>{STEPS[step].title}</Text>
                <Text style={styles.text}>{STEPS[step].body}</Text>
              </>
            )}
          </View>

          <View style={styles.footer}>
            <View style={styles.dots}>
              {[...STEPS, null].map((_, i) => (
                <View key={i} style={[styles.dot, i === step && styles.dotActive]} />
              ))}
            </View>
            {isConsentStep ? (
              <View style={styles.buttons}>
                <PrimaryButton label="Souhlasím" onPress={() => choose(true)} loading={busy} />
                <PrimaryButton label="Ne, děkuji" onPress={() => choose(false)} disabled={busy} variant="secondary" />
              </View>
            ) : (
              <PrimaryButton label="Dál" onPress={() => setStep(step + 1)} />
            )}
          </View>
        </SafeAreaView>
      </PaperBackground>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: palette.bg, zIndex: 100 },
  safe: { flex: 1, paddingHorizontal: space.xl },
  top: { paddingTop: space.lg },
  body: { flex: 1, justifyContent: "center", gap: space.base },
  title: { ...type.displayXl, color: palette.ink },
  text: { ...type.body, color: palette.inkSoft, lineHeight: 23 },
  link: { ...type.bodySmall, color: palette.primary, textDecorationLine: "underline" },
  footer: { paddingBottom: space.lg, gap: space.lg },
  dots: { flexDirection: "row", gap: space.sm, justifyContent: "center" },
  dot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: palette.line },
  dotActive: { backgroundColor: palette.primary, width: 22 },
  buttons: { gap: space.sm },
});
