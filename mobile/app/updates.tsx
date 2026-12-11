import React from "react";
import { FlatList, Pressable, View, StyleSheet, RefreshControl, Image } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { Ionicons } from "@expo/vector-icons";
import { Screen, BodyText, Card, LoadingView, EmptyState } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { api } from "@/lib/api";
import { mediaUri } from "@/lib/media";
import { useResource } from "@/lib/useResource";
import { colors, spacing, radius } from "@/theme";

interface UpdateItem {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  imageUrl: string | null;
  hasVideo: boolean;
  publishedAt: string | null;
  url: string;
}

/** "Recent updates" — the same news articles shown on the shaktiyoga.in homepage (Admin → Content → Recent Updates). */
export default function UpdatesScreen() {
  const { data, loading, error, reload } = useResource(() => api.get<{ updates: UpdateItem[] }>("/api/updates"), []);

  return (
    <Screen>
      <ScreenHeader title="News & Updates" subtitle="Notices and news from the studio." />
      {loading && !data ? (
        <LoadingView />
      ) : error && !data ? (
        <EmptyState title="Couldn't load updates" subtitle={error} onRetry={reload} />
      ) : (
        <FlatList
          data={data?.updates ?? []}
          keyExtractor={(u) => u.id}
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={colors.primary} />}
          ListEmptyComponent={<EmptyState title="No updates yet" subtitle="Class changes and studio notices will appear here." />}
          renderItem={({ item }) => {
            const img = mediaUri(item.imageUrl);
            return (
              <Pressable
                onPress={() => WebBrowser.openBrowserAsync(item.url).catch(() => {})}
                accessibilityRole="link"
                accessibilityLabel={`Read: ${item.title}`}
              >
                <Card style={{ padding: 0, overflow: "hidden" }}>
                  {img ? <Image source={{ uri: img }} style={styles.image} accessibilityIgnoresInvertColors /> : null}
                  <View style={{ padding: spacing.md }}>
                    {item.publishedAt ? (
                      <BodyText muted style={styles.date}>
                        {new Date(item.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                        {item.hasVideo ? " · Video" : ""}
                      </BodyText>
                    ) : null}
                    <BodyText style={styles.title}>{item.title}</BodyText>
                    <BodyText muted style={{ fontSize: 14, marginTop: 4 }} numberOfLines={3}>{item.excerpt}</BodyText>
                    <View style={styles.more}>
                      <BodyText style={{ color: colors.primary, fontWeight: "600", fontSize: 13 }}>Read more</BodyText>
                      <Ionicons name="arrow-forward" size={14} color={colors.primary} />
                    </View>
                  </View>
                </Card>
              </Pressable>
            );
          }}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  image: { width: "100%", aspectRatio: 16 / 9, backgroundColor: colors.sage, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  date: { fontSize: 12, letterSpacing: 0.5, marginBottom: 2 },
  title: { fontSize: 17, fontWeight: "700", color: colors.text },
  more: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: spacing.sm },
});
