import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import { palette, radius, space, ts, type } from "../theme";
import { PageHeader } from "./PageHeader";
import { PaperBackground } from "./PaperBackground";
import { useAboutScreen } from "../AboutScreenContext";

// Data licences that require attribution (Open-Meteo: CC BY 4.0,
// OpenStreetMap: ODbL) plus GBIF, whose finds the model is fitted on.
const DATA_SOURCES: { name: string; note: string; url: string }[] = [
  { name: "Open-Meteo", note: "počasí a vlhkost půdy, CC BY 4.0", url: "https://open-meteo.com" },
  { name: "OpenStreetMap", note: "lesy a dřeviny, © přispěvatelé OpenStreetMap, ODbL", url: "https://www.openstreetmap.org/copyright" },
  { name: "GBIF", note: "nálezy hub, podle kterých je model naladěný", url: "https://www.gbif.org" },
];

const FACTORS = [
  "Meteorologická předpověď a historie počasí - teplota, srážky, vlhkost půdy, dny od posledního deště",
  "Přesné tvary skutečných lesních ploch v celé ČR, ne hrubá mřížka",
  "Druhové složení lesa - jaké stromy tam rostou, protože spousta hub roste jen u určitých druhů",
  "Sezónní data - kdy který druh houby reálně roste",
  "Dlouhodobá vodní bilance - jestli krajina v posledních týdnech spíš vysychala, nebo měla dost vláhy",
];

export function AboutScreen() {
  const { isOpen, closeAbout } = useAboutScreen();
  if (!isOpen) return null;

  return (
    <View style={styles.overlay}>
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <View style={styles.header}>
          <Pressable onPress={closeAbout} hitSlop={8} style={styles.headerBtn}>
            <X size={ts(20)} strokeWidth={2} color={palette.ink} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>
          <PaperBackground style={styles.content}>
            <PageHeader eyebrow="hřiboradar" title="O aplikaci" />

            <View style={styles.padded}>
              <Text style={styles.paragraph}>
                Hřiboradar pomáhá houbařům všech úrovní. Zkušený houbař si s ním naplánuje trasu po
                místech, kde je největší šance najít vzácné druhy. Rodina zjistí, kam na víkendový
                výlet, aby košík nezůstal prázdný. Začátečník vyrazí na první hříbky a postupně se
                naučí poznávat další druhy.
              </Text>

              <Text style={styles.heading}>Jak to počítáme?</Text>
              <Text style={styles.paragraph}>
                Houbový index se počítá z reálných dat z několika zdrojů:
              </Text>
              <View style={styles.list}>
                {FACTORS.map((f) => (
                  <View key={f} style={styles.listRow}>
                    <View style={styles.bullet} />
                    <Text style={styles.listText}>{f}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.paragraph}>
                Z toho appka pro každé místo a každý druh spočítá jedno číslo od 0 do 100.
              </Text>

              <Text style={styles.heading}>Jak přesný je houbový index?</Text>
              <Text style={styles.paragraph}>
                Index vychází z reálných dat. Žádná houba ale neroste podle
                vzorečku na 100 %: počasí je nevyzpytatelné a les taky. Čím víc faktorů sedí, tím
                vyšší index appka ukáže, jenže ani vysoké číslo nezaručí plný košík. Ukazuje, kam a
                kdy se vyplatí vyrazit. Hledání je pak na vás.
              </Text>

              <Text style={styles.heading}>Zdroje a autoři</Text>
                            {DATA_SOURCES.map((d) => (
                <Pressable key={d.name} onPress={() => Linking.openURL(d.url)} accessibilityRole="link">
                  <Text style={styles.credit}>
                    <Text style={styles.creditName}>{d.name}</Text> - {d.note}
                  </Text>
                </Pressable>
              ))}
              <Text style={styles.credit}>Autory fotografií hub najdete v detailu každého druhu.</Text>
            </View>
          </PaperBackground>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: palette.bg },
  safe: { flex: 1 },
  header: { paddingHorizontal: space.lg, paddingVertical: space.sm },
  headerBtn: { alignSelf: "flex-start", padding: space.xs },
  content: { paddingBottom: space.xxl },
  padded: { paddingHorizontal: space.lg },
  heading: { ...type.headingMd, color: palette.ink, marginTop: space.lg, marginBottom: space.xs },
  paragraph: { ...type.body, color: palette.inkSoft, marginTop: space.sm },
  list: { marginTop: space.sm, gap: space.sm },
  listRow: { flexDirection: "row", gap: space.sm, alignItems: "flex-start" },
  bullet: {
    width: 6,
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: palette.primary,
    marginTop: 8,
  },
  listText: { ...type.body, color: palette.inkSoft, flex: 1 },
  credit: { ...type.bodySmall, color: palette.inkSoft, marginTop: space.xs },
  creditName: { color: palette.ink },
});
