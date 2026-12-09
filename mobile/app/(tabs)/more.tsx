import React from "react";
import { View, ScrollView, Pressable, StyleSheet, Alert } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Screen, Heading, BodyText, Card } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { openLegal } from "@/lib/legal";
import { APP_VERSION_LABEL } from "@/lib/version";
import { colors, spacing } from "@/theme";

function Row({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={20} color={colors.primary} style={{ width: 28 }} />
      <BodyText style={{ flex: 1 }}>{label}</BodyText>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

export default function MoreScreen() {
  const { user, logout } = useAuth();
  const isMember =
    user?.role === "member_everyday" ||
    user?.role === "member_starter" ||
    user?.role === "member_therapy" ||
    user?.role === "trial";

  const confirmLogout = () =>
    Alert.alert("Log out?", undefined, [
      { text: "Cancel", style: "cancel" },
      { text: "Log out", style: "destructive", onPress: logout },
    ]);

  return (
    <Screen>
      <View style={styles.header}>
        <Heading size="lg">More</Heading>
      </View>
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        {isMember ? (
          <Card style={styles.section}>
            <Row icon="card-outline" label="Membership" onPress={() => router.push("/membership")} />
            <Row icon="qr-code-outline" label="Membership Card" onPress={() => router.push("/membership-card")} />
            <Row icon="gift-outline" label="Refer & Earn" onPress={() => router.push("/refer")} />
            <Row icon="people-outline" label="Family" onPress={() => router.push("/family")} />
            <Row icon="ribbon-outline" label="Certificates" onPress={() => router.push("/certificates")} />
          </Card>
        ) : (
          <Card style={styles.section}>
            <Row icon="card-outline" label="Membership" onPress={() => router.push("/membership")} />
            <Row icon="gift-outline" label="Refer & Earn" onPress={() => router.push("/refer")} />
            <Row icon="people-outline" label="Family Plan (Join with code)" onPress={() => router.push("/family")} />
          </Card>
        )}

        <Card style={styles.section}>
          <Row icon="notifications-outline" label="Notifications" onPress={() => router.push("/activity")} />
          <Row icon="newspaper-outline" label="News & updates" onPress={() => router.push("/updates")} />
          <Row icon="chatbubbles-outline" label="Community Feed" onPress={() => router.push("/community")} />
          <Row icon="leaf-outline" label="Practices" onPress={() => router.push("/practices")} />
          <Row icon="water-outline" label="Daily habits" onPress={() => router.push("/habits")} />
          <Row icon="trophy-outline" label="Challenges" onPress={() => router.push("/challenges")} />
          <Row icon="calendar-clear-outline" label="Calendar" onPress={() => router.push("/calendar")} />
          <Row icon="sparkles-outline" label="Workshops & Retreats" onPress={() => router.push("/events")} />
          <Row icon="bookmark-outline" label="Saved" onPress={() => router.push("/saved")} />
          <Row icon="heart-outline" label="From the Founder" onPress={() => router.push("/founder-messages")} />
          {user?.role !== "member_therapy" && (
            <Row icon="medkit-outline" label="Begin Yoga Therapy Assessment" onPress={() => router.push("/therapy-intake")} />
          )}
        </Card>

        <Card style={styles.section}>
          <Row icon="help-circle-outline" label="Help & FAQ" onPress={() => router.push("/faq")} />
          <Row icon="chatbubbles-outline" label="Success Stories" onPress={() => router.push("/testimonials")} />
          <Row icon="call-outline" label="Contact Shakti" onPress={() => router.push("/contact")} />
        </Card>

        <Card style={styles.section}>
          <Row icon="person-outline" label="Profile" onPress={() => router.push("/profile")} />
          <Row icon="chatbubble-ellipses-outline" label="Support" onPress={() => router.push("/support")} />
          <Row icon="shield-checkmark-outline" label="Account Security" onPress={() => router.push("/account-security")} />
          <Row icon="options-outline" label="Consent & Permissions" onPress={() => router.push("/consent")} />
        </Card>

        <Card style={styles.section}>
          <Row icon="document-lock-outline" label="Privacy Policy" onPress={() => openLegal("privacy")} />
          <Row icon="document-text-outline" label="Terms of Service" onPress={() => openLegal("terms")} />
          <Row icon="receipt-outline" label="Refund Policy" onPress={() => openLegal("refund")} />
        </Card>

        <Card style={styles.section}>
          {user ? (
            <Row icon="log-out-outline" label="Log out" onPress={confirmLogout} />
          ) : (
            <Row icon="log-in-outline" label="Log in / Create account" onPress={() => router.push("/(auth)/welcome")} />
          )}
        </Card>
        <BodyText muted style={styles.version}>{APP_VERSION_LABEL}</BodyText>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  version: { textAlign: "center", fontSize: 12, marginTop: spacing.sm, marginBottom: spacing.lg },
  section: { marginBottom: spacing.md, padding: 0, overflow: "hidden" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
});
