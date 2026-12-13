import React, { useCallback, useState } from "react";
import { ScrollView, View, Pressable, StyleSheet, Alert } from "react-native";
import { Heading, BodyText, Card, Button, Badge, LoadingView, EmptyState } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useResource } from "@/lib/useResource";
import { useJoin } from "@/lib/useJoin";
import { TherapyProgress } from "@/components/TherapyProgress";
import { colors, spacing, radius } from "@/theme";
import { BOOKING_LABEL } from "@/lib/labels";
import { formatSessionLocal } from "@/lib/therapyTime";
import type { BookingRow } from "@/lib/types";

const STATUS_TONE: Record<BookingRow["status"], "success" | "warning" | "danger" | "neutral"> = {
  PENDING: "warning",
  CONFIRMED: "success",
  COMPLETED: "neutral",
  CANCELLED: "danger",
  NO_SHOW: "danger",
};

interface PlanResponse {
  plan: {
    id: string;
    status: string;
    therapist: { id: string; name: string } | null;
    sessionsPerWeek: number;
    durationMinutes: number;
    daysOfWeek: string;
    startTime: string | null;
  } | null;
  state: string;
  awaitingAssignment?: boolean;
  sessions: {
    id: string;
    date: string;
    localDate: string;
    durationMinutes: number;
    status: string;
    hasMeetingLink: boolean;
  }[];
  timezone: string;
}

/**
 * My-Therapy body, allocation model: the Shakti team assigns the therapist and
 * the weekly schedule — the member never books, reschedules or cancels a slot.
 * Before allocation this shows the "Awaiting Therapist and Schedule
 * Assignment" state (with an enrol button when they haven't enrolled yet).
 */
export function TherapyScheduleView() {
  const { data, loading, error, reload } = useResource<PlanResponse>(() => api.get("/api/therapy/plan"), []);
  const { joiningId, joinBooking } = useJoin();
  const [enrolling, setEnrolling] = useState(false);

  const enrol = useCallback(async () => {
    setEnrolling(true);
    try {
      await api.post("/api/therapy/plan", {});
      reload();
    } catch (e) {
      Alert.alert("Couldn't enrol", e instanceof ApiError ? e.message : "Please try again.");
    } finally {
      setEnrolling(false);
    }
  }, [reload]);

  if (loading) return <LoadingView />;
  if (error) return <EmptyState title="Couldn't load your therapy plan" subtitle={error} onRetry={reload} />;

  if (!data) return null;

  // Not enrolled — the only action is to enrol.
  if (data.state === "NONE") {
    return (
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <Card style={{ padding: spacing.lg, alignItems: "center" }}>
          <Heading size="sm">Start your 1:1 Yoga Therapy plan</Heading>
          <BodyText muted style={{ textAlign: "center", marginTop: spacing.sm }}>
            Enrol and the Shakti team will assign your therapist and fix your weekly session schedule. You don&apos;t pick slots yourself.
          </BodyText>
          <Button loading={enrolling} onPress={enrol} style={{ marginTop: spacing.md, minWidth: 220 }}>
            Enrol for schedule assignment
          </Button>
        </Card>
        <TherapyProgress />
      </ScrollView>
    );
  }

  // Enrolled, waiting for the team to allocate.
  if (data.state === "AWAITING_ASSIGNMENT" && !data.sessions.length) {
    return (
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <Card style={{ borderColor: colors.primary, padding: spacing.lg }}>
          <Heading size="sm">Awaiting Therapist and Schedule Assignment</Heading>
          <BodyText muted style={{ marginTop: spacing.sm }}>
            You&apos;re enrolled. The Shakti team is matching you with a therapist and fixing your weekly session times —
            you&apos;ll get a notification the moment your schedule is ready. No need to book anything.
          </BodyText>
        </Card>
        <TherapyProgress />
      </ScrollView>
    );
  }

  const plan = data.plan;
  const upcoming = data.sessions;
  const paused = plan?.status === "PAUSED";

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
      {!plan && <Button loading={enrolling} onPress={enrol}>Enrol for schedule assignment</Button>}
      {data.state === "AWAITING_ASSIGNMENT" && <BodyText>Awaiting therapist and schedule assignment</BodyText>}
      {plan && data.state !== "AWAITING_ASSIGNMENT" && <Card style={{ marginBottom: spacing.md }}>
        <View style={styles.rowBetween}>
          <BodyText style={{ fontWeight: "700" }}>{plan.therapist?.name ?? "Your therapist"}</BodyText>
          <Badge tone={paused ? "warning" : "success"}>{paused ? "Paused" : "Active"}</Badge>
        </View>
        <BodyText muted style={{ marginTop: spacing.xs }}>
          {paused
            ? "Your plan is paused — sessions resume when the Shakti team reactivates it."
            : `${plan.daysOfWeek} · ${plan.startTime ?? ""} IST · ${plan.durationMinutes} min · ${plan.sessionsPerWeek}/week`}
        </BodyText>
        <BodyText muted style={{ marginTop: spacing.xs, fontSize: 12 }}>
          All times shown in your timezone ({data.timezone}).
        </BodyText>
      </Card>}

      <Heading size="sm" style={{ marginBottom: spacing.sm }}>Upcoming</Heading>
      {upcoming.length === 0 ? (
        <BodyText muted style={{ marginBottom: spacing.lg }}>
          {paused ? "No sessions scheduled while your plan is paused." : "Your next sessions are being scheduled — check back shortly."}
        </BodyText>
      ) : (
        upcoming.map((s) => (
          <Card key={s.id} style={{ marginBottom: spacing.sm }}>
            <View style={styles.rowBetween}>
              <BodyText style={{ fontWeight: "700" }}>{s.localDate}</BodyText>
              <Badge tone={STATUS_TONE[s.status as BookingRow["status"]] ?? "neutral"}>{BOOKING_LABEL[s.status as BookingRow["status"]] ?? s.status}</Badge>
            </View>
            <BodyText muted style={{ marginTop: 2 }}>{s.durationMinutes} min</BodyText>
            {s.hasMeetingLink && (
              <View style={{ marginTop: spacing.sm }}>
                <Button loading={joiningId === s.id} onPress={() => joinBooking(s.id)}>Join</Button>
              </View>
            )}
          </Card>
        ))
      )}

      <BodyText muted style={{ marginTop: spacing.md, fontSize: 12 }}>
        Need to move a session? The Shakti team handles all rescheduling — contact us and we&apos;ll fit you in.
      </BodyText>

      <TherapyProgress />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
