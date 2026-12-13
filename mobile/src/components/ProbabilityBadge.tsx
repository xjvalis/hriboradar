import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { palette, radius, scoreColor, ts, type } from "../theme";

// A structured badge, not a giant pill - small rounded-rect in the score
// color, used consistently anywhere a probability % appears.
export function ProbabilityBadge({
  pct,
  size = "md",
  style,
}: {
  pct: number;
  size?: "sm" | "md";
  // Overrides the default alignSelf:"flex-start" below - needed wherever
  // this sits next to a multi-line sibling (e.g. MojeScreen's saved-location
  // cards: name + coordinates stacked) and should center against the whole
  // sibling, not pin to its top line.
  style?: StyleProp<ViewStyle>;
}) {
  const color = scoreColor(pct);
  return (
    <View style={[styles.badge, { borderColor: color }, size === "sm" && styles.badgeSm, style]}>
      <Text style={[styles.text, { color }, size === "sm" && styles.textSm]}>{pct}%</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1.5,
    borderRadius: radius.sm,
    paddingHorizontal: ts(8),
    paddingVertical: ts(3),
    alignSelf: "flex-start",
    // Fixed minimum width so a column of badges (16%, 26%, 43%) lines up
    // and the content beside them keeps the same width on every card.
    minWidth: ts(50),
    alignItems: "center",
  },
  badgeSm: { paddingHorizontal: ts(6), paddingVertical: ts(2), minWidth: ts(42) },
  text: { ...type.headingSm, fontSize: ts(13), fontVariant: ["tabular-nums"] },
  textSm: { fontSize: ts(11) },
});
