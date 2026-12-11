import React, { useCallback, useRef, useState } from "react";
import { ScrollView, View, StyleSheet, Alert, Pressable, Text } from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Screen, BodyText, Card, Badge, Button, LoadingView, EmptyState, Heading } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { api, ApiError, getToken, API_URL } from "@/lib/api";
import { useResource } from "@/lib/useResource";
import { formatPrice } from "@/lib/format";
import { PAYMENT_LABEL, PLAN_LABEL, SUBSCRIPTION_LABEL } from "@/lib/labels";
import { colors, spacing } from "@/theme";

interface Subscription {
  planType: string;
  planKey: string | null;
  interval: string;
  amount: number;
  currency: string;
  status: string;
  startDate: string;
  renewalDate: string;
  provider: string;
  store: string | null;
  recurring: boolean;
  pausedAt: string | null;
  currentCycleStart: string | null;
}
interface Payment {
  id: string;
  amount: number;
  currency: string;
  status: "CREATED" | "PAID" | "FAILED" | "REFUNDED";
  createdAt: string;
  // Optional because an older API build simply omits them.
  promoCode?: string | null;
  promoDiscountApplied?: number;
  creditApplied?: number;
  refereeDiscountApplied?: number;
}
interface BillingResponse {
  subscription: Subscription | null;
  payments: Payment[];
  credits: number;
}

const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  ACTIVE: "success", TRIAL: "warning", CANCELLED: "danger", EXPIRED: "danger", PAUSED: "warning",
};

/** The price this order was quoted at, rebuilt from the discounts the payment row
 *  itself recorded — same numbers the printed receipt uses, never a campaign lookup,
 *  so renaming or retuning a promo can't rewrite someone's history. */
function discountNote(p: Payment): { gross: number; label: string } | null {
  const lines = [
    (p.promoDiscountApplied ?? 0) > 0 ? `Promo ${p.promoCode ?? "code"}` : null,
    (p.creditApplied ?? 0) > 0 ? "Referral credit" : null,
    (p.refereeDiscountApplied ?? 0) > 0 ? "Referral discount" : null,
  ].filter((l): l is string => l !== null);
  if (!lines.length) return null;
  const given = (p.promoDiscountApplied ?? 0) + (p.creditApplied ?? 0) + (p.refereeDiscountApplied ?? 0);
  return { gross: Math.round((p.amount + given) * 100) / 100, label: lines.join(" · ") };
}

