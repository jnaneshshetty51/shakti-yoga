import React from "react";
import { View, Pressable, StyleSheet } from "react-native";
import { router } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { Ionicons } from "@expo/vector-icons";
import { Heading } from "@/components/ui";
import { colors, spacing } from "@/theme";

export function ScreenHeader({ title, rightAction }: { title: string; rightAction?: React.ReactNode }) {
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
      <Heading size="md" style={{ flex: 1 }}>{title}</Heading>
      {rightAction}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.sm, gap: spacing.xs },
  back: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", marginLeft: -spacing.sm },
});
