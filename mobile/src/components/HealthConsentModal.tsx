import React from "react";
import { Modal, View, StyleSheet, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Heading, BodyText, Button } from "@/components/ui";
import { colors, spacing, radius, shadows } from "@/theme";

interface HealthConsentModalProps {
  visible: boolean;
  appName: string;
  onConfirm: () => void;
  onCancel: () => void;
}

const POINTS: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: "footsteps-outline", text: "Reads your daily step count only. Nothing else in your health records." },
  { icon: "eye-off-outline", text: "Read-only — the app never writes to or changes your health data." },
  { icon: "trophy-outline", text: "Used solely for your Walking goal, streaks and habit badges." },
  { icon: "lock-closed-outline", text: "Only the daily total is saved to your Shakti account. Never sold or shared with advertisers." },
  { icon: "close-circle-outline", text: "Disconnect any time here, or turn access off in your phone settings." },
];

/**
 * Prominent disclosure shown before the system health-permission sheet.
 * Google Play's Health Services policy requires this to be surfaced, with an
 * explicit allow/decline, before requesting a health permission; declining
 * keeps the whole app usable because steps can be entered by hand.
 */
export function HealthConsentModal({ visible, appName, onConfirm, onCancel }: HealthConsentModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <Ionicons name="heart-outline" size={38} color={colors.primary} />
          </View>

          <Heading size="md" style={styles.heading}>Connect {appName}?</Heading>

          <View style={styles.list}>
            {POINTS.map((p) => (
              <View key={p.text} style={styles.item} accessible accessibilityLabel={p.text}>
                <View style={styles.itemIcon}>
                  <Ionicons name={p.icon} size={17} color={colors.primary} />
                </View>
                <BodyText style={styles.itemText}>{p.text}</BodyText>
              </View>
            ))}
          </View>

          <Button onPress={onConfirm} style={styles.actionBtn}>
            Allow step count
          </Button>
          <Pressable onPress={onCancel} accessibilityRole="button" hitSlop={8} style={styles.decline}>
            <BodyText muted style={{ fontSize: 14 }}>Not now — I'll enter steps manually</BodyText>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: spacing.xl,
    ...shadows.card,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.secondaryLight,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
    alignSelf: "center",
  },
  heading: { textAlign: "center", marginBottom: spacing.md },
  list: { gap: spacing.sm, marginBottom: spacing.lg },
  item: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  itemIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  itemText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: colors.textMuted },
  actionBtn: { width: "100%" },
  decline: { alignItems: "center", marginTop: spacing.md, padding: spacing.xs },
});
