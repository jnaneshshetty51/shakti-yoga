import React, { useMemo, useState } from "react";
import { ScrollView, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { Screen, BodyText, Button, Card, Heading, LoadingView, EmptyState } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { useResource } from "@/lib/useResource";
import { FAQ_GROUPS, searchClientFaqs, type FaqGroup } from "@/lib/client-faq";
import { colors, radius, spacing } from "@/theme";

interface PublicFaq { id: string; question: string; answer: string }

const guideActions: Partial<Record<FaqGroup, { route: "/profile" | "/classes" | "/family" | "/therapy" | "/membership"; label: string }>> = {
  account: { route: "/profile", label: "Open profile" },
  classes: { route: "/classes", label: "Open classes" },
  family: { route: "/family", label: "Open Family Plan" },
  therapy: { route: "/therapy", label: "Open My Therapy" },
  billing: { route: "/membership", label: "Open membership" },
};
const shortcuts = [
  { label: "Join class", query: "join class" },
  { label: "Family invite", query: "family invite" },
  { label: "Invoice", query: "invoice" },
];

export default function FaqScreen() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource(
    () => user ? Promise.resolve([] as PublicFaq[]) : api.get<PublicFaq[]>("/api/content/faqs"), [Boolean(user)],
  );
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<FaqGroup | "all">("all");
  const rows = useMemo(() => user
    ? searchClientFaqs(query, topic).map((f) => ({ id: f.id, question: f.question, steps: f.steps, group: f.group }))
    : (data ?? []).filter((item) => `${item.question} ${item.answer}`.toLowerCase().includes(query.trim().toLowerCase()))
        .map((f) => ({ id: f.id, question: f.question, steps: [f.answer], group: undefined })),
    [user, data, query, topic],
  );

  return (
    <Screen>
      <ScreenHeader title="Help & FAQ" subtitle="Find the next step for classes, plans and payments." />
      {!user && loading ? <LoadingView label="Loading help…" /> : !user && error
        ? <EmptyState title="Couldn’t load help" subtitle={error} onRetry={reload} />
        : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <Card style={styles.searchCard}>
            <Heading size="sm">What do you need help with?</Heading>
            <View style={styles.searchRow}>
              <Ionicons name="search-outline" size={20} color={colors.muted} />
              <TextInput accessibilityLabel="Search FAQs" autoCorrect={false} value={query} onChangeText={setQuery}
                placeholder="Try “Family invite” or “invoice”" placeholderTextColor={colors.muted} returnKeyType="search" style={styles.search} />
              {query ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" style={styles.clear} onPress={() => setQuery("")}>
                <Ionicons name="close" size={20} color={colors.primary} />
              </Pressable> : null}
            </View>
            {user && !query.trim() && <View style={styles.chips}>
              {shortcuts.map((s) => <Pressable accessibilityRole="button" key={s.label} style={styles.chip}
                onPress={() => { setTopic("all"); setQuery(s.query); }}><BodyText style={styles.chipText}>{s.label}</BodyText></Pressable>)}
            </View>}
          </Card>
          {user && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topicList}>
            {[{ id: "all" as const, title: "All topics" }, ...FAQ_GROUPS].map(({ id, title }) =>
              <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: id === topic }}
                onPress={() => { setTopic(id); setOpen(null); }} style={[styles.chip, id === topic && styles.active]}>
                <BodyText style={[styles.chipText, id === topic && { color: colors.white }]}>{title}</BodyText>
              </Pressable>)}
          </ScrollView>}
          <BodyText muted style={styles.result}>{rows.length} {rows.length === 1 ? "guide" : "guides"}</BodyText>
          {rows.length === 0 ? <EmptyState title="No matching guides" subtitle="Try a shorter phrase or search all topics."
            retryLabel="Clear search and filters" onRetry={() => { setQuery(""); setTopic("all"); }} /> :
            rows.map((f) => {
              const expanded = open === f.id;
              const action = f.group ? guideActions[f.group] : undefined;
              return <Card key={f.id} style={styles.answerCard}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
                  onPress={() => setOpen(expanded ? null : f.id)} style={styles.row}>
                  <BodyText style={{ fontWeight: "700", flex: 1 }}>{f.question}</BodyText>
                  <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                </Pressable>
                {expanded && <View style={styles.answer}>
                  {f.steps.map((step, i) => <View key={i} style={styles.step}>
                    {f.steps.length > 1 && <BodyText style={styles.number}>{i + 1}.</BodyText>}
                    <BodyText muted style={{ flex: 1 }}>{step}</BodyText>
                  </View>)}
                  {action && <Button variant="ghost" onPress={() => router.push(action.route)}>{action.label}</Button>}
                </View>}
              </Card>;
            })}
          <Card style={{ marginTop: spacing.lg }}>
            <Heading size="sm">Still need help?</Heading>
            <Button variant="outline" style={{ marginTop: spacing.sm }} onPress={() => router.push(user ? "/support" : "/contact")}>
              {user ? "Message support" : "Contact Shakti"}
            </Button>
          </Card>
        </ScrollView>}
    </Screen>
  );
}

const styles=StyleSheet.create({
  content:{padding:spacing.lg,paddingBottom:spacing.xxl},
  searchCard:{backgroundColor:colors.sage,marginBottom:spacing.md},
  searchRow:{flexDirection:"row",alignItems:"center",gap:spacing.sm,marginTop:spacing.sm,paddingHorizontal:spacing.md,minHeight:48,backgroundColor:colors.white,borderRadius:radius.control,borderColor:colors.border,borderWidth:1},
  search:{flex:1,minWidth:0,minHeight:46,color:colors.text,fontSize:15,paddingVertical:spacing.sm},
  clear:{minHeight:44,minWidth:44,alignItems:"center",justifyContent:"center"},
  chips:{flexDirection:"row",gap:spacing.sm,paddingVertical:spacing.xs,flexWrap:"wrap"},
  topicList:{flexDirection:"row",gap:spacing.sm,paddingVertical:spacing.xs},
  chip:{backgroundColor:colors.surface,borderRadius:radius.pill,borderColor:colors.border,borderWidth:1,minHeight:44,paddingHorizontal:spacing.md,justifyContent:"center"},
  active:{backgroundColor:colors.primary,borderColor:colors.primary},
  chipText:{fontSize:13,fontWeight:"600"},
  result:{fontSize:13,marginTop:spacing.md,marginBottom:spacing.sm},
  answerCard:{paddingVertical:spacing.xs,marginBottom:spacing.sm},
  row:{flexDirection:"row",alignItems:"center",gap:spacing.sm,minHeight:52,paddingVertical:spacing.sm},
  answer:{borderTopWidth:1,borderTopColor:colors.border,paddingTop:spacing.md,paddingBottom:spacing.sm,gap:spacing.sm},
  step:{flexDirection:"row",alignItems:"flex-start",gap:spacing.sm},
  number:{fontWeight:"700",color:colors.primary},
});
