import React, { useCallback, useEffect, useRef } from "react";
import { View, ScrollView, RefreshControl, StyleSheet, AppState } from "react-native";
import { Link, useFocusEffect } from "expo-router";
import { Screen, Heading, BodyText, Card, Badge, Button, LoadingView, EmptyState, PageIntro } from "@/components/ui";
import { SessionBalanceCard } from "@/components/SessionBalanceCard";
import { TherapyScheduleView } from "@/components/TherapyScheduleView";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { useResource } from "@/lib/useResource";
import { useJoin } from "@/lib/useJoin";
import { formatClassTime, formatDay } from "@/lib/format";
import { colors, spacing } from "@/theme";
import type { ClassesResponse, ClassView } from "@/lib/types";

/** "Opens in 12 min" / "Opens at 6:45 PM" / "Ended" — derived from the real
 *  join-window the server computed, never a hardcoded guess (that previously
 *  said "30 min" while the server actually enforced 15, and separately never
 *  distinguished "hasn't opened yet" from "already over"). */
function statusLabel(item: ClassView): string {
  if (new Date(item.endsAt).getTime() + 15 * 60_000 < Date.now()) return "Ended";
  const minutesUntil = Math.round((new Date(item.joinOpensAt).getTime() - Date.now()) / 60_000);
  if (minutesUntil <= 0) return "Opens shortly";
  if (minutesUntil <= 90) return `Opens in ${minutesUntil} min`;
  return `Opens ${formatClassTime(item.joinOpensAt)}`;
}

function ClassCard({ item, onChanged }: { item: ClassView; onChanged: () => void }) {
  const { joiningId, leavingId, joinClass, leaveClass } = useJoin();
  const canLeave = item.attended && item.status !== "Cancelled" && new Date(item.endsAt).getTime() > Date.now();
  return (
    <Card style={styles.card}>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs }}>
        <BodyText style={{ fontWeight: "700" }}>{item.batchName}</BodyText>
        {item.openAccess && <Badge tone="success">Free</Badge>}
        {item.isSubstitute && <Badge tone="warning">Substitute</Badge>}
      </View>
      <BodyText muted style={{ marginBottom: spacing.sm }}>
        {formatClassTime(item.startsAt)} · {item.teacher}
      </BodyText>
      <Button
        variant={item.joinable ? "primary" : "outline"}
        disabled={!item.joinable}
        loading={joiningId === item.id}
        onPress={async () => { if (await joinClass(item.id)) onChanged(); }}
      >
        {item.status === "Cancelled" ? "Cancelled" : item.joinable ? "Join Google Meet" : statusLabel(item)}
      </Button>
      {canLeave && (
        <Button
          variant="ghost"
          loading={leavingId === item.id}
          onPress={async () => {
            if (await leaveClass(item.id)) onChanged();
          }}
          style={{ marginTop: spacing.xs }}
        >
          Leave class
        </Button>
      )}
    </Card>
  );
}

export default function ClassesScreen() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource(() => api.get<ClassesResponse>("/api/classes"), []);

  const nextBoundary = (data?.today ?? []).map((entry) => new Date(entry.joinOpensAt).getTime())
    .filter((stamp) => Number.isFinite(stamp) && stamp > Date.now())
    .sort((a, b) => a - b)[0];
  useEffect(() => {
    if (nextBoundary == null) return;
    const timer = setTimeout(reload, Math.max(250, nextBoundary - Date.now() + 250));
    return () => clearTimeout(timer);
  }, [nextBoundary, reload]);
  const alreadyFocused = useRef(false);
  useFocusEffect(useCallback(() => {
    if (alreadyFocused.current) reload();
    alreadyFocused.current = true;
    const listener = AppState.addEventListener("change", (state) => { if (state === "active") reload(); });
    return () => listener.remove();
  }, [reload]));

  if (user?.role === "member_therapy") {
    return (
      <Screen>
        <PageIntro title="My Therapy" subtitle="Your upcoming one-to-one sessions." />
        <TherapyScheduleView />
      </Screen>
    );
  }

  const access = data?.access;

  return (
    <Screen>
      <PageIntro title="Classes" subtitle="Live group yoga · times shown in your device’s time zone" />
      {loading && !data ? (
        <LoadingView label="Loading your timetable…" />
      ) : error ? (
        <EmptyState title="Couldn't load the timetable" subtitle={error} onRetry={reload} />
      ) : !data || !access?.ok ? (
        <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
          <Card>
            <Heading size="sm">
              {access && !access.ok && access.outOfSessions
                ? "You're out of sessions"
                : "No class access"}
            </Heading>
            <BodyText muted style={{ marginTop: spacing.xs, marginBottom: access && !access.ok && (access.outOfSessions || access.paywall) ? spacing.md : 0 }}>
              {access && !access.ok ? access.reason : "Join Shakti to access the daily class timetable."}
            </BodyText>
            {/* Both gates lead to the same place: the server's reason already
                says whether it's an exhausted cycle, an expired plan, or a
                Starter weekly cap. */}
            {access && !access.ok && (access.outOfSessions || access.paywall) ? (
              <Link href="/subscribe" asChild><Button>View Plans</Button></Link>
            ) : null}
          </Card>
          {access && !access.ok && <SessionBalanceCard balance={access.sessionBalance} style={{ marginTop: spacing.md }} />}
          {data && [...data.today, ...data.upcoming].some((item) => item.openAccess) && (
            <View style={{ marginTop: spacing.lg }}>
              <Heading size="sm" style={{ marginBottom: spacing.sm }}>Open classes</Heading>
              {[...data.today, ...data.upcoming].filter((item) => item.openAccess).map((item) => (
                <View key={item.id}>
                  <BodyText muted style={{ marginBottom: spacing.xs }}>{formatDay(item.startsAt)}</BodyText>
                  <ClassCard item={item} onChanged={reload} />
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ padding: spacing.lg }} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}>
          <SessionBalanceCard balance={access.sessionBalance} style={{ marginBottom: spacing.md }} />
          <Heading size="sm" style={{ marginBottom: spacing.sm }}>Today</Heading>
          {data.today.length === 0 ? (
            <BodyText muted style={{ marginBottom: spacing.lg }}>No more classes today.</BodyText>
          ) : (
            data.today.map((c) => <ClassCard key={c.id} item={c} onChanged={reload} />)
          )}

          {data.upcoming.length > 0 && (
            <>
              <Heading size="sm" style={{ marginTop: spacing.md, marginBottom: spacing.sm }}>Upcoming</Heading>
              {data.upcoming.map((c) => (
                <View key={c.id} style={styles.upcomingRow}>
                  <BodyText style={{ fontWeight: "700" }}>{formatDay(c.startsAt)}</BodyText>
                  <BodyText muted>{c.batchName} · {formatClassTime(c.startsAt)} · {c.teacher}</BodyText>
                </View>
              ))}
            </>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.sm },
  upcomingRow: { paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
