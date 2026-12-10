import React, { useState } from "react";
import { ScrollView, View, TextInput, Image, StyleSheet } from "react-native";
import { Link } from "expo-router";
import { Screen, Heading, BodyText, Button } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { colors, spacing, radius } from "@/theme";

const logo = require("../../assets/splash.png");

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      // Unauthenticated call — the backend always returns a generic message
      // regardless of whether the email matched an account.
      await api.post<{ message: string }>(
        "/api/auth/forgot-password",
        { email: email.trim().toLowerCase() },
        { anonymous: true },
      );
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't send the reset link. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <Screen>
        <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <Image source={logo} style={styles.logo} resizeMode="contain" />
          <Heading size="lg">Check your email</Heading>
          <BodyText muted style={{ marginTop: spacing.sm }}>
            If an account exists for {email.trim() || "that address"}, we&rsquo;ve sent a link to reset your
            password. It&rsquo;s valid for 1 hour.
          </BodyText>
          <Link href="/(auth)/login" style={styles.switchLink}>
            <BodyText style={{ color: colors.primary, fontWeight: "700" }}>Back to log in</BodyText>
          </Link>
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Image source={logo} style={styles.logo} resizeMode="contain" />
        <Heading size="lg">Reset your password</Heading>
        <BodyText muted style={{ marginTop: spacing.xs, marginBottom: spacing.lg }}>
          Enter your email and we&rsquo;ll send you a link to reset it.
        </BodyText>

        {error && <BodyText style={styles.error}>{error}</BodyText>}

        <View style={styles.field}>
          <BodyText style={styles.label}>Email</BodyText>
          <TextInput
            accessibilityLabel="Email"
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor={colors.muted}
          />
        </View>

        <Button onPress={submit} loading={loading} disabled={!email} style={{ marginTop: spacing.sm }}>
          Send Reset Link
        </Button>

        <Link href="/(auth)/login" style={styles.switchLink}>
          <BodyText muted>Remembered it? <BodyText style={{ color: colors.primary, fontWeight: "700" }}>Log in</BodyText></BodyText>
        </Link>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, padding: spacing.lg, justifyContent: "center" },
  logo: { width: 72, height: 72, alignSelf: "center", marginBottom: spacing.lg },
  field: { marginBottom: spacing.md },
  label: { fontWeight: "700", marginBottom: spacing.xs, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.control,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.white,
  },
  error: { color: colors.danger, marginBottom: spacing.md },
  switchLink: { marginTop: spacing.lg, alignSelf: "center" },
});
