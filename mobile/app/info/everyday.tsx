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

const MEMBER_ROLES = new Set(["member_everyday", "member_starter", "trial"]);

export default function EverydayInfoScreen() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource(() => api.get<{ plans: PlanRung[] }>("/api/plans"), []);
  const plans = (data?.plans ?? []).filter((p) => p.key.startsWith("everyday"));
  const isMember = !!user && MEMBER_ROLES.has(user.role);

  const cta = () => {
    if (!user) return router.push("/(auth)/signup");
    if (isMember) return router.push("/(tabs)/classes");
    return router.push("/subscribe");
  };

  return (
    <Screen>
      <ScreenHeader title="Everyday Yoga" />
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <Heading size="lg">Live classes, every day</Heading>
        <BodyText muted style={{ marginTop: spacing.sm }}>
          Join live classes over Google Meet, in batches timed to your timezone. No booking — turn up to any
          batch that suits you. Each plan&apos;s class allowance is shown below and in Membership.
        </BodyText>

        <Heading size="sm" style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>Plans</Heading>
        {loading ? <LoadingView /> : error ? <EmptyState title="Couldn’t load plans" subtitle={error} onRetry={reload} /> : <PlanList plans={plans} />}

        <Button style={{ marginTop: spacing.lg }} onPress={cta}>
          {!user ? "Start Free Trial" : isMember ? "Go to my classes" : "Subscribe"}
        </Button>
        {!user && (
          <>
            <Heading size="sm" style={{ marginTop: spacing.xl, marginBottom: spacing.xs }}>Explore Shakti</Heading>
            <Button variant="ghost" onPress={() => router.push("/info/therapy")}>Yoga Therapy</Button>
            <Button variant="ghost" onPress={() => router.push("/practices")}>Short practices</Button>
            <Button variant="ghost" onPress={() => router.push("/events")}>Workshops &amp; retreats</Button>
            <Button variant="ghost" onPress={() => router.push("/faq")}>Help &amp; FAQ</Button>
            <Button variant="ghost" onPress={() => router.push("/contact")}>Contact Shakti</Button>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
