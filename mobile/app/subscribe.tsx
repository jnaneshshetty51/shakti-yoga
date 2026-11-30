import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, View, StyleSheet, Alert, Platform, Text } from "react-native";
import { router } from "expo-router";
import type { PurchasesPackage } from "react-native-purchases";
import { Screen, Heading, BodyText, Card, Button, LoadingView, EmptyState } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { api } from "@/lib/api";
import { getCurrentOfferingPackages, purchase, purchasesReady, restorePurchases } from "@/lib/purchases";
import { colors, spacing } from "@/theme";
import { openLegal } from "@/lib/legal";

/** "P1M" / "P1Y" (ISO 8601, from the store) → "per month" / "per year". */
function periodLabel(period: string | null | undefined): string | null {
  const m = /^P(\d+)([DWMY])$/.exec(period ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  const unit = { D: "day", W: "week", M: "month", Y: "year" }[m[2] as "D" | "W" | "M" | "Y"];
  return n === 1 ? `per ${unit}` : `every ${n} ${unit}s`;
}

interface BillingResponse {
  subscription: { status: string } | null;
}

/**
 * Paywall — lists whatever packages are configured in the RevenueCat
 * dashboard's current Offering and lets the member buy one. Previously there
 * was no purchase flow on mobile at all: "See plans" / "Renew" just sent
 * people to the web checkout in a browser, which is a store-policy problem
 * for a subscription app and bypasses the RevenueCat reconciliation the
 * backend webhook (/api/webhooks/revenuecat) exists for.
 *
 * Requires real RevenueCat API keys and store products before this can
 * actually sell anything — see src/lib/purchases.ts. Until then this screen
 * explains that plainly instead of pretending to work.
 */
export default function SubscribeScreen() {
  const [packages, setPackages] = useState<PurchasesPackage[] | null>(null);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [waitingForWebhook, setWaitingForWebhook] = useState(false);


  useEffect(() => {
    getCurrentOfferingPackages().then(setPackages);
  }, []);

  // The webhook that actually activates the plan is async — give it a few
  // seconds to land instead of sending the member to a membership screen
  // that still says "no active plan" right after they just paid.
  const waitForActivation = useCallback(async () => {
    setWaitingForWebhook(true);
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const billing = await api.get<BillingResponse>("/api/billing");
        if (billing.subscription && billing.subscription.status !== "EXPIRED") break;
      } catch {
        // keep waiting — the purchase itself already succeeded
      }
    }
    setWaitingForWebhook(false);
    router.replace("/membership");
  }, []);

  const buy = async (pkg: PurchasesPackage) => {
    setBuyingId(pkg.identifier);
    try {
      const result = await purchase(pkg);
      if (result.ok) {
        await waitForActivation();
      } else if (!result.cancelled) {
        Alert.alert("Couldn't complete purchase", result.message);
      }
    } finally {
      setBuyingId(null);
    }
  };

  const restore = async () => {
    setRestoring(true);
    try {
      const info = await restorePurchases();
      if (info) {
        Alert.alert("Restored", "Checking your membership status…");
        await waitForActivation();
      } else {
        Alert.alert("Nothing to restore", "No past purchases were found for this account.");
      }
    } finally {
      setRestoring(false);
    }
  };

  if (waitingForWebhook) {
    return (
      <Screen>
        <ScreenHeader title="Subscribe" />
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl }}>
          <LoadingView />
          <BodyText muted style={{ marginTop: spacing.md, textAlign: "center" }}>
            Confirming your purchase…
          </BodyText>
        </View>
      </Screen>
    );
  }

  if (!purchasesReady()) {
    return (
      <Screen>
        <ScreenHeader title="Subscribe" />
        <View style={{ padding: spacing.lg }}>
          <EmptyState
            title="Plans are unavailable right now"
            subtitle="We couldn't connect to the store. Please check your connection and try again shortly."
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader title="Subscribe" />
      {packages === null ? (
        <LoadingView />
      ) : packages.length === 0 ? (
        <View style={{ padding: spacing.lg }}>
          <EmptyState
            title="No plans available right now"
            subtitle="Please check back shortly."
          />
          <Button
            style={{ marginTop: spacing.md }}
            variant="outline"
            onPress={() => getCurrentOfferingPackages().then(setPackages)}
          >
            Try again
          </Button>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
          {packages.map((pkg) => (
            <Card key={pkg.identifier} style={styles.card}>
              <Heading size="sm">{pkg.product.title}</Heading>
              {pkg.product.description ? (
                <BodyText muted style={{ marginTop: spacing.xs }}>{pkg.product.description}</BodyText>
              ) : null}
              <BodyText style={{ marginTop: spacing.sm, fontWeight: "700", fontSize: 18 }}>
                {pkg.product.priceString}
                {periodLabel(pkg.product.subscriptionPeriod) ? (
                  <BodyText muted style={{ fontSize: 14, fontWeight: "400" }}> {periodLabel(pkg.product.subscriptionPeriod)}</BodyText>
                ) : null}
              </BodyText>
              <BodyText muted style={{ fontSize: 12, marginTop: 2 }}>Auto-renewing subscription</BodyText>
              <Button
                style={{ marginTop: spacing.md }}
                loading={buyingId === pkg.identifier}
                disabled={buyingId !== null}
                onPress={() => buy(pkg)}
              >
                Subscribe
              </Button>
            </Card>
          ))}

          <Button variant="ghost" loading={restoring} onPress={restore} style={{ marginTop: spacing.sm }}>
            Restore purchases
          </Button>

          {/* App Store 3.1.2 / Play subscription disclosure */}
          <BodyText muted style={styles.disclosure}>
            Payment is charged to your {Platform.OS === "ios" ? "Apple ID" : "Google Play"} account when you confirm. Subscriptions renew
            automatically at the same price unless cancelled at least 24 hours before the end of the current period. Manage or cancel
            any time in your {Platform.OS === "ios" ? "App Store account settings" : "Google Play subscriptions"}.
          </BodyText>
          <BodyText muted style={[styles.disclosure, { marginTop: spacing.xs }]}>
            <Text style={styles.link} onPress={() => openLegal("terms")} accessibilityRole="link">Terms of Service</Text>
            {"  ·  "}
            <Text style={styles.link} onPress={() => openLegal("privacy")} accessibilityRole="link">Privacy Policy</Text>
          </BodyText>
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md },
  disclosure: { fontSize: 12, lineHeight: 17, textAlign: "center", marginTop: spacing.md },
  link: { fontSize: 12, color: colors.primary, textDecorationLine: "underline" },
});
