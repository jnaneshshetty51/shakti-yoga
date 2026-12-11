import React from "react";
import { Alert, ScrollView, View, Pressable, Linking, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Screen, BodyText, Button, Card, Heading } from "@/components/ui";
import { router } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SITE_URL } from "@/lib/api";
import { colors, spacing } from "@/theme";

function Row({ icon, label, value, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={`${label}: ${value}`}
      style={styles.row}
    >
      <Ionicons name={icon} size={20} color={colors.primary} style={{ width: 28 }} />
      <View style={{ flex: 1 }}>
        <BodyText muted style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5 }}>{label}</BodyText>
        <BodyText>{value}</BodyText>
      </View>
      {onPress && <Ionicons name="chevron-forward" size={16} color={colors.muted} />}
    </Pressable>
  );
}

function openContact(url: string) {
  void Linking.openURL(url).catch(() => {
    Alert.alert("Couldn’t open this link", "You can still call +91 77602 22478 or email contactus@shaktiyoga.in.");
  });
}

export default function ContactScreen() {
  const { user } = useAuth();
  return (
    <Screen>
      <ScreenHeader title="Contact Shakti" subtitle="Get help by WhatsApp, phone or email." />
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <Heading size="md" style={{ marginBottom: spacing.md }}>We&rsquo;re here to help</Heading>
        <Card style={{ padding: 0, overflow: "hidden" }}>
          <Row icon="logo-whatsapp" label="WhatsApp" value="+91 77602 22478" onPress={() => openContact("https://wa.me/917760222478")} />
          <Row icon="call-outline" label="Phone" value="+91 77602 22478" onPress={() => openContact("tel:+917760222478")} />
          <Row icon="mail-outline" label="Email" value="contactus@shaktiyoga.in" onPress={() => openContact("mailto:contactus@shaktiyoga.in")} />
          <Row icon="globe-outline" label="Website" value={new URL(SITE_URL).hostname} onPress={() => openContact(SITE_URL)} />
        </Card>
        <BodyText muted style={{ marginTop: spacing.md, fontSize: 12 }}>
          For account questions, contact the Shakti team through in-app support.
        </BodyText>
        <Button variant="outline" style={{ marginTop: spacing.md }} onPress={() => router.push(user ? "/support" : "/(auth)/login")}>
          {user ? "Open Support" : "Log in for account support"}
        </Button>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
});
