import React from "react";
import { View, Pressable, StyleSheet } from "react-native";
import { router } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { Ionicons } from "@expo/vector-icons";
import { BodyText, Heading } from "@/components/ui";
import { colors, spacing } from "@/theme";

export function ScreenHeader({ title, subtitle, rightAction }: { title: string; subtitle?: string; rightAction?: React.ReactNode }) {
  const { user } = useAuth();
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(user ? "/(tabs)" : "/(auth)/welcome");
  };

  return (
    <View style={styles.row}>
      <Pressable accessibilityLabel="Go back" accessibilityRole="button" onPress={goBack} hitSlop={12} style={styles.back}>
        <Ionicons name="chevron-back" size={24} color={colors.primary} />
      </Pressable>
      <View style={styles.titleBlock}>
        <Heading size="md">{title}</Heading>
        {subtitle ? <BodyText muted style={styles.subtitle}>{subtitle}</BodyText> : null}
      </View>
      {rightAction}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.sm, gap: spacing.sm },
  titleBlock: { flex: 1, minHeight: 44, justifyContent: "center", paddingVertical: spacing.xs },
  subtitle: { marginTop: 2, fontSize: 13, lineHeight: 18 },
  back: { minWidth: 44, minHeight: 44, borderRadius: 14, backgroundColor: colors.sage, alignItems: "center", justifyContent: "center" },
});
