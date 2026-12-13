import React, { useState } from "react";
import { FlatList, View, Pressable, StyleSheet, RefreshControl, Alert } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Screen, BodyText, Card, LoadingView, EmptyState } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { api, ApiError } from "@/lib/api";
import { useResource } from "@/lib/useResource";
import { resolveNotificationPath } from "@/lib/deepLink";
import { colors, spacing } from "@/theme";

interface ActivityItem {
  id: string;
  kind: "alert" | "reminder" | "info";
  severity: "high" | "medium" | "low";
  title: string;
  body?: string;
  href: string;
  at: string;
  read: boolean;
}
interface ActivityResponse {
  items: ActivityItem[];
  unreadCount: number;
  seenAt: string | null;
}

const DOT_COLOR: Record<ActivityItem["severity"], string> = {
  high: colors.danger,
  medium: colors.warning,
  low: colors.muted,
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
}

export default function ActivityScreen() {
  const { data, loading, error, reload } = useResource(
    () => api.get<ActivityResponse>("/api/activity"),
    [],
  );
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const markAllRead = async () => {
    setBusy(true);
    try {
      await api.post("/api/activity", { action: "markAllRead" });
      await reload();
    } catch (err) {
      Alert.alert("Couldn't update", err instanceof ApiError ? err.message : "Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async (id: string) => {
    setDismissed((prev) => new Set(prev).add(id));
    try {
      await api.post("/api/activity", { action: "dismiss", id });
    } catch (err) {
      // Roll back the optimistic hide — it wasn't actually dismissed server-side.
      setDismissed((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      Alert.alert("Couldn't dismiss", err instanceof ApiError ? err.message : "Please check your connection and try again.");
    }
  };

  const allItems = (data?.items ?? []).filter((i) => !dismissed.has(i.id));
  const unread = allItems.filter((i) => !i.read).length;
  const items = unreadOnly ? allItems.filter((i) => !i.read) : allItems;

  return (
    <Screen>
      <ScreenHeader title="Notifications" subtitle="Class changes, reminders and messages from Shakti." />
      {allItems.length > 0 && <View style={styles.tools}>
        <View style={styles.filters}>
          {[false, true].map((filter) => <Pressable key={String(filter)} accessibilityRole="button"
            accessibilityState={{ selected: unreadOnly === filter }} onPress={() => setUnreadOnly(filter)}
            style={[styles.chip, unreadOnly === filter && styles.selected]}>
            <BodyText style={{ color: unreadOnly === filter ? colors.white : colors.text, fontSize: 13 }}>
              {filter ? `Unread (${unread})` : "All"}
            </BodyText>
          </Pressable>)}
        </View>
        <Pressable onPress={markAllRead} disabled={busy || unread === 0} style={styles.markAll}
          accessibilityRole="button" accessibilityState={{ disabled: busy || unread === 0, busy }}>
          <BodyText style={{ color: unread ? colors.primary : colors.muted, fontWeight: "700", fontSize: 13 }}>Mark all read</BodyText>
        </Pressable>
      </View>}
      {loading ? (
        <LoadingView />
      ) : error ? (
        <EmptyState title="Couldn't load activity" subtitle={error} onRetry={reload} />
      ) : items.length === 0 ? (
        <EmptyState title={unreadOnly && allItems.length ? "No unread notifications" : "You’re all caught up"}
          subtitle={unreadOnly && allItems.length ? "You can still see earlier reminders under All." : "Reminders about classes, sessions and billing show up here."}
          retryLabel={unreadOnly && allItems.length ? "Show all notifications" : "See upcoming classes"}
          onRetry={unreadOnly && allItems.length ? () => setUnreadOnly(false) : () => router.push("/classes")} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ padding: spacing.lg }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" accessibilityLabel={`${item.read ? "" : "Unread: "}${item.title}`} onPress={() => router.push(resolveNotificationPath(item.href))}>
              <Card style={[styles.card, !item.read && styles.unread]}>
                <View style={[styles.dot, { backgroundColor: DOT_COLOR[item.severity] }]} />
                <View style={{ flex: 1 }}>
                  <BodyText style={{ fontWeight: item.read ? "500" : "700" }}>{item.title}</BodyText>
                  {item.body && (
                    <BodyText muted style={{ fontSize: 13, marginTop: 2 }}>{item.body}</BodyText>
                  )}
                  <BodyText muted style={{ fontSize: 11, marginTop: 4 }}>{relativeTime(item.at)}</BodyText>
                </View>
                <Pressable accessibilityLabel="Dismiss notification" accessibilityRole="button" onPress={(event) => { event.stopPropagation(); void dismiss(item.id); }} hitSlop={10}>
                  <Ionicons name="close" size={16} color={colors.muted} />
                </Pressable>
              </Card>
            </Pressable>
          )}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tools: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: spacing.xs, paddingHorizontal: spacing.lg },
  filters: { flexDirection: "row", gap: spacing.xs },
  chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.sm, borderRadius: 20, backgroundColor: colors.sage },
  selected: { backgroundColor: colors.primary },
  markAll: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.xs },
  card: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  unread: { borderColor: colors.primary },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
});
