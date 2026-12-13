import React, { type ReactNode } from "react";
import {
  View,
  Text as RNText,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  Platform,
  type ViewStyle,
  type PressableProps,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, spacing, radius, shadows } from "@/theme";

export function Screen({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <SafeAreaView style={[styles.screen, style]} edges={["top", "left", "right"]}>
      {children}
    </SafeAreaView>
  );
}

export function Heading({ children, style, size = "lg" }: { children: ReactNode; style?: StyleProp<TextStyle>; size?: "sm" | "md" | "lg" | "xl" }) {
  const fontSize = { sm: 16, md: 20, lg: 26, xl: 32 }[size];
  return <RNText accessibilityRole="header" style={[{ fontSize, lineHeight: fontSize + 6, fontWeight: "700", color: colors.primary, letterSpacing: size === "lg" || size === "xl" ? -0.6 : 0 }, style]}>{children}</RNText>;
}

export function BodyText({
  children,
  style,
  muted = false,
  numberOfLines,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  muted?: boolean;
  numberOfLines?: number;
}) {
  return (
    <RNText numberOfLines={numberOfLines} style={[styles.body, muted && { color: colors.muted }, style]}>
      {children}
    </RNText>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

interface ButtonProps extends Omit<PressableProps, "children" | "style" | "disabled"> {
  children: ReactNode;
  variant?: "primary" | "secondary" | "outline" | "ghost";
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const Button = React.forwardRef<View, ButtonProps>(function Button(
  { children, onPress, variant = "primary", disabled, loading, style, ...pressableProps },
  ref,
) {
  const isDisabled = disabled || loading;
  const [focused, setFocused] = React.useState(false);
  const textColor = variant === "outline" ? colors.primary : variant === "ghost" ? colors.muted : colors.white;
  return (
    <Pressable
      {...pressableProps}
      ref={ref}
      accessibilityRole={pressableProps.accessibilityRole ?? "button"}
      accessibilityState={{ ...pressableProps.accessibilityState, disabled: Boolean(isDisabled), busy: Boolean(loading) }}
      disabled={isDisabled}
      onFocus={(event) => { setFocused(true); pressableProps.onFocus?.(event); }}
      onBlur={(event) => { setFocused(false); pressableProps.onBlur?.(event); }}
      onPress={isDisabled ? undefined : onPress}
      style={({ pressed }) => [
        styles.button,
        variant === "primary" && { backgroundColor: colors.primary },
        variant === "secondary" && { backgroundColor: colors.secondaryControl },
        variant === "outline" && { backgroundColor: "transparent", borderWidth: 1.5, borderColor: colors.primary },
        variant === "ghost" && { backgroundColor: "transparent" },
        isDisabled && { opacity: 0.5 },
        pressed && !isDisabled && { opacity: 0.85 },
        style,
        focused && Platform.OS === "web" && styles.focused,
      ]}
    >
      {loading ? (
        <View style={styles.busyRow}><ActivityIndicator color={textColor} /><RNText style={[styles.buttonText, { color: textColor }]}>{children}</RNText></View>
      ) : (
        <RNText style={[styles.buttonText, { color: textColor }]}>{children}</RNText>
      )}
    </Pressable>
  );
});

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "success" | "warning" | "danger" }) {
  const toneColor = { neutral: colors.muted, success: colors.success, warning: colors.warning, danger: colors.danger }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: `${toneColor}1A`, borderColor: `${toneColor}40` }]}>
      <RNText style={[styles.badgeText, { color: toneColor }]}>{children}</RNText>
    </View>
  );
}

export function EmptyState({
  title,
  subtitle,
  onRetry,
  retryLabel = "Try again",
  icon,
}: {
  title: string;
  subtitle?: string;
  onRetry?: () => void;
  retryLabel?: string;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon} accessible={false}><Ionicons name={icon ?? (onRetry ? "refresh-outline" : "leaf-outline")} size={23} color={colors.primary} /></View>
      <Heading size="sm" style={{ textAlign: "center" }}>{title}</Heading>
      {subtitle && <BodyText muted style={{ textAlign: "center", marginTop: spacing.xs }}>{subtitle}</BodyText>}
      {onRetry && (
        <Button variant="outline" onPress={onRetry} style={{ marginTop: spacing.lg }}>
          {retryLabel}
        </Button>
      )}
    </View>
  );
}

export function LoadingView({ label = "Loading…" }: { label?: string }) {
  return (
    <View style={styles.loading} accessibilityLiveRegion="polite" accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={colors.primary} size="small" />
      <BodyText muted style={styles.loadingLabel}>{label}</BodyText>
    </View>
  );
}

export function PageIntro({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return (
    <View style={styles.intro}>
      <View style={styles.introText}>
        <Heading size="lg">{title}</Heading>
        <BodyText muted style={styles.introSubtitle}>{subtitle}</BodyText>
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { fontSize: 15, color: colors.text, lineHeight: 21 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    ...shadows.card,
  },
  button: {
    minHeight: 48,
    borderRadius: radius.control,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: colors.white, fontWeight: "700", fontSize: 15, letterSpacing: 0.2, textAlign: "center", flexShrink: 1 },
  badge: {
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  badgeText: { fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6 },
  focused: { outlineColor: colors.secondaryControl, outlineWidth: 2, outlineStyle: "solid", outlineOffset: 3 },
  busyRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, maxWidth: "100%" },
  intro: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  introText: { flex: 1 },
  introSubtitle: { marginTop: spacing.xs, fontSize: 14, lineHeight: 19 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg, paddingVertical: spacing.xl },
  emptyIcon: { borderRadius: radius.pill, width: 48, height: 48, backgroundColor: colors.sage, justifyContent: "center", alignItems: "center", marginBottom: spacing.md },
  loadingLabel: { marginTop: spacing.sm, fontSize: 13 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
});
