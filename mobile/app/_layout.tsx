import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, View, Image, StyleSheet, Platform, Linking as RNLinking } from "react-native";
import { Stack, useRouter, useSegments, useGlobalSearchParams } from "expo-router";
import * as Linking from "expo-linking";
import Constants from "expo-constants";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import NetInfo from "@react-native-community/netinfo";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { Screen, Heading, BodyText, Button, LoadingView } from "@/components/ui";
import { isAppLockOn, authenticateIfLocked } from "@/lib/appLock";
import { resolveNotificationPath, resolveIncomingUrl, isPublicAuthPath, isPublicRoute } from "@/lib/deepLink";
import { routeAfterAuth } from "@/lib/auth-intent";
import { isVersionBelow } from "@/lib/version";
import { api } from "@/lib/api";
import { initPurchases } from "@/lib/purchases";
import { initCrashReporting, captureException } from "@/lib/crashReporting";
import { colors, spacing } from "@/theme";

const logo = require("../assets/splash.png");

SplashScreen.preventAutoHideAsync().catch(() => {});
// A no-op until EXPO_PUBLIC_REVENUECAT_*_KEY is set — see src/lib/purchases.ts.
initPurchases();
// A no-op until EXPO_PUBLIC_SENTRY_DSN is set — see src/lib/crashReporting.ts.
initCrashReporting();

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Routes a tapped push notification (cold-start or while running) to the right screen. */
function NotificationRouter() {
  const response = Notifications.useLastNotificationResponse();
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const handled = useRef<string | null>(null);
  const pending = useRef<string | null>(null);

  useEffect(() => {
    if (!response || isLoading) return;
    const key = response.notification.request.identifier;
    if (handled.current === key) return;
    handled.current = key;
    const data = response.notification.request.content.data as { url?: string } | undefined;
    const path = resolveNotificationPath(data?.url);
    if (user) setTimeout(() => router.push(path), 0);
    else pending.current = path;
  }, [response, user, isLoading, router]);

  useEffect(() => {
    if (user && !isLoading && pending.current) {
      const path = pending.current;
      pending.current = null;
      setTimeout(() => router.push(path), 0);
    }
  }, [user, isLoading, router]);

  return null;
}

/**
 * Routes an incoming Universal/App Link or shaktiyoga:// URL (cold-start or
 * tapped while running) to the right screen. Mirrors NotificationRouter's
 * pending-queue pattern so a link tapped before login replays after auth.
 */
function UrlRouter() {
  const url = Linking.useURL();
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const handled = useRef<string | null>(null);
  const pending = useRef<string | null>(null);

  useEffect(() => {
    if (!url || isLoading) return;
    if (handled.current === url) return;
    handled.current = url;
    const path = resolveIncomingUrl(url);
    if (path === "/(tabs)") return; // nothing meaningful to route to
    // A referral/reset-password link is for a signed-out visitor — queuing it
    // behind login would mean it never fires for exactly who it's for.
    if (user || isPublicAuthPath(path) || isPublicRoute(path)) setTimeout(() => router.push(path), 0);
    else pending.current = path;
  }, [url, user, isLoading, router]);

  useEffect(() => {
    if (user && !isLoading && pending.current) {
      const path = pending.current;
      pending.current = null;
      setTimeout(() => router.push(path), 0);
    }
  }, [user, isLoading, router]);

  return null;
}

function AuthGate({ children }: { children: ReactNode }) {
  const { user, isLoading, restoreError, retryRestore } = useAuth();
  const segments = useSegments();
  const { next } = useGlobalSearchParams<{ next?: string }>();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    SplashScreen.hideAsync().catch(() => {});
    if (restoreError) return;

    const inAuthGroup = segments[0] === "(auth)";
    // `/` (bare index.tsx, no segments) is a pure "waiting for this redirect"
    // spinner — never a screen a logged-in user should land on and stay put.
    // Cast: expo-router's typed-routes narrows this tuple's length to a
    // literal that (incorrectly) excludes 0 — verified at runtime that a
    // fresh `/` load does produce an empty segments array.
    const atBareIndex = (segments as readonly string[]).length === 0;
    if (!user && !inAuthGroup && !isPublicRoute(`/${segments.join("/")}`)) {
      router.replace("/(auth)/welcome");
    } else if (user && (inAuthGroup || atBareIndex)) {
      router.replace(inAuthGroup ? routeAfterAuth(next) : "/(tabs)");
    }
  }, [user, isLoading, restoreError, segments, router, next]);

  if (restoreError) {
    return (
      <Screen style={styles.crash}>
        <Heading size="md">Couldn't restore your session</Heading>
        <BodyText muted style={{ marginTop: spacing.sm, textAlign: "center" }}>{restoreError}</BodyText>
        <Button loading={isLoading} style={{ marginTop: spacing.lg }} onPress={retryRestore}>Try again</Button>
      </Screen>
    );
  }
  return <>{children}</>;
}

/**
 * Blocks the app with an update prompt if this install is older than the
 * backend's configured minimum. /api/version existed with nothing reading
 * it — no way to force an upgrade if a breaking API change ever shipped.
 * Fails open (never blocks) on a network error — an outage shouldn't lock
 * everyone out of the app.
 */
