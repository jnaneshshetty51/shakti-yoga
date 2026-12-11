import React, { useEffect, useRef, useState } from "react";
import { ScrollView, View, StyleSheet, Alert, Platform, Text } from "react-native";
import { router } from "expo-router";
import type { PurchasesPackage } from "react-native-purchases";
import { Screen, Heading, BodyText, Card, Button, LoadingView, EmptyState } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { api } from "@/lib/api";
import { getCurrentOfferingPackages, purchase, purchasesReady, restorePurchases } from "@/lib/purchases";
import { colors, spacing } from "@/theme";
import { openLegal } from "@/lib/legal";
import { useAuth } from "@/context/AuthContext";

/** "P1M" / "P1Y" (ISO 8601, from the store) → "per month" / "per year". */
function periodLabel(period: string | null | undefined): string | null {
  const m = /^P(\d+)([DWMY])$/.exec(period ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  const unit = { D: "day", W: "week", M: "month", Y: "year" }[m[2] as "D" | "W" | "M" | "Y"];
  return n === 1 ? `per ${unit}` : `every ${n} ${unit}s`;
}

interface BillingResponse {
  subscription: { status: string; provider: string; planType: string; planKey: string | null; renewalDate: string } | null;
}

function storePlanKey(productId: string): string {
  return productId.split(":")[0].replace(/^sy_/, "").replace(/_monthly$/, "");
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
  const { user, refreshUser } = useAuth();
  const [packages, setPackages] = useState<PurchasesPackage[] | null>(null);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [waitingForWebhook, setWaitingForWebhook] = useState(false);
  const operationInProgress = useRef(false);
  const mounted = useRef(false);
  const provider = Platform.OS === "ios" ? "apple" : "google";

  useEffect(() => {
    mounted.current = true;
    getCurrentOfferingPackages().then((result) => {
      if (mounted.current) setPackages(result);
    });
    return () => { mounted.current = false; };
  }, []);

  // The webhook that actually activates the plan is async — give it a few
  // seconds to land instead of sending the member to a membership screen
  // that still says "no active plan" right after they just paid.
  const waitForActivation = async (productIds: string[]) => {
    if (!mounted.current) return;
    const expectedPlans = new Set(productIds.map(storePlanKey));
    setWaitingForWebhook(true);
    let activated = false;
    for (let i = 0; i < 6 && mounted.current; i++) {
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, 2000));
      if (!mounted.current) return;
      try {
        const { subscription } = await api.get<BillingResponse>("/api/billing");
        if (
          subscription?.provider === provider &&
          subscription.planKey &&
          expectedPlans.has(subscription.planKey) &&
          ["ACTIVE", "CANCELLED"].includes(subscription.status) &&
          Date.parse(subscription.renewalDate) > Date.now()
        ) {
          activated = true;
          break;
        }
      } catch {
        // keep waiting — the purchase itself already succeeded
      }
    }
    if (!mounted.current) return;
    if (activated) await refreshUser();
    if (!mounted.current) return;
    setWaitingForWebhook(false);
    router.replace("/membership");
    if (!activated) {
      Alert.alert("Membership update pending", "Check Membership again shortly. If your plan still hasn’t updated, contact support before trying to pay again.");
    }
  };

  const buy = async (pkg: PurchasesPackage) => {
    if (!user || operationInProgress.current) return;
    operationInProgress.current = true;
    setBuyingId(pkg.identifier);
    try {
      const { subscription } = await api.get<BillingResponse>("/api/billing");
      if (!mounted.current) return;
      const freeTrial = subscription?.planType === "TRIAL" && subscription.status === "TRIAL";
      if (subscription && subscription.provider !== provider && subscription.status !== "EXPIRED" && !freeTrial) {
        Alert.alert("Manage your current membership", "Your current membership is billed elsewhere. Open Membership to manage it before buying a store subscription.");
        return;
      }
      const key = storePlanKey(pkg.product.identifier);
      if ((key === "therapy" || key === "therapy_annual") && user.role !== "member_therapy") {
        const { intake } = await api.get<{ intake: { status: string } | null }>("/api/therapy/intake");
        if (!mounted.current) return;
        if (intake?.status !== "RECOMMENDED" && intake?.status !== "RECOMMENDED_WITH_CONDITIONS") {
          router.push("/therapy-intake");
          return;
        }
      }
      const result = await purchase(pkg, user.id);
      if (!mounted.current) return;
      if (result.ok) {
        await waitForActivation([pkg.product.identifier]);
      } else if (!result.cancelled) {
        Alert.alert("Couldn't complete purchase", result.message);
      }
    } catch {
      if (mounted.current) Alert.alert("Couldn't check membership", "Please check your connection and try again.");
    } finally {
      operationInProgress.current = false;
      if (mounted.current) setBuyingId(null);
    }
  };

  const restore = async () => {
    if (!user || operationInProgress.current) return;
    operationInProgress.current = true;
    setRestoring(true);
    try {
      const info = await restorePurchases(user.id);
      if (!mounted.current) return;
      if (info.activeSubscriptions.length > 0) {
        await waitForActivation(info.activeSubscriptions);
      } else {
        Alert.alert("Nothing to restore", "No active subscriptions were found for this store account.");
      }
    } catch {
      if (mounted.current) Alert.alert("Couldn't restore purchases", "Check your store account and connection, then try again.");
    } finally {
      operationInProgress.current = false;
      if (mounted.current) setRestoring(false);
    }
  };

  const restoreButton = (
    <Button variant="ghost" loading={restoring} disabled={buyingId !== null} onPress={restore} style={{ marginTop: spacing.sm }}>
      Restore purchases
    </Button>
  );

  if (waitingForWebhook) {
    return (
      <Screen>
        <ScreenHeader title="Subscribe" subtitle="Compare plans and manage store purchases." />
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
        <ScreenHeader title="Subscribe" subtitle="Compare plans and manage store purchases." />
        <View style={{ padding: spacing.lg }}>
          <EmptyState
            title="Plans are unavailable right now"
            subtitle="Store plans aren’t available on this device right now. If you already have a membership, you can still check its status."
          />
          <Button variant="outline" onPress={() => router.push("/membership")} style={{ marginBottom: spacing.sm }}>View membership</Button>
          <Button variant="ghost" onPress={() => router.push("/support")}>Contact support</Button>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader title="Subscribe" subtitle="Compare plans and manage store purchases." />
      {packages === null ? (
        <LoadingView />
      ) : packages.length === 0 ? (
        <View style={{ padding: spacing.lg }}>
          <EmptyState
            title="We couldn't load your plans"
            subtitle="The store returned no memberships for this device."
          />
          <Button
            style={{ marginTop: spacing.md }}
            variant="outline"
            onPress={() => getCurrentOfferingPackages().then(setPackages)}
          >
            Try again
          </Button>
          {restoreButton}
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
                disabled={buyingId !== null || restoring}
                onPress={() => buy(pkg)}
              >
                Subscribe
              </Button>
            </Card>
          ))}

          {restoreButton}

          {/* App Store 3.1.2 / Play subscription disclosure */}
          <BodyText muted style={styles.disclosure}>
            Payment is charged to your {Platform.OS === "ios" ? "Apple ID" : "Google Play"} account when you confirm. Subscriptions renew
            automatically at the same price unless cancelled at least 24 hours before the end of the current period. Manage or cancel
            any time in your {Platform.OS === "ios" ? "App Store account settings" : "Google Play subscriptions"}.
          </BodyText>
          <BodyText muted style={[styles.disclosure, { marginTop: spacing.xs }]}>
            <Text style={styles.link} onPress={() => openLegal("terms")} accessibilityRole="link">Terms of Service</Text>
            {" · "}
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
