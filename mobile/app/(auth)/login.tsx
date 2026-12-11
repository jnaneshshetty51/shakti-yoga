import React, { useState } from "react";
import { ScrollView, View, TextInput, Image, StyleSheet } from "react-native";
import { Link, useLocalSearchParams } from "expo-router";
import { Screen, Heading, BodyText, Button } from "@/components/ui";
import { useAuth, ApiError } from "@/context/AuthContext";
import { getAuthIntent, authIntentHint } from "@/lib/auth-intent";
import { colors, spacing, radius } from "@/theme";

const logo = require("../../assets/splash.png");

export default function LoginScreen() {
  const { login, sessionMessage, clearSessionMessage } = useAuth();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const intent = getAuthIntent(next);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(sessionMessage);

  // Show the session-expiry notice once, then clear it so it doesn't
  // reappear after a subsequent unrelated login error or re-visit.
  React.useEffect(() => {
    if (sessionMessage) clearSessionMessage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      await login(email.trim().toLowerCase(), password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't log in. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Image source={logo} style={styles.logo} resizeMode="contain" accessible={false} />
        <Heading size="lg">Welcome back</Heading>
        <BodyText muted style={{ marginTop: spacing.xs, marginBottom: spacing.lg }}>
          Log in to continue your practice.
        </BodyText>

        {intent && <BodyText muted style={{ marginBottom: spacing.md }}>{authIntentHint(intent)}</BodyText>}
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
            autoComplete="username"
            returnKeyType="next"
            placeholder="you@example.com"
            placeholderTextColor={colors.muted}
          />
        </View>
        <View style={styles.field}>
          <BodyText style={styles.label}>Password</BodyText>
          <TextInput
            accessibilityLabel="Password"
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            autoComplete="current-password"
            returnKeyType="go"
            onSubmitEditing={() => { if (email && password && !loading) void submit(); }}
            placeholder="••••••••"
            placeholderTextColor={colors.muted}
          />
          <Button variant="ghost" accessibilityState={{ selected: showPassword }} onPress={() => setShowPassword(!showPassword)} style={{ alignSelf: "flex-end" }}>
            {showPassword ? "Hide password" : "Show password"}
          </Button>
        </View>

        <Button onPress={submit} loading={loading} disabled={!email || !password} style={{ marginTop: spacing.sm }}>
          Log In
        </Button>

        <Link href={{ pathname: "/(auth)/forgot-password", params: intent ? { next: intent } : {} }} style={styles.switchLink}>
          <BodyText muted style={{ fontSize: 13 }}>Forgot password?</BodyText>
        </Link>

        <Link href={{ pathname: "/(auth)/signup", params: intent ? { next: intent } : {} }} style={styles.switchLink}>
          <BodyText muted>Don&rsquo;t have an account? <BodyText style={{ color: colors.primary, fontWeight: "700" }}>Sign up</BodyText></BodyText>
        </Link>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, padding: spacing.lg, justifyContent: "center", alignItems: "stretch" },
  logo: { width: 80, height: 80, alignSelf: "center", marginBottom: spacing.lg },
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