function VersionGate({ children }: { children: ReactNode }) {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ minSupportedMobileVersion?: string }>("/api/version", { anonymous: true })
      .then((d) => {
        if (cancelled || !d.minSupportedMobileVersion) return;
        const installed = Constants.expoConfig?.version ?? "0.0.0";
        // Blocked case: AuthGate never mounts to hide the splash itself.
        if (isVersionBelow(installed, d.minSupportedMobileVersion)) {
          setBlocked(true);
          SplashScreen.hideAsync().catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!blocked) return <>{children}</>;

  const openStore = () => {
    const url =
      Platform.OS === "android"
        ? "https://play.google.com/store/apps/details?id=com.shaktiyoga.app"
        : "https://apps.apple.com/search?term=shakti+yoga";
    RNLinking.openURL(url).catch(() => {});
  };

  return (
    <Screen style={{ alignItems: "center", justifyContent: "center", padding: spacing.xl }}>
      <Image source={logo} style={styles.gateLogo} resizeMode="contain" />
      <Heading size="md">Update required</Heading>
      <BodyText muted style={{ marginTop: spacing.sm, textAlign: "center" }}>
        A new version of Shakti Yoga is required to continue. Please update from the {Platform.OS === "android" ? "Play Store" : "App Store"}.
      </BodyText>
      <Button style={{ marginTop: spacing.lg }} onPress={openStore}>Update now</Button>
    </Screen>
  );
}

/** Biometric app-lock gate — blocks the UI until unlocked, re-locks on background. */
function LockGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { closeFullPlayer, pauseAll } = usePlayer();
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const wentBackground = useRef(false);

  const attempt = async () => {
    setBusy(true);
    const ok = await authenticateIfLocked();
    setBusy(false);
    if (ok) setLocked(false);
  };

  const lock = () => {
    // The full-screen video player is a native Modal, which renders above this overlay
    // regardless of RN z-order — it must be closed and paused before the lock can be trusted.
    closeFullPlayer();
    pauseAll();
    setLocked(true);
  };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- app-lock gate: check on mount + on resume
  useEffect(() => {
    if (!user) { setLocked(false); return; }
    isAppLockOn().then((on) => { if (on) { lock(); attempt(); } });
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background" || s === "inactive") wentBackground.current = true;
      if (s === "active" && wentBackground.current) {
        wentBackground.current = false;
        isAppLockOn().then((on) => { if (on) { lock(); attempt(); } });
      }
    });
    return () => sub.remove();
  }, [user]);

  return (
    <>
      {children}
      {locked && (
        <Screen style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", padding: spacing.xl }}>
          <Image source={logo} style={styles.gateLogo} resizeMode="contain" />
          <Heading size="md">Shakti is locked</Heading>
          <BodyText muted style={{ marginTop: spacing.sm, textAlign: "center" }}>Unlock with Face ID or your passcode.</BodyText>
          <Button loading={busy} style={{ marginTop: spacing.lg }} onPress={attempt}>Unlock</Button>
        </Screen>
      )}
    </>
  );
}

/**
 * Top-level error boundary — catches any render/lifecycle error thrown by the
 * provider tree below it and shows a friendly recovery screen instead of a
 * hard crash. "Try again" just resets the boundary's own state, which is
 * usually enough (a transient bad state); if the same screen keeps throwing,
 * that's a real bug that needs a code fix, not a reload button.
 */
class ErrorBoundary extends React.Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Unhandled error in app tree:", error, info.componentStack);
    captureException(error, { componentStack: info.componentStack ?? undefined });
  }

  reset = () => this.setState({ error: null });

  render() {
    if (this.state.error) {
      return (
        <Screen style={styles.crash}>
          <Image source={logo} style={styles.gateLogo} resizeMode="contain" />
          <Heading size="md" style={{ textAlign: "center" }}>Something went wrong</Heading>
          <BodyText muted style={{ marginTop: spacing.sm, textAlign: "center" }}>
            An unexpected error occurred. You can try again — if it keeps happening, close and reopen the app.
          </BodyText>
          <Button style={{ marginTop: spacing.lg }} onPress={this.reset}>Try again</Button>
        </Screen>
      );
    }
    return this.props.children;
  }
}

/** App-wide "you're offline" banner — shown whenever connectivity drops, hidden once it returns. */
function OfflineBanner() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setOffline(state.isConnected === false || state.isInternetReachable === false);
    });
    return () => unsubscribe();
  }, []);

  if (!offline) return null;

  return (
    <View style={styles.offlineBanner}>
      <BodyText style={styles.offlineText}>You&rsquo;re offline — some features may not work.</BodyText>
    </View>
  );
}

import { PlayerProvider, usePlayer } from "@/context/PlayerContext";
import { MiniPlayerBar } from "@/components/MiniPlayerBar";
import { FullPlayerModal } from "@/components/FullPlayerModal";

export default function RootLayout() {
  // The static export cannot see browser session storage or the URL query.
  // Mount the navigator after hydration so it starts with the actual route.
  const [ready, setReady] = useState(Platform.OS !== "web");
  useEffect(() => { setReady(true); }, []);

  if (!ready) {
    return (
      <SafeAreaProvider>
        <Screen><LoadingView /></Screen>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <VersionGate>
          <AuthProvider>
            <AuthGate>
              {/* PlayerProvider wraps LockGate (not the other way around) so the lock gate can
                  reach usePlayer() and stop/hide anything playing before it shows the lock screen. */}
              <PlayerProvider>
                <LockGate>
                  <StatusBar style="dark" />
                  {Platform.OS !== "web" && <NotificationRouter />}
                  <UrlRouter />
                  <OfflineBanner />
                  <Stack screenOptions={{ headerShown: false }} />
                  <MiniPlayerBar />
                  <FullPlayerModal />
                </LockGate>
              </PlayerProvider>
            </AuthGate>
          </AuthProvider>
        </VersionGate>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  crash: { alignItems: "center", justifyContent: "center", padding: spacing.xl },
  gateLogo: { width: 80, height: 80, marginBottom: spacing.lg },
  offlineBanner: { backgroundColor: colors.text, paddingVertical: spacing.xs, paddingHorizontal: spacing.md },
  offlineText: { color: colors.white, textAlign: "center", fontSize: 12, fontWeight: "700" },
});
