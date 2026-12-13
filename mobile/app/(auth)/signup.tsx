import React, { useState } from "react";
import { View, Text, TextInput, Image, StyleSheet, ScrollView, Pressable } from "react-native";
import { Link, useLocalSearchParams } from "expo-router";
import { Screen, Heading, BodyText, Button } from "@/components/ui";
import { useAuth, ApiError } from "@/context/AuthContext";
import { openLegal } from "@/lib/legal";
import { getAuthIntent, authIntentHint } from "@/lib/auth-intent";
import { colors, spacing, radius } from "@/theme";

const logo = require("../../assets/splash.png");

function Field({ label, halfWidth, ...props }: { label: string; halfWidth?: boolean } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={[styles.field, halfWidth && styles.halfField]}>
      <BodyText style={styles.label}>{label}</BodyText>
      <TextInput accessibilityLabel={label} style={styles.input} placeholderTextColor={colors.muted} {...props} />
    </View>
  );
}

export default function SignupScreen() {
  const { register } = useAuth();
  const { ref, next } = useLocalSearchParams<{ ref?: string; next?: string }>();
  const intent = getAuthIntent(next);
  const initialRef = typeof ref === "string" ? ref.trim().toUpperCase().slice(0, 24) : "";
  const [referralCode, setReferralCode] = useState(initialRef);
  const [showReferralInput, setShowReferralInput] = useState(Boolean(initialRef));
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = firstName.trim() && lastName.trim() && email.trim() && phone.trim() && password.length >= 8;

  const submit = async () => {
    if (!canSubmit) return;
    setError(null);
    setLoading(true);
    try {
      await register({
        firstName,
        lastName,
        email: email.trim().toLowerCase(),
        password,
        country: country || undefined,
        phone: phone.trim(),
        referralCode: referralCode.trim() || undefined,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't create your account. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
        <Image source={logo} style={styles.logo} resizeMode="contain" />
        <Heading size="lg">Create your account</Heading>
        <BodyText muted style={{ marginTop: spacing.xs, marginBottom: spacing.lg }}>
          You don&rsquo;t have to pick a program yet — explore first if you like.
        </BodyText>

        {intent && <BodyText muted style={{ marginBottom: spacing.md }}>{authIntentHint(intent)}</BodyText>}
        {error && <BodyText style={styles.error}>{error}</BodyText>}

        {initialRef ? (
          <View style={styles.referralBanner}>
            <BodyText style={{ color: colors.primary, fontSize: 13 }}>
              Referral code <BodyText style={{ fontWeight: "700" }}>{initialRef}</BodyText> applied — you&rsquo;ll get a discount on your first membership payment.
            </BodyText>
          </View>
        ) : null}

        <View style={styles.row}>
          <Field label="First name" value={firstName} onChangeText={setFirstName} halfWidth />
          <Field label="Last name" value={lastName} onChangeText={setLastName} halfWidth />
        </View>
        <Field label="Email" autoComplete="email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" />
        <Field label="Mobile number (required)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={40} placeholder="+91 98765 43210" accessibilityHint="Include your country code if outside India." />
        <Field label="Country (optional)" value={country} onChangeText={setCountry} />
        <Field label="Password" autoComplete="new-password" value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 8 characters" />
        <BodyText muted style={{ fontSize: 13, marginBottom: spacing.sm }}>Use at least 8 characters for your password.</BodyText>

        {!showReferralInput ? (
          <Pressable onPress={() => setShowReferralInput(true)} style={{ marginTop: spacing.xs, marginBottom: spacing.sm, alignSelf: "flex-start" }}>
            <BodyText style={{ color: colors.primary, fontSize: 13, fontWeight: "600" }}>+ Have a referral code?</BodyText>
          </Pressable>
        ) : !initialRef ? (
          <Field
            label="Referral code (optional)"
            value={referralCode}
            onChangeText={(t) => setReferralCode(t.toUpperCase().slice(0, 24))}
            autoCapitalize="characters"
            placeholder="e.g. YOGI1234"
          />
        ) : null}

        <BodyText muted style={{ fontSize: 12, marginTop: spacing.xs }}>
          By continuing you agree to Shakti&rsquo;s{" "}
          <Text style={styles.legalLink} onPress={() => openLegal("terms")} accessibilityRole="link">Terms</Text>,{" "}
          <Text style={styles.legalLink} onPress={() => openLegal("privacy")} accessibilityRole="link">Privacy Policy</Text> and{" "}
          <Text style={styles.legalLink} onPress={() => openLegal("refund")} accessibilityRole="link">Refund Policy</Text>.
        </BodyText>

        <Button onPress={submit} loading={loading} disabled={!canSubmit} style={{ marginTop: spacing.md }}>
          Create Account
        </Button>

        <Link href={{ pathname: "/(auth)/login", params: intent ? { next: intent } : {} }} style={styles.switchLink}>
          <BodyText muted>Already have an account? <BodyText style={{ color: colors.primary, fontWeight: "700" }}>Log in</BodyText></BodyText>
        </Link>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  legalLink: { fontSize: 12, color: colors.primary, textDecorationLine: "underline" },
  screen: { padding: spacing.lg },
  logo: { width: 72, height: 72, alignSelf: "center", marginBottom: spacing.md },
  row: { flexDirection: "row", gap: spacing.sm },
  halfField: { flex: 1, minWidth: 0 },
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
  referralBanner: {
    backgroundColor: colors.primary + "1A",
    borderRadius: radius.control,
    padding: spacing.sm,
    marginBottom: spacing.md,
  },
});
