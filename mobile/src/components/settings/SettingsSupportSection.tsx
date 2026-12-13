import { useState } from "react";
import { Linking, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { useConsent } from "../../ConsentContext";
import * as Clipboard from "expo-clipboard";
import { Bug, Check, Copy } from "lucide-react-native";
import { palette, space, ts, type } from "../../theme";

const SUPPORT_EMAIL = "podpora@hriboradar.app";

export function SettingsSupportSection() {
  const [emailCopied, setEmailCopied] = useState(false);
  const { consent, setConsent } = useConsent();

  async function copySupportEmail() {
    await Clipboard.setStringAsync(SUPPORT_EMAIL);
    setEmailCopied(true);
    setTimeout(() => setEmailCopied(false), 2000);
  }

  return (
    <View style={styles.padded}>
      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.toggleLabel}>Anonymní statistiky</Text>
          <Text style={styles.supportText}>
            Základní informace o používání aplikace pro vývojáře. Fungování aplikace to nijak neovlivní.{" "}
            <Text style={styles.link} onPress={() => Linking.openURL("https://hriboradar.app/privacy.html")}>
              Zásady ochrany soukromí
            </Text>
          </Text>
        </View>
        <Switch
          value={consent === "granted"}
          onValueChange={(v) => void setConsent(v)}
          trackColor={{ false: palette.line, true: palette.primary }}
          thumbColor={palette.white}
        />
      </View>
      <View style={styles.supportRow}>
        <Bug size={ts(16)} strokeWidth={1.8} color={palette.inkFaint} />
        <Text style={styles.supportText}>
          Pro podporu nebo nahlášení chyby napište na <Text style={styles.supportEmail}>{SUPPORT_EMAIL}</Text>
        </Text>
        <Pressable onPress={copySupportEmail} hitSlop={8} style={styles.copyBtn}>
          {emailCopied ? (
            <Check size={ts(15)} strokeWidth={2} color={palette.success} />
          ) : (
            <Copy size={ts(15)} strokeWidth={1.8} color={palette.inkFaint} />
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  padded: { paddingHorizontal: space.lg },
  supportRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  supportText: { ...type.caption, color: palette.inkFaint, flex: 1, lineHeight: 15 },
  supportEmail: { color: palette.inkSoft, fontFamily: "Manrope-SemiBold" },
  copyBtn: { padding: 4 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: space.md, marginBottom: space.lg },
  toggleLabel: { ...type.headingSm, color: palette.ink, marginBottom: 2 },
  link: { color: palette.primary, textDecorationLine: "underline" },
});
