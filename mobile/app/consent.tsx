import React, { useCallback, useEffect, useState } from "react";
import { Alert, AppState, Platform, ScrollView, View, Pressable, Linking, StyleSheet } from "react-native";
import * as Notifications from "expo-notifications";
import * as Calendar from "expo-calendar/legacy";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { Screen, BodyText, Card } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { biometricAvailable } from "@/lib/appLock";
import { registerForPush } from "@/lib/push";
import { colors, spacing } from "@/theme";

type State = "granted" | "denied" | "undetermined" | "unavailable";

function Row({
  icon, label, hint, state, onPress,
}: { icon: keyof typeof Ionicons.glyphMap; label: string; hint: string; state: State; onPress: () => void }) {
  const tone = state === "granted" ? colors.success : state === "denied" ? colors.danger : colors.muted;
  const word = { granted: "Allowed", denied: "Blocked", undetermined: "Not asked yet", unavailable: "Not available" }[state];
  return (
    <Pressable onPress={onPress} disabled={state === "unavailable"} accessibilityRole="button" style={styles.row}>
      <Ionicons name={icon} size={20} color={colors.primary} style={{ width: 28 }} />
      <View style={{ flex: 1 }}>
        <BodyText style={{ fontWeight: "700" }}>{label}</BodyText>
        <BodyText muted style={{ fontSize: 12 }}>{hint}</BodyText>
      </View>
      <BodyText style={{ color: tone, fontWeight: "700", fontSize: 12 }}>{word}</BodyText>
    </Pressable>
  );
}

export default function ConsentScreen() {
  const [push, setPush] = useState<State>("undetermined");
  const [cal, setCal] = useState<State>("undetermined");
  const [photos, setPhotos] = useState<State>("undetermined");
  const [bio, setBio] = useState<State>("undetermined");

  const refresh = useCallback(async () => {
    if (Platform.OS === "web") {
      setPush("unavailable"); setCal("unavailable"); setPhotos("unavailable"); setBio("unavailable");
      return;
    }
    const [notification, calendar, photo, biometric] = await Promise.allSettled([
      Notifications.getPermissionsAsync(),
      Calendar.getCalendarPermissionsAsync(),
      ImagePicker.getMediaLibraryPermissionsAsync(),
      biometricAvailable(),
    ]);
    setPush(notification.status === "fulfilled" ? notification.value.status as State : "unavailable");
    setCal(calendar.status === "fulfilled" ? calendar.value.status as State : "unavailable");
    setPhotos(photo.status === "fulfilled" ? photo.value.status as State : "unavailable");
    setBio(biometric.status === "fulfilled" && biometric.value ? "granted" : "unavailable");
  }, []);

  useEffect(() => {
    void refresh();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  const ask = (current: State, request: () => Promise<unknown>) => async () => {
    try {
      if (current === "granted" || current === "denied") await Linking.openSettings();
      else if (current !== "unavailable") await request();
      await refresh();
    } catch {
      Alert.alert("Couldn’t change permission", "Check the permission in your device settings.");
    }
  };

  return (
    <Screen>
      <ScreenHeader title="Consent & Permissions" subtitle="Choose what the app can access on this device." />
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <BodyText muted style={{ marginBottom: spacing.md }}>
          Shakti only asks for what a feature needs. Tap a row to change it — most changes open your phone&rsquo;s settings.
        </BodyText>
        <Card style={{ padding: 0, overflow: "hidden" }}>
          <Row icon="notifications-outline" label="Notifications" hint="Class reminders, support replies, announcements" state={push} onPress={ask(push, registerForPush)} />
          <Row icon="calendar-outline" label="Calendar" hint="Add classes and sessions to your device calendar" state={cal} onPress={ask(cal, Calendar.requestCalendarPermissionsAsync)} />
          <Row icon="image-outline" label="Photos" hint="Set your profile picture" state={photos} onPress={ask(photos, ImagePicker.requestMediaLibraryPermissionsAsync)} />
          <Row icon="finger-print-outline" label="Biometrics" hint="Used for the optional app lock" state={bio} onPress={ask(bio, Linking.openSettings)} />
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row", alignItems: "center", paddingVertical: 14, paddingHorizontal: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
});
