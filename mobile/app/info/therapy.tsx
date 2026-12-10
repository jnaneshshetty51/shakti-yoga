import React from "react";
import { ScrollView } from "react-native";
import { router } from "expo-router";
import { Screen, Heading, BodyText, Button, EmptyState, LoadingView } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { PlanList, type PlanRung } from "@/components/PlanList";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { useResource } from "@/lib/useResource";
import { spacing } from "@/theme";

export default function TherapyInfoScreen() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource(() => api.get<{ plans: PlanRung[] }>("/api/plans"), []);
  const plans = (data?.plans ?? []).filter((p) => p.key.startsWith("therapy"));

  return (
    <Screen>
      <ScreenHeader title="Yoga Therapy" />
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <Heading size="lg">One-to-one, for a real concern</Heading>
        <BodyText muted style={{ marginTop: spacing.sm }}>
          A structured assessment, a consultation, and an assigned therapist who plans and monitors every session.
          Yoga Therapy includes up to 20 personal 1:1 sessions a month (240 on the annual plan), plus every
          Everyday Yoga class. There is no free trial — it starts with an assessment.
        </BodyText>

        <Heading size="sm" style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>Plans</Heading>
        {loading ? <LoadingView /> : error ? <EmptyState title="Couldn’t load plans" subtitle={error} onRetry={reload} /> : <PlanList plans={plans} />}

        <Button variant="outline" style={{ marginTop: spacing.lg }} onPress={() => router.push("/book-consult")}>
          Book a Free Consultation
        </Button>
        <Button style={{ marginTop: spacing.sm }} onPress={() => router.push(user ? "/therapy-intake" : "/(auth)/signup")}>
          Begin Yoga Therapy Assessment
        </Button>
      </ScrollView>
    </Screen>
  );
}
