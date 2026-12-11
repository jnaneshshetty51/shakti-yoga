import React from "react";
import { View, Image, ScrollView, StyleSheet } from "react-native";
import { Link, useLocalSearchParams } from "expo-router";
import { Screen, Heading, BodyText, Button } from "@/components/ui";
import { getAuthIntent } from "@/lib/auth-intent";
import { colors, spacing, radius } from "@/theme";

const logo = require("../../assets/splash.png");

export default function WelcomeScreen() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const intent = getAuthIntent(next);
  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.screen} bounces={false}>
      <View style={styles.hero}>
        <View style={styles.logoFrame}><Image source={logo} style={styles.logo} resizeMode="contain" accessible={false} /></View>
        <BodyText muted style={styles.kicker}>TRADITIONAL YOGA, MODERN WELLNESS</BodyText>
        <Heading size="xl" style={styles.title}>Shakti Yoga Kendra</Heading>
        <BodyText style={styles.tagline}>Join live yoga classes from home or work one-to-one with a yoga therapist.</BodyText>
      </View>

      <View style={styles.actions}>
        <Link href={{ pathname: "/(auth)/signup", params: intent ? { next: intent } : {} }} asChild>
          <Button>Create an account</Button>
        </Link>
        <Link href={{ pathname: "/(auth)/login", params: intent ? { next: intent } : {} }} asChild>
          <Button variant="outline">Log in</Button>
        </Link>
        <Link href="/info/everyday" asChild>
          <Button variant="ghost">Explore classes and therapy</Button>
        </Link>
      </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, justifyContent: "space-between", padding: spacing.lg, paddingBottom: spacing.xl },
  hero: { flex: 1, alignItems: "center", justifyContent: "center" },
  logoFrame: { backgroundColor: colors.sage, borderRadius: radius.pill, width: 112, height: 112, alignItems: "center", justifyContent: "center", marginBottom: spacing.lg },
  logo: { width: 82, height: 82 },
  kicker: { textAlign: "center", fontSize: 10, lineHeight: 15, letterSpacing: 1.2, fontWeight: "700", marginBottom: spacing.sm },
  title: { textAlign: "center" },
  tagline: { textAlign: "center", marginTop: spacing.sm, fontSize: 16, maxWidth: 290 },
  actions: { gap: spacing.sm },
});
