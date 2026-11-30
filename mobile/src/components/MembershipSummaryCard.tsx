import React from "react";
import { View, Pressable, StyleSheet } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import { BodyText, Card, Button } from "@/components/ui";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import { colors, spacing, radius } from "@/theme";
import type { HomeMembership } from "@/lib/types";

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** Opens Plan & Billing on the website already signed in (same handoff as the Membership screen). */
async function openBilling() {
  try {
    const { url } = await api.post<{ url: string }>("/api/auth/web-handoff", { path: "/dashboard/billing" });
    await WebBrowser.openBrowserAsync(url);
  } catch {
    await WebBrowser.openBrowserAsync("https://shaktiyoga.in/dashboard/billing");
  }
}

/**
 * Home-screen membership summary: classes attended this month (every plan,
 * including unlimited ones) + the next fee date, with a reminder banner when a
 * website-paid membership is due within 3 days or overdue.
 */
export function MembershipSummaryCard({ membership, style }: { membership: HomeMembership | null | undefined; style?: object }) {
  if (!membership) return null;
  const m = membership;
  const due = m.feeStatus === "due_soon" || m.feeStatus === "overdue";
  const overdue = m.feeStatus === "overdue";
  const amount = formatPrice(m.amount, m.currency);

  return (
    <Card style={style}>
      {due && (
        <View style={[styles.banner, overdue ? styles.bannerDanger : styles.bannerWarn]} accessibilityRole="alert">
          <Ionicons name={overdue ? "alert-circle" : "time-outline"} size={18} color={overdue ? colors.danger : colors.secondary} />
          <BodyText style={[styles.bannerText, { color: overdue ? colors.danger : colors.text }]}>
            {overdue
              ? `Your fee of ${amount} was due on ${fmtDate(m.renewalDate)}.`
              : m.daysToRenewal <= 0
              ? `Your fee of ${amount} is due today.`
              : `Your fee of ${amount} is due in ${m.daysToRenewal} day${m.daysToRenewal === 1 ? "" : "s"}.`}
          </BodyText>
        </View>
      )}

      <Pressable onPress={() => router.push("/membership")} accessibilityRole="button" accessibilityLabel="Open membership">
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <BodyText muted style={styles.eyebrow}>{m.planName.toUpperCase()}</BodyText>
            <BodyText style={styles.big}>
              {m.attendedThisMonth}
              <BodyText muted style={styles.unit}> {m.attendedThisMonth === 1 ? "class" : "classes"} this month</BodyText>
            </BodyText>
            <BodyText muted style={styles.note}>
              {m.feeStatus === "store"
                ? `Renews ${fmtDate(m.renewalDate)} via the app store`
                : m.feeStatus === "auto"
                ? `Renews automatically on ${fmtDate(m.renewalDate)}`
                : `Next fee ${amount} · ${fmtDate(m.renewalDate)}`}
            </BodyText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.primary} />
        </View>
      </Pressable>

      {due && (
        <Button onPress={openBilling} style={{ marginTop: spacing.md }}>
          {overdue ? "Renew membership" : "Pay fee now"}
        </Button>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm, borderRadius: radius.sm, marginBottom: spacing.md },
  bannerWarn: { backgroundColor: colors.warningLight },
  bannerDanger: { backgroundColor: colors.dangerLight },
  bannerText: { flex: 1, fontSize: 14, fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  eyebrow: { fontSize: 11, letterSpacing: 1.2, fontWeight: "700" },
  big: { fontSize: 28, fontWeight: "700", color: colors.primary, marginTop: 2 },
  unit: { fontSize: 14, fontWeight: "400" },
  note: { fontSize: 13, marginTop: 2 },
});
