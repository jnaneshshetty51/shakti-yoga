import React, { useCallback, useEffect, useState } from "react";
import { View, ScrollView, StyleSheet, Pressable, RefreshControl, Alert, TextInput } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Screen, Heading, BodyText, Card, Button, LoadingView, EmptyState } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { AchievementModal } from "@/components/AchievementModal";
import { HealthConsentModal } from "@/components/HealthConsentModal";
import { api } from "@/lib/api";
import { useResource } from "@/lib/useResource";
import {
  healthAvailable,
  healthAppName,
  healthSource,
  connectHealth,
  disconnectHealth,
  isHealthConnected,
  readTodaySteps,
} from "@/lib/health";
import { colors, spacing, radius } from "@/theme";
import type { HabitsResponse, HabitView, HabitBadge } from "@/lib/types";

const DOW = ["S", "M", "T", "W", "T", "F", "S"];

function ProgressBar({ value, goal }: { value: number; goal: number }) {
  const pct = Math.max(0, Math.min(1, goal > 0 ? value / goal : 0));
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: goal, now: value }}>
      <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: pct >= 1 ? colors.primary : colors.secondary }]} />
    </View>
  );
}

function Stepper({ onMinus, onPlus, disabled }: { onMinus: () => void; onPlus: () => void; disabled?: boolean }) {
  return (
    <View style={styles.stepper}>
      <Pressable accessibilityRole="button" onPress={onMinus} disabled={disabled} style={styles.stepBtn} accessibilityLabel="Decrease habit count" hitSlop={6}>
        <Ionicons name="remove" size={20} color={colors.primary} />
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onPlus} disabled={disabled} style={[styles.stepBtn, styles.stepBtnPrimary]} accessibilityLabel="Increase habit count" hitSlop={6}>
        <Ionicons name="add" size={20} color={colors.white} />
      </Pressable>
    </View>
  );
}

