import React, { useEffect, useState } from "react";
import { ScrollView, View, Switch, StyleSheet, Alert } from "react-native";
import { Screen, BodyText, Card, Button, Heading } from "@/components/ui";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useAuth } from "@/context/AuthContext";
import { api, ApiError } from "@/lib/api";
import { isAppLockOn, setAppLock, biometricAvailable, authenticateIfLocked, BIOMETRIC_LABEL, PASSCODE_LABEL } from "@/lib/appLock";
import { spacing, colors } from "@/theme";

export default function AccountSecurityScreen() {
  const { user } = useAuth();
  const [sendingReset, setSendingReset] = useState(false);
  const [sentReset, setSentReset] = useState(false);
  const [lock, setLock] = useState(false);
  const [bioOk, setBioOk] = useState(true);
  const [loggingOutOthers, setLoggingOutOthers] = useState(false);

  useEffect(() => {
    isAppLockOn().then(setLock);
    biometricAvailable().then(setBioOk);
  }, []);

  const changePassword = async () => {
    if (!user?.email) return;
    setSendingReset(true);
    try {
      await api.post("/api/auth/forgot-password", { email: user.email }, { anonymous: true });
      setSentReset(true);
    } catch (e) {
      Alert.alert("Couldn't send", e instanceof ApiError ? e.message : "Please try again.");
    } finally {
      setSendingReset(false);
    }
  };

  const logoutOtherSessions = () => {
    Alert.alert(
      "Log out of other devices?",
      "This will end all other active sessions across your web browsers, tablets, and phones. You will remain logged in on this phone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Log out others",
          onPress: async () => {
            setLoggingOutOthers(true);
            try {
              await api.post("/api/auth/logout-all");
              Alert.alert("Logged out elsewhere", "Every other device will need to sign in again.");
            } catch (e) {
              Alert.alert("Couldn't log out other devices", e instanceof ApiError ? e.message : "Please try again.");
            } finally {
              setLoggingOutOthers(false);
            }
          },
        },
      ]
    );
  };

  const toggleLock = async (next: boolean) => {
    if (next && !bioOk) {
      Alert.alert("Set up biometrics first", `Add ${BIOMETRIC_LABEL} or a device ${PASSCODE_LABEL} in your phone's settings.`);
      return;
    }
    if (next) {
      // verify we can actually authenticate before turning it on
      await setAppLock(true);
      const ok = await authenticateIfLocked();
      if (!ok) { await setAppLock(false); return; }
    } else {
      await setAppLock(false);
    }
    setLock(next);
  };

  return (
    <Screen>
      <ScreenHeader title="Account Security" subtitle="Manage your password and signed-in devices." />
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <Card style={{ marginBottom: spacing.md }}>
          <Heading size="sm">Password</Heading>
          <BodyText muted style={{ marginTop: spacing.xs, marginBottom: spacing.md }}>
            {sentReset
              ? `We've emailed a reset link to ${user?.email ?? "your address"}. Open it on any device to set a new password.`
              : "We'll email a secure link to reset your password."}
          </BodyText>
          {!sentReset && (
            <Button variant="outline" loading={sendingReset} onPress={changePassword}>Email me a reset link</Button>
          )}
        </Card>

        <Card style={{ marginBottom: spacing.md }}>
          <Heading size="sm">Signed in elsewhere</Heading>
          <BodyText muted style={{ marginTop: spacing.xs, marginBottom: spacing.md }}>
            Sign out all other devices while keeping this one signed in.
          </BodyText>
          <Button variant="outline" loading={loggingOutOthers} onPress={logoutOtherSessions}>
            Log out of other devices
          </Button>
        </Card>

        <Card>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <BodyText style={{ fontWeight: "700" }}>Biometric app lock</BodyText>
              <BodyText muted style={{ fontSize: 13 }}>Require {BIOMETRIC_LABEL} or your {PASSCODE_LABEL} to open the app.</BodyText>
            </View>
            <Switch value={lock} onValueChange={toggleLock} trackColor={{ true: colors.primary }} />
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
