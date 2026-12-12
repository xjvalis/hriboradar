# Příprava na spuštění (jaro 2027)

Co je v appce hotové a co zbývá udělat mimo kód, než se pustí placená reklama.

## Hotovo v kódu

| Oblast | Kde |
|---|---|
| Jediná vrstva pro analytiku (PostHog + Meta), nic se neposílá bez souhlasu | `mobile/src/analytics.ts` |
| Souhlas + iOS ATT dialog (ptá se jen když je nastavená Meta) | `mobile/src/ConsentContext.tsx` |
| Onboarding při prvním spuštění, souhlas jako poslední krok | `mobile/src/components/OnboardingScreen.tsx` |
| Přepínač „Anonymní statistiky“ v Nastavení | `SettingsSupportSection.tsx` |
| Události: záložky, houba otevřena, paywall, nákup (start/hotovo/zrušen/chyba), registrace, sdílení | viz `track(` v kódu |
| Meta události: `CompleteRegistration`, `StartTrial`, `Subscribe` (s hodnotou) | `SubscriptionContext.tsx`, `AuthContext.tsx` |
| Žádost o hodnocení (5. spuštění + 3 houby, max. 1× za 90 dní) | `mobile/src/reviewPrompt.ts` |
| Sdílení houbového indexu | `HomeScreen.tsx` |
| Push se ptá až po onboardingu | `mobile/App.tsx` |

Bez klíče v `.env` je příslušné SDK úplně vypnuté (stejně jako Sentry), takže appka funguje i bez nich.

Poloha se zatím nesbírá (souhlasový text to záměrně neslibuje ani nezmiňuje). Pokud se později přidá „kde lidé hledají“, přidat jen hrubou buňku (~10 km) a upravit souhlas i zásady soukromí.

## Co musíte udělat vy (nemůžu to za vás)

1. **PostHog:** založit projekt v EU cloudu (posthog.com), vložit `EXPO_PUBLIC_POSTHOG_KEY` do `mobile/.env` a do EAS secrets.
2. **Meta:** na developers.facebook.com vytvořit aplikaci (iOS + Android), vložit `META_APP_ID`, `META_CLIENT_TOKEN` a `EXPO_PUBLIC_META_APP_ID`. `app.config.js` je pak zapojí do buildu.
3. **Nový nativní build** (dev i produkční): přibyly nativní moduly (`react-native-fbsdk-next`, `expo-tracking-transparency`, `expo-store-review`, PostHog závislosti). Metro samo nestačí.
4. **Zásady ochrany soukromí** na hriboradar.app/privacy.html doplnit o: PostHog (EU), Meta SDK, účel (statistiky a měření reklam), právní základ (souhlas), jak souhlas odvolat.
5. **App Store Connect → App Privacy:** přidat „Product Interaction“, „Device ID“ a „Advertising Data“ (použito pro sledování, pokud se zapne Meta).
6. **Google Play → Data safety:** stejné údaje.
7. **RevenueCat → Meta** (volitelné): neposílat nákupy dvakrát. Appka je už posílá sama, takže integraci v RevenueCatu nezapínat, nebo naopak vypnout `Subscribe` v appce.
8. **Šest fotek bez doloženého autora** nahradit (hřib dubový, křemenáč březový, bedla, holubinka, muchomůrka růžovka, václavka).
9. **Test s reálným Plus účtem** na zařízení: přihlášení, obnovení nákupu, sledování druhů, předpověď na 7 dní.
10. **App Store:** screenshoty, popis a klíčová slova (`docs/app-store-listing.md`).

## Události v PostHogu (pro funnel)

`consent_granted` → `onboarding_completed` → `screen` (Domů / Mapa / Předpověď / Houby) → `species_opened` → `paywall_shown` → `purchase_started` → `purchase_completed`

Dashboard doporučuji: konverze `paywall_shown → purchase_completed`, retence D1/D7/D30, nejotevřenější druhy.