export default function HabitsScreen() {
  const { data: initial, loading, error, reload } = useResource(() => api.get<HabitsResponse>("/api/me/habits"), []);
  const [data, setData] = useState<HabitsResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [canHealth, setCanHealth] = useState(false);
  const [healthOn, setHealthOn] = useState(false);
  const [stepsDraft, setStepsDraft] = useState("");
  const [celebrate, setCelebrate] = useState<HabitBadge[]>([]);
  const [healthConsent, setHealthConsent] = useState(false);

  useEffect(() => {
    if (initial) setData(initial);
  }, [initial]);

  const save = useCallback(async (kind: HabitView["kind"], value: number, source: string = "manual") => {
    setBusy(kind);
    try {
      const res = await api.post<HabitsResponse>("/api/me/habits", { kind, value, source });
      setData(res);
      if (res.newBadges && res.newBadges.length) setCelebrate(res.newBadges);
      return true;
    } catch (e) {
      Alert.alert("Couldn't save", e instanceof Error ? e.message : "Please try again.");
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  const syncSteps = useCallback(async () => {
    if (!healthSource) return;
    const steps = await readTodaySteps();
    if (steps != null) await save("steps", steps, healthSource);
  }, [save]);

  // Auto-sync steps on open when the member has connected their health app.
  useEffect(() => {
    (async () => {
      const available = await healthAvailable();
      setCanHealth(available);
      if (available && (await isHealthConnected())) {
        setHealthOn(true);
        syncSteps();
      }
    })();
  }, [syncSteps]);

  const connect = async () => {
    setHealthConsent(false);
    const ok = await connectHealth();
    if (!ok) {
      Alert.alert(`${healthAppName} not connected`, `Allow Shakti Yoga to read your steps in ${healthAppName} settings, or log steps manually below.`);
      return;
    }
    setHealthOn(true);
    await syncSteps();
  };

  if (loading && !data) return <Screen><ScreenHeader title="Daily Habits" subtitle="Small steps you can track at your own pace." /><LoadingView /></Screen>;
  if (error && !data) {
    return (
      <Screen>
        <ScreenHeader title="Daily Habits" subtitle="Small steps you can track at your own pace." />
        <EmptyState title="Couldn't load your habits" subtitle={error} onRetry={reload} />
      </Screen>
    );
  }
  if (!data) return null;

  const byKind = (k: HabitView["kind"]) => data.habits.find((h) => h.kind === k)!;
  const water = byKind("water");
  const steps = byKind("steps");
  const mindful = byKind("mindful");
  if (!water || !steps || !mindful) return <Screen>
    <ScreenHeader title="Daily Habits" subtitle="Small steps you can track at your own pace." />
    <EmptyState title="Your habit goals aren’t available yet" subtitle="Refresh to check for your goals." onRetry={reload} />
  </Screen>;
  const doneCount = data.habits.filter((h) => h.done).length;

  return (
    <Screen>
      <ScreenHeader title="Daily Habits" subtitle="Small steps you can track at your own pace." />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl * 2 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={async () => { await reload(); if (healthOn) syncSteps(); }} tintColor={colors.primary} />}
      >
        {/* Today + week */}
        <Card style={{ marginBottom: spacing.lg }}>
          <BodyText muted style={styles.eyebrow}>TODAY</BodyText>
          <Heading size="md" style={{ color: colors.primary }}>
            {doneCount === data.habits.length ? "All goals met — beautiful 🌞" : `${doneCount} of ${data.habits.length} goals met`}
          </Heading>
          <View style={styles.weekRow}>
            {data.week.map((d) => {
              const dow = DOW[new Date(`${d.day}T00:00:00Z`).getUTCDay()];
              const full = d.goalsMet >= data.habits.length;
              return (
                <View key={d.day} style={styles.weekDay}>
                  <View style={[styles.dot, d.goalsMet > 0 && styles.dotSome, full && styles.dotFull]}>
                    {full ? <Ionicons name="checkmark" size={14} color={colors.white} /> : <BodyText style={styles.dotText}>{d.goalsMet}</BodyText>}
                  </View>
                  <BodyText muted style={{ fontSize: 11, marginTop: 4 }}>{dow}</BodyText>
                </View>
              );
            })}
          </View>
        </Card>

        {/* Water */}
        <Card style={styles.habitCard}>
          <View style={styles.habitHead}>
            <BodyText style={styles.habitIcon}>{water.icon}</BodyText>
            <View style={{ flex: 1 }}>
              <BodyText style={styles.habitTitle}>Water</BodyText>
              <BodyText muted style={styles.habitSub}>
                {water.value} / {water.goal} glasses{water.streak > 0 ? ` · 🔥 ${water.streak}-day streak` : ""}
              </BodyText>
            </View>
            <Stepper
              disabled={busy === "water"}
              onMinus={() => save("water", Math.max(0, water.value - 1))}
              onPlus={() => save("water", water.value + 1)}
            />
          </View>
          <ProgressBar value={water.value} goal={water.goal} />
        </Card>

        {/* Steps */}
        <Card style={styles.habitCard}>
          <View style={styles.habitHead}>
            <BodyText style={styles.habitIcon}>{steps.icon}</BodyText>
            <View style={{ flex: 1 }}>
              <BodyText style={styles.habitTitle}>Walking</BodyText>
              <BodyText muted style={styles.habitSub}>
                {steps.value.toLocaleString("en-IN")} / {steps.goal.toLocaleString("en-IN")} steps
                {steps.streak > 0 ? ` · 🔥 ${steps.streak}-day streak` : ""}
              </BodyText>
            </View>
          </View>
          <ProgressBar value={steps.value} goal={steps.goal} />
          {canHealth && healthOn ? (
            <Pressable accessibilityLabel="Refresh steps" onPress={syncSteps} disabled={busy === "steps"} style={styles.linkRow} accessibilityRole="button">
              <Ionicons name="sync" size={16} color={colors.primary} />
              <BodyText style={styles.link}>{busy === "steps" ? "Syncing…" : `Synced from ${healthAppName} · tap to refresh`}</BodyText>
            </Pressable>
          ) : null}
          {canHealth && healthOn ? (
            <Pressable
              onPress={async () => {
                await disconnectHealth();
                setHealthOn(false);
                Alert.alert(
                  `${healthAppName} disconnected`,
                  `Shakti Yoga will stop reading your steps. To remove access completely, turn it off in ${healthAppName} settings.`,
                );
              }}
              style={styles.linkRow}
              accessibilityRole="button"
              accessibilityLabel={`Disconnect ${healthAppName}`}
            >
              <BodyText muted style={{ fontSize: 13 }}>{`Disconnect ${healthAppName}`}</BodyText>
            </Pressable>
          ) : canHealth ? (
            <Button variant="outline" onPress={() => setHealthConsent(true)} style={{ marginTop: spacing.md }}>
              {`Connect ${healthAppName}`}
            </Button>
          ) : null}
          {!healthOn && (
            <View style={styles.manualRow}>
              <TextInput
                value={stepsDraft}
                onChangeText={(t) => setStepsDraft(t.replace(/[^0-9]/g, ""))}
                placeholder="Enter today's steps"
                placeholderTextColor={colors.muted}
                keyboardType="number-pad"
                style={styles.input}
                accessibilityLabel="Today's steps"
                maxLength={6}
              />
              <Button
                variant="secondary"
                loading={busy === "steps"}
                disabled={!stepsDraft}
                onPress={async () => {
                  if (stepsDraft && await save("steps", Number(stepsDraft))) setStepsDraft("");
                }}
              >
                Save
              </Button>
            </View>
          )}
        </Card>

        {/* Mindful minutes */}
        <Card style={styles.habitCard}>
          <View style={styles.habitHead}>
            <BodyText style={styles.habitIcon}>{mindful.icon}</BodyText>
            <View style={{ flex: 1 }}>
              <BodyText style={styles.habitTitle}>Mindful minutes</BodyText>
              <BodyText muted style={styles.habitSub}>
                {mindful.value} / {mindful.goal} min{mindful.streak > 0 ? ` · 🔥 ${mindful.streak}-day streak` : ""}
              </BodyText>
            </View>
            <Stepper
              disabled={busy === "mindful"}
              onMinus={() => save("mindful", Math.max(0, mindful.value - 5))}
              onPlus={() => save("mindful", mindful.value + 5)}
            />
          </View>
          <ProgressBar value={mindful.value} goal={mindful.goal} />
          <BodyText muted style={{ fontSize: 12, marginTop: spacing.sm }}>
            Guided practices and meditations you finish in the app are added automatically.
          </BodyText>
        </Card>

        {/* Badges + rewards */}
        <Heading size="sm" style={{ marginTop: spacing.md, marginBottom: spacing.sm }}>Badges & rewards</Heading>
        <BodyText muted style={{ fontSize: 13, marginBottom: spacing.md }}>
          Earn up to ₹{data.maxRewardInr} in wallet rewards. They apply to memberships billed directly by Shakti Yoga Kendra, not to App Store or Play Store subscriptions
          {data.walletInr > 0 ? ` — your wallet holds ₹${data.walletInr}.` : "."}
        </BodyText>
        <View style={styles.badgeGrid}>
          {data.badges.map((b) => {
            const earned = Boolean(b.earnedAt);
            return (
              <View key={b.key} style={[styles.badge, !earned && { opacity: 0.55 }]} accessible accessibilityLabel={`${b.title}${earned ? ", earned" : ""}`}>
                <BodyText style={{ fontSize: 28 }}>{earned ? b.icon : "🔒"}</BodyText>
                <BodyText style={styles.badgeTitle} numberOfLines={1}>{b.title}</BodyText>
                <BodyText muted style={styles.badgeDesc} numberOfLines={2}>{b.description}</BodyText>
                {b.rewardInr ? (
                  <BodyText style={[styles.reward, earned && { color: colors.primary }]}>{earned ? `+₹${b.rewardInr} earned` : `₹${b.rewardInr} off`}</BodyText>
                ) : null}
              </View>
            );
          })}
        </View>
      </ScrollView>

      <HealthConsentModal
        visible={healthConsent}
        appName={healthAppName}
        onConfirm={connect}
        onCancel={() => setHealthConsent(false)}
      />

      <AchievementModal
        visible={celebrate.length > 0}
        achievements={celebrate.map((b) => ({
          title: b.title,
          description: b.rewardInr ? `${b.description} · ₹${b.rewardInr} added to your wallet` : b.description,
        }))}
        onClose={() => setCelebrate([])}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontSize: 11, letterSpacing: 1.2, fontWeight: "700", marginBottom: 2 },
  weekRow: { flexDirection: "row", justifyContent: "space-between", marginTop: spacing.md },
  weekDay: { alignItems: "center", flex: 1 },
  dot: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  dotSome: { backgroundColor: colors.secondaryLight, borderColor: colors.secondaryLight },
  dotFull: { backgroundColor: colors.primary, borderColor: colors.primary },
  dotText: { fontSize: 12, color: colors.textMuted },
  habitCard: { marginBottom: spacing.md },
  habitHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  habitIcon: { fontSize: 26 },
  habitTitle: { fontWeight: "700", fontSize: 16 },
  habitSub: { fontSize: 13, marginTop: 1 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.borderLight, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  stepper: { flexDirection: "row", gap: spacing.xs },
  stepBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  stepBtnPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.md, minHeight: 32 },
  link: { color: colors.primary, fontSize: 13, fontWeight: "600" },
  manualRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md, alignItems: "center" },
  input: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.control, paddingHorizontal: spacing.md, paddingVertical: 10, fontSize: 15, color: colors.text, backgroundColor: colors.white },
  badgeGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  badge: { width: "48%", flexGrow: 1, backgroundColor: colors.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.borderLight, padding: spacing.md },
  badgeTitle: { fontWeight: "700", marginTop: spacing.xs },
  badgeDesc: { fontSize: 12, marginTop: 2 },
  reward: { fontSize: 12, fontWeight: "700", color: colors.secondary, marginTop: spacing.xs },
});