export default function MembershipScreen() {
  const { data, loading, error, reload } = useResource(() => api.get<BillingResponse>("/api/billing"), []);
  const [busy, setBusy] = useState<string | null>(null);

  // Credits/session balance can change from another screen (e.g. cancelling
  // a therapy session restores a credit) — refetch on focus so this doesn't
  // show a stale number until a cold restart.
  const mounted = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (mounted.current) reload();
      mounted.current = true;
    }, [reload]),
  );
  const sub = data?.subscription ?? null;
  const storeManaged = sub?.provider === "apple" || sub?.provider === "google";


  // App Store 3.1.1 / Play Payments: memberships are only bought in-app (IAP) —
  // never link out to web checkout. Resume is a plain API call.
  const resume = useCallback(async () => {
    setBusy("resume");
    try {
      const res = await api.post<{ message?: string }>("/api/billing/resume");
      Alert.alert("Membership resumed", res.message ?? "Welcome back — your membership is active again.");
      reload();
    } catch (e) {
      Alert.alert("Couldn't resume", e instanceof ApiError ? e.message : "Please try again.");
    } finally {
      setBusy(null);
    }
  }, [reload]);

  const act = useCallback(async (intent: "cancel" | "pause") => {
    setBusy(intent);
    try {
      const res = await api.post<{ storeManaged?: boolean; manageUrl?: string; scheduled?: boolean; message?: string }>(
        "/api/billing/cancel",
        { intent },
      );
      if (res.storeManaged && res.manageUrl) {
        await WebBrowser.openBrowserAsync(res.manageUrl);
      } else {
        Alert.alert("Done", res.message ?? "Your membership was updated.");
        reload();
      }
    } catch (e) {
      Alert.alert("Couldn't update", e instanceof ApiError ? e.message : "Please try again.");
    } finally {
      setBusy(null);
    }
  }, [reload]);

  const downloadReceipt = useCallback(async (paymentId: string) => {
    setBusy(`receipt-${paymentId}`);
    try {
      const token = await getToken();
      const dest = new File(Paths.cache, `shakti-invoice-${paymentId}.pdf`);
      const file = await File.downloadFileAsync(`${API_URL}/api/billing/invoice/${paymentId}?format=pdf`, dest, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        idempotent: true,
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
      } else {
        Alert.alert("Downloaded", "Saved to the app cache.");
      }
    } catch {
      Alert.alert("Couldn't get the receipt", "Please try again.");
    } finally {
      setBusy(null);
    }
  }, []);

  const confirm = (intent: "cancel" | "pause", title: string, body: string) =>
    Alert.alert(title, body, [
      { text: "Not now", style: "cancel" },
      { text: "Continue", style: intent === "cancel" ? "destructive" : "default", onPress: () => act(intent) },
    ]);

  return (
    <Screen>
      <ScreenHeader title="Membership" subtitle="Check your plan, renewal and receipts." />
      {loading ? (
        <LoadingView />
      ) : error ? (
        <EmptyState title="Couldn't load your membership" subtitle={error}  onRetry={reload} />
      ) : !sub ? (
        <View style={{ padding: spacing.lg }}>
          <EmptyState title="No active plan" subtitle="Explore our programs to get started." />
          <Button style={{ marginTop: spacing.md }} onPress={() => router.push("/subscribe")}>See plans</Button>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
          <Card style={{ marginBottom: spacing.md }}>
            <View style={styles.rowBetween}>
              <BodyText style={{ fontWeight: "700", fontSize: 17, flex: 1 }}>{PLAN_LABEL[sub.planType] ?? sub.planType}</BodyText>
              <Badge tone={STATUS_TONE[sub.status] ?? "neutral"}>{SUBSCRIPTION_LABEL[sub.status] ?? sub.status}</Badge>
            </View>
            <BodyText muted style={{ marginTop: spacing.sm }}>
              {sub.amount > 0 ? `${formatPrice(sub.amount, sub.currency)} / ${sub.interval === "annual" ? "year" : "month"}` : "No charge"}
            </BodyText>
            <BodyText muted>
              {sub.status === "PAUSED" ? "Paused · access until" : sub.recurring ? "Renews" : "Access until"}{" "}
              {new Date(sub.renewalDate).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
            </BodyText>
            {(data?.credits ?? 0) > 0 && <BodyText style={{ marginTop: spacing.sm }}>1:1 session credits: {data!.credits}</BodyText>}
          </Card>

          <Card style={{ marginBottom: spacing.md }}>
            <Heading size="sm" style={{ marginBottom: spacing.sm }}>Manage</Heading>
            {storeManaged ? (
              <>
                <BodyText muted style={{ marginBottom: spacing.sm }}>
                  Your subscription is billed by the {sub.store === "play_store" ? "Play Store" : "App Store"}.
                </BodyText>
                <Button variant="outline" loading={busy === "cancel"} onPress={() => act("cancel")}>
                  Manage in the {sub.store === "play_store" ? "Play Store" : "App Store"}
                </Button>
              </>
            ) : (
              <View style={{ gap: spacing.sm }}>
                <BodyText muted style={{ fontSize: 13 }}>
                  Your membership is billed directly by Shakti Yoga Kendra. You can pause, resume or cancel it here.
                </BodyText>
                {sub.status === "PAUSED" ? (
                  <Button variant="outline" loading={busy === "resume"} onPress={resume}>
                    Resume membership
                  </Button>
                ) : (
                  <Button variant="outline" loading={busy === "pause"}
                    onPress={() => confirm("pause", "Pause membership?", "Billing stops. Your access runs to the current renewal date; resume any time.")}>
                    Pause membership
                  </Button>
                )}
                <Button variant="ghost" loading={busy === "cancel"}
                  onPress={() => confirm("cancel", "Cancel membership?", `Access continues until ${new Date(sub.renewalDate).toLocaleDateString("en-IN")}. Refunds follow our Refund Policy — support can request one for you.`)}>
                  Cancel membership
                </Button>
              </View>
            )}
          </Card>

          {(data?.payments ?? []).length > 0 && (
            <Card>
              <Heading size="sm" style={{ marginBottom: spacing.sm }}>Payment history</Heading>
              {data!.payments.map((p) => (
                <View key={p.id} style={styles.payRow}>
                  <BodyText>{new Date(p.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</BodyText>
                  <View style={styles.payAmount}>
                    <BodyText>{formatPrice(p.amount, p.currency)}</BodyText>
                    {(() => {
                      const d = discountNote(p);
                      return d ? (
                        <BodyText muted numberOfLines={1} style={{ fontSize: 11, marginTop: 1 }}>
                          <Text style={{ textDecorationLine: "line-through" }}>{formatPrice(d.gross, p.currency)}</Text>
                          {" · "}{d.label}
                        </BodyText>
                      ) : null;
                    })()}
                  </View>
                  <Badge tone={p.status === "PAID" ? "success" : p.status === "FAILED" ? "danger" : "neutral"}>{PAYMENT_LABEL[p.status] ?? p.status}</Badge>
                  {p.status === "PAID" ? (
                    <Pressable onPress={() => downloadReceipt(p.id)} disabled={busy === `receipt-${p.id}`} hitSlop={8}>
                      <BodyText style={{ color: colors.primary, fontWeight: "600", fontSize: 13 }}>
                        {busy === `receipt-${p.id}` ? "Opening…" : "Receipt"}
                      </BodyText>
                    </Pressable>
                  ) : (
                    <View style={{ width: 48 }} />
                  )}
                </View>
              ))}
            </Card>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  payRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: spacing.xs, gap: spacing.sm },
  payAmount: { alignItems: "flex-end", flexShrink: 1 },
});
