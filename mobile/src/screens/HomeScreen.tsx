import { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { RefreshCw, Share2 } from "lucide-react-native";
import { palette, radius, scoreFlavor, scoreLabel, space, ts, type } from "../theme";
import { track } from "../analytics";
import { getForecast, type ForecastResponse } from "../api";
import { computeDailyOverall } from "../forecastMath";
import { REGIONS } from "../regions";
import { useLocation } from "../LocationContext";
import { useAppNavigation } from "../AppNavigationContext";
import { IndexCard } from "../components/IndexCard";
import { SectionHeader } from "../components/SectionHeader";
import { LocationCard } from "../components/LocationCard";
import { MushroomCard } from "../components/MushroomCard";
import { WeatherSummary } from "../components/WeatherSummary";
import { CardSkeleton } from "../components/LoadingSkeleton";
import { LoadingScreen } from "../components/LoadingScreen";
import { PaperBackground } from "../components/PaperBackground";
import { CurrentLocationPill } from "../components/CurrentLocationPill";

interface RegionResult {
  region: (typeof REGIONS)[number];
  topSpecies: string;
  probabilityPct: number;
}

function topSpeciesOf(data: ForecastResponse) {
  return data.species
    .map((sp) => ({ sp, today: sp.days.find((d) => d.date === data.today) }))
    .filter((x): x is { sp: (typeof data.species)[number]; today: NonNullable<typeof x.today> } => !!x.today)
    .sort((a, b) => b.today.probability_pct - a.today.probability_pct);
}

// A low score caused by standing in a built-up area (see URBAN_PENALTY in
// lib/scoring.ts) reads as a non-sequitur next to "špatné podmínky" - the
// weather/season factors can be perfectly fine, it's just that a train
// station concourse isn't a forest. Worth its own copy rather than the
// generic weather explanation, with the obvious next step spelled out.
function urbanExplanation(indexValue: number): string {
  return `${scoreFlavor(indexValue)} - jste spíš v zástavbě než v lese. Zkuste to o pár kilometrů dál, tam mají houby lepší podmínky k růstu než na chodníku.`;
}

function buildExplanation(data: ForecastResponse, top: ReturnType<typeof topSpeciesOf>, indexValue: number) {
  const noForest = !data.terrain.hasForestNearby;
  if (data.terrain.isUrban) return urbanExplanation(indexValue);
  const flavor = scoreFlavor(indexValue, noForest);
  if (noForest) return `${flavor} - v okolí není les.`;
  const f = top[0]?.today.factors;
  const tempC = data.weather.find((w) => w.date === data.today)?.tempC;
  // Name the actual limiting condition: since model 2.0 cold and frost stop
  // fruiting outright, so "it rained recently" would be the wrong reason.
  const since = f?.days_since_rain;
  const reason =
    f?.frost != null && f.frost < 0.6
      ? "v posledních dnech mrzlo"
      : tempC != null && tempC <= 5
        ? "na houby je moc zima"
        : since == null
          ? "delší dobu bez vydatnějšího deště"
          : since <= 2
            ? "nedávno pršelo, půda ještě sytí"
            : `${since}. den po posledním vydatnějším dešti`;
  // Common names are lowercase mid-sentence ("hlíva ústřičná").
  const growing = top
    .filter((x) => x.today.probability_pct > 0)
    .slice(0, 2)
    .map((x) => x.sp.name_cz.charAt(0).toLocaleLowerCase("cs") + x.sp.name_cz.slice(1));
  if (growing.length === 0) return `${flavor} - ${reason}.`;
  // A low index with something still growing (winter: hlíva, penízovka)
  // must not open with "Houby teď v lese nerostou".
  if (indexValue < 5) return `Teď roste jen málo - ${reason}. Šanci mají hlavně ${growing.join(" a ")}.`;
  return `${flavor} - ${reason}. Nejlepší podmínky mají teď ${growing.join(" a ")}.`;
}

export default function HomeScreen() {
  const { location, setLocation } = useLocation();
  const { setActive, requestMapFocus } = useAppNavigation();

  function goToRegionOnMap(region: (typeof REGIONS)[number]) {
    setLocation({ lat: region.lat, lon: region.lon, label: region.name });
    requestMapFocus(region.lat, region.lon);
    setActive("Mapa");
  }
  const [data, setData] = useState<ForecastResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [regionResults, setRegionResults] = useState<RegionResult[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  function loadMain() {
    setData(null);
    setError(null);
    return getForecast(location.lat, location.lon)
      .then(setData)
      .catch((e) => setError(String(e.message ?? e)));
  }

  function loadRegions() {
    // The 8 "Kam dnes?" regions are fixed, real places - independent of
    // whatever location the user is currently looking at.
    return Promise.all(
      REGIONS.map((region) =>
        getForecast(region.lat, region.lon)
          .then((res) => {
            const top = topSpeciesOf(res)[0];
            if (!top) return null;
            return { region, topSpecies: top.sp.name_cz, probabilityPct: top.today.probability_pct };
          })
          .catch(() => null)
      )
    ).then((results) => {
      const ok = results.filter((r): r is RegionResult => !!r);
      ok.sort((a, b) => b.probabilityPct - a.probabilityPct);
      setRegionResults(ok);
    });
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void loadMain(), [location.lat, location.lon]);
  useEffect(() => void loadRegions(), []);

  const top = data ? topSpeciesOf(data) : [];
  // Same weighted-top-3 formula as Předpověď's daily cards (forecastMath.ts,
  // mirroring api/grid.ts's overallScore()) - using a different average here
  // would show a different number for the same day/location on each screen.
  const indexValue = data ? computeDailyOverall(data).find((d) => d.date === data.today)?.overall ?? 0 : 0;
  const todayWeather = data?.weather?.find((w) => w.date === data.today);
  const daysSinceRainToday = top[0]?.today.factors.days_since_rain ?? null;

  // First load: the fun full-screen version, not a bare spinner or an
  // empty page - this is the 3-10s window the whole app was waiting
  // silently through before caching + this screen existed.
  if (!data && !error) {
    return <LoadingScreen />;
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ flexGrow: 1 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            Promise.all([loadMain(), loadRegions()]).finally(() => setRefreshing(false));
          }}
          tintColor={palette.primary}
        />
      }
    >
      <PaperBackground style={styles.content}>
        <View style={styles.eyebrowRow}>
          <Text style={styles.eyebrow}>dnes v okolí</Text>
          <CurrentLocationPill />
        </View>
        <Text style={styles.headline}>Rostou?</Text>

        {error && (
          <View style={styles.errorRow}>
            <Text style={styles.errorText}>Příliš mnoho požadavků - načtěte stránku znovu.</Text>
            <Pressable
              style={styles.errorRetryButton}
              onPress={() => {
                setRefreshing(true);
                Promise.all([loadMain(), loadRegions()]).finally(() => setRefreshing(false));
              }}
              accessibilityRole="button"
              accessibilityLabel="Načíst znovu"
              hitSlop={8}
            >
              <RefreshCw size={ts(16)} strokeWidth={2} color={palette.surface} />
            </Pressable>
          </View>
        )}

        {data && (
          <View style={{ marginTop: space.base }}>
            <IndexCard
              value={indexValue}
              noForest={!data.terrain.hasForestNearby}
              explanation={buildExplanation(data, top, indexValue)}
            />
            <Pressable
              onPress={() => {
                track("share_tapped", { index: indexValue });
                // Text + a link to hriboradar.app/s, whose page carries the
                // preview card for this index (og:image), so messengers show
                // the number as a picture. The place is the label, never
                // coordinates.
                const link = `https://hriboradar.app/s?i=${indexValue}&p=${encodeURIComponent(location.label)}`;
                void Share.share({
                  message: `Houbový index, ${location.label}: ${indexValue}/100 (${scoreLabel(indexValue, !data.terrain.hasForestNearby).toLowerCase()}). Zkontroluj si i své místo v Hřiboradaru: ${link}`,
                });
              }}
              style={styles.shareBtn}
              accessibilityRole="button"
              accessibilityLabel="Sdílet houbový index"
              hitSlop={8}
            >
              <Share2 size={ts(14)} strokeWidth={1.8} color={palette.inkSoft} />
              <Text style={styles.shareText}>Sdílet</Text>
            </Pressable>
          </View>
        )}

        <SectionHeader title="Kam dnes?" />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: space.sm, alignItems: "flex-start" }}
        >
          {regionResults.length === 0
            ? [0, 1, 2].map((i) => <View key={i} style={{ width: ts(220) }}><CardSkeleton /></View>)
            : regionResults.map((r) => (
                <LocationCard
                  key={r.region.id}
                  name={r.region.name}
                  region={r.region.area}
                  topSpecies={r.topSpecies}
                  probabilityPct={r.probabilityPct}
                  onPress={() => goToRegionOnMap(r.region)}
                />
              ))}
        </ScrollView>

        <SectionHeader title="Co roste dnes" />
        <View style={{ gap: space.sm }}>
          {top.length === 0
            ? [0, 1, 2].map((i) => <CardSkeleton key={i} />)
            : top.slice(0, 6).map(({ sp, today }) => (
                <MushroomCard
                  key={sp.id}
                  id={sp.id}
                  nameCz={sp.name_cz}
                  nameLatin={sp.name_latin}
                  probabilityPct={today.probability_pct}
                />
              ))}
        </View>

        {todayWeather && (
          <>
            <SectionHeader title="Podmínky" />
            <WeatherSummary
              tempC={data?.current?.tempC ?? todayWeather.tempC}
              soilMoisturePct={todayWeather.soilMoisturePct}
              daysSinceRain={daysSinceRainToday}
            />
          </>
        )}
      </PaperBackground>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingTop: space.base, paddingBottom: space.xxl },
  eyebrowRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  eyebrow: { ...type.eyebrow, color: palette.secondary },
  shareBtn: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-end", marginTop: space.sm },
  shareText: { ...type.bodySmall, color: palette.inkSoft },
  headline: { ...type.displayXl, color: palette.ink, marginTop: 2 },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    backgroundColor: palette.danger,
    borderRadius: radius.md,
    paddingVertical: space.sm,
    paddingHorizontal: space.base,
    marginTop: space.base,
  },
  errorText: { ...type.bodySmall, color: palette.surface, flex: 1 },
  errorRetryButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#00000022",
  },
});
