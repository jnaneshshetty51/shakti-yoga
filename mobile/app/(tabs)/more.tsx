import React, { useState } from "react";
import { View, ScrollView, Pressable, StyleSheet, Alert, TextInput } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Screen, Heading, BodyText, Card, PageIntro, EmptyState } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { openLegal } from "@/lib/legal";
import { APP_VERSION_LABEL } from "@/lib/version";
import { colors, radius, spacing } from "@/theme";

function Row({ icon, label, onPress }: MenuItem) {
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

type MenuItem = { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; keywords?: string };
type MenuGroup = { title: string; items: MenuItem[] };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={styles.group}>
    <Heading size="sm" style={styles.sectionTitle}>{title}</Heading>
    <Card style={styles.section}>{children}</Card>
  </View>;
}

export default function MoreScreen() {
  const { user, logout } = useAuth();
  const [query, setQuery] = useState("");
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

  const groups: MenuGroup[] = [
    { title: "Quick help", items: [
      { icon: "help-circle-outline", label: "Help & FAQ", onPress: () => router.push("/faq"), keywords: "question guide how to join meet class link" },
      { icon: "chatbubble-ellipses-outline", label: "Support", onPress: () => router.push("/support"), keywords: "message issue payment problem" },
      { icon: "call-outline", label: "Contact Shakti", onPress: () => router.push("/contact"), keywords: "phone WhatsApp email" },
    ] },
    { title: "My plan", items: [
      { icon: "card-outline", label: "Membership", onPress: () => router.push("/membership"), keywords: "payment billing receipt invoice renewal credits" },
      { icon: "calendar-clear-outline", label: "Calendar", onPress: () => router.push("/calendar"), keywords: "schedule time session class" },
      { icon: "people-outline", label: "Family Plan", onPress: () => router.push("/family"), keywords: "invite code household second person" },
      ...(isMember ? [
        { icon: "qr-code-outline" as const, label: "Membership Card", onPress: () => router.push("/membership-card") },
        { icon: "ribbon-outline" as const, label: "My Certificates", onPress: () => router.push("/certificates") },
      ] : []),
      ...(user?.role !== "member_therapy" ? [{ icon: "medkit-outline" as const, label: "Yoga Therapy Assessment", onPress: () => router.push("/therapy-intake"), keywords: "consultation intake personal" }] : [
        { icon: "medkit-outline" as const, label: "My Therapy", onPress: () => router.push("/therapy"), keywords: "consultation one to one therapist" },
      ]),
    ] },
    { title: "Practice and community", items: [
      { icon: "bookmark-outline", label: "Saved & Downloads", onPress: () => router.push("/saved"), keywords: "offline bookmark" },
      { icon: "leaf-outline", label: "Practice library", onPress: () => router.push("/practices"), keywords: "meditation audio yoga video" },
      { icon: "water-outline", label: "Daily Habits", onPress: () => router.push("/habits"), keywords: "steps water mindful health" },
      { icon: "chatbubbles-outline", label: "Community Feed", onPress: () => router.push("/community") },
      { icon: "trophy-outline", label: "Challenges", onPress: () => router.push("/challenges") },
      { icon: "gift-outline", label: "Refer & Earn", onPress: () => router.push("/refer"), keywords: "referral discount" },
    ] },
    { title: "From the studio", items: [
      { icon: "notifications-outline", label: "Notifications", onPress: () => router.push("/activity"), keywords: "class reminder alert" },
      { icon: "newspaper-outline", label: "News & Updates", onPress: () => router.push("/updates") },
      { icon: "sparkles-outline", label: "Workshops & Retreats", onPress: () => router.push("/events"), keywords: "events" },
      { icon: "heart-outline", label: "From the Founder", onPress: () => router.push("/founder-messages"), keywords: "Acharya Swasthik" },
      { icon: "chatbubbles-outline", label: "Success Stories", onPress: () => router.push("/testimonials"), keywords: "reviews testimonials" },
    ] },
    { title: "Account", items: [
      { icon: "person-outline", label: "Profile", onPress: () => router.push("/profile"), keywords: "timezone settings display name delete account" },
      { icon: "shield-checkmark-outline", label: "Account Security", onPress: () => router.push("/account-security"), keywords: "password devices" },
      { icon: "options-outline", label: "Consent & Permissions", onPress: () => router.push("/consent"), keywords: "privacy notifications photos calendar" },
      user
        ? { icon: "log-out-outline", label: "Log out", onPress: confirmLogout }
        : { icon: "log-in-outline", label: "Log in / Create account", onPress: () => router.push("/(auth)/welcome") },
    ] },
    { title: "Policies", items: [
      { icon: "document-lock-outline", label: "Privacy Policy", onPress: () => openLegal("privacy") },
      { icon: "document-text-outline", label: "Terms of Service", onPress: () => openLegal("terms") },
      { icon: "receipt-outline", label: "Refund Policy", onPress: () => openLegal("refund") },
    ] },
  ];
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = groups.map(({title, items}) => ({title, items: items.filter((i) => {
    const text = `${title} ${i.label} ${i.keywords ?? ""}`.toLowerCase();
    return tokens.every((token) => text.includes(token));
  })})).filter((g) => g.items.length > 0);

  return (
    <Screen>
      <PageIntro title="More" subtitle="Your account, studio news and help." />
      <View style={styles.searchRow}>
        <Ionicons name="search-outline" size={19} color={colors.muted} />
        <TextInput accessibilityLabel="Search app menu" value={query} onChangeText={setQuery} autoCorrect={false}
          autoCapitalize="none" placeholder="Search: invoices, Family, downloads" placeholderTextColor={colors.muted}
          returnKeyType="search" style={styles.search} />
        {query.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Clear menu search" onPress={() => setQuery("")} style={styles.clear}>
          <Ionicons name="close" size={18} color={colors.primary} />
        </Pressable>}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm }}>
        {filtered.length === 0
          ? <EmptyState title="Nothing in this menu matches" subtitle="Try a feature name, or open Help & FAQ for answers." retryLabel="Open Help & FAQ" onRetry={() => router.push("/faq")} />
          : filtered.map(({ title, items }) => <Section key={title} title={title}>
              {items.map((item) => <Row key={item.label} {...item} />)}
            </Section>)}
        {tokens.length === 0 && <BodyText muted style={styles.version}>{APP_VERSION_LABEL}</BodyText>}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchRow: { marginHorizontal: spacing.lg, marginTop: spacing.xs, marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.control, paddingHorizontal: spacing.md, flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.surface },
  search: { flex: 1, minWidth: 0, minHeight: 48, paddingVertical: spacing.sm, color: colors.text, fontSize: 15 },
  clear: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
  group: { marginBottom: spacing.lg },
  sectionTitle: { marginBottom: spacing.sm },
  version: { textAlign: "center", fontSize: 12, marginTop: spacing.sm, marginBottom: spacing.lg },
  section: { padding: 0, overflow: "hidden" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
});
