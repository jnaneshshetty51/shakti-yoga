import React, { useState } from "react";
import { ScrollView, View, Pressable, StyleSheet } from "react-native";
import { router } from "expo-router";
import { Screen, Heading, BodyText, Button, Card, EmptyState, LoadingView } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useResource } from "@/lib/useResource";
import { istParts, istYmd } from "@/lib/ist";
import { colors, spacing, radius } from "@/theme";

type SlotResponse = { slots: string[]; source?: "availability" | "default" };

export default function BookConsultScreen() {
  const { user } = useAuth();
  const [date, setDate] = useState(istYmd(new Date(Date.now() + 86_400_000)));
  const [slot, setSlot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const { data, loading, error, reload } = useResource<SlotResponse>(
    () =>
      user
        ? api.get<SlotResponse>(`/api/therapy/slots?date=${date}`)
        : Promise.resolve({ slots: [] } satisfies SlotResponse),
    [date, user?.id],
  );
  const days = Array.from({ length: 10 }, (_, i) => new Date(Date.now() + (i + 1) * 86_400_000));

  const book = async () => {
    if (!slot) return;
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/bookings", { date, slot, type: "CONSULTATION" });
      setDone(true);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Couldn't book that consultation.");
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <Screen>
        <ScreenHeader title="Free Consultation" />
        <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
          <Card>
            <Heading size="md" style={{ marginBottom: spacing.xs }}>Sign in to book</Heading>
            <BodyText muted style={{ marginBottom: spacing.md }}>
              Create an account or log in to book your free 1:1 consultation with a Shakti Yoga Therapist.
            </BodyText>
            <Button onPress={() => router.push("/(auth)/welcome")}>Log in / Sign up</Button>
          </Card>
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader title="Free Consultation" />
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        {done ? (
          <View style={{ alignItems: "center", paddingVertical: spacing.xl }}>
            <Heading size="md" style={{ textAlign: "center" }}>You&rsquo;re booked</Heading>
            <BodyText muted style={{ textAlign: "center", marginTop: spacing.sm }}>
              We&rsquo;ll remind you before it starts. You can find the booking any time under My Therapy.
            </BodyText>
            <Button style={{ marginTop: spacing.lg }} onPress={() => router.replace("/therapy")}>View My Therapy</Button>
          </View>
        ) : (
          <>
            <BodyText muted style={{ marginBottom: spacing.md }}>
              A free 1:1 call to see whether Yoga Therapy is right for you. One consultation per person.
            </BodyText>

            <Heading size="sm" style={{ marginBottom: spacing.sm }}>Choose a day</Heading>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.xs }}>
              {days.map((d) => {
                const k = istYmd(d);
                const { day, weekday } = istParts(d);
                return (
                  <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: date === k }} onPress={() => { setDate(k); setSlot(null); }} style={[styles.day, date === k && styles.on]}>
                    <BodyText style={{ color: date === k ? colors.white : colors.text, fontSize: 12 }}>
                      {weekday}
                    </BodyText>
                    <BodyText style={{ color: date === k ? colors.white : colors.text, fontWeight: "700" }}>{day}</BodyText>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Heading size="sm" style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>Choose a time</Heading>
            {loading ? (
              <LoadingView />
            ) : error ? (
              <EmptyState title="Couldn’t load available times" subtitle={error} onRetry={reload} />
            ) : (data?.slots ?? []).length === 0 ? (
              <BodyText muted>No slots available that day — try another.</BodyText>
            ) : (
              <View style={styles.slots}>
                {data!.slots.map((s) => (
                  <Pressable key={s} accessibilityRole="button" accessibilityState={{ selected: slot === s }} onPress={() => setSlot(s)} style={[styles.slot, slot === s && styles.on]}>
                    <BodyText style={{ color: slot === s ? colors.white : colors.text, fontSize: 13 }}>{s}</BodyText>
                  </Pressable>
                ))}
              </View>
            )}
            {/* /api/therapy/slots returns our standing studio hours (source: "default")
                until a teacher publishes real availability. Say so rather than
                letting them read as confirmed openings. */}
            {data?.source === "default" && (data?.slots ?? []).length > 0 ? (
              <BodyText muted style={{ fontSize: 12, marginTop: spacing.xs }}>
                These are our usual session times. A member of the Shakti team confirms your slot by email.
              </BodyText>
            ) : null}

            {err && <BodyText style={{ color: colors.danger, marginTop: spacing.md }}>{err}</BodyText>}

            <Button style={{ marginTop: spacing.lg }} loading={busy} disabled={!slot} onPress={book}>
              Book Consultation
            </Button>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  day: { alignItems: "center", paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.control, borderWidth: 1, borderColor: colors.border, minWidth: 48 },
  slots: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  slot: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.control, borderWidth: 1, borderColor: colors.border },
  on: { backgroundColor: colors.primary, borderColor: colors.primary },
});
