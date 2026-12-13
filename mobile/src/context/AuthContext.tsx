import React, { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { api, getToken, setToken, setUnauthorizedHandler, ApiError } from "@/lib/api";
import { registerForPush, unregisterForPush } from "@/lib/push";
import { loginPurchases, logoutPurchases } from "@/lib/purchases";
import { setCrashReportingUser, clearCrashReportingUser } from "@/lib/crashReporting";

export type UserRole =
  | "visitor"
  | "member_everyday"
  | "member_starter"
  | "member_therapy"
  | "trial"
  | "admin"
  | "teacher";

export interface AppUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  phone?: string | null;
  country?: string | null;
  timezone?: string;
  avatarUrl?: string | null;
  credits: number;
  tier?: "super" | "staff" | null;
}

interface AuthResponse {
  token: string;
  user: AppUser;
}

interface AuthContextValue {
  user: AppUser | null;
  isLoading: boolean;
  restoreError: string | null;
  retryRestore: () => Promise<void>;
  /** Set when a stored session expires or is revoked — the login
   *  screen surfaces this once, then clears it via `clearSessionMessage`. */
  sessionMessage: string | null;
  clearSessionMessage: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (fields: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    country?: string;
    phone?: string;
    referralCode?: string;
    programInterest?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  const clearSessionMessage = useCallback(() => setSessionMessage(null), []);

  const invalidateSession = useCallback(() => {
    void setToken(null).catch(() => {});
    setUser(null);
    setSessionMessage("Your session expired — please log in again.");
    void logoutPurchases();
    clearCrashReportingUser();
  }, []);

  const restore = useCallback(async () => {
    setIsLoading(true);
    // A keychain read can fail (device locked during a background launch,
    // missing entitlement). Treat it as signed out — if this throws, isLoading
    // never clears and the app sits on the splash screen forever.
    let token: string | null = null;
    try {
      token = await getToken();
    } catch {
      token = null;
    }
    if (!token) {
      setUser(null);
      setRestoreError(null);
      setIsLoading(false);
      return;
    }
    try {
      const data = await api.get<{ user: AppUser | null }>("/api/auth/me");
      setUser(data.user);
      setRestoreError(null);
      if (data.user) {
        void registerForPush();
        void loginPurchases(data.user.id);
        setCrashReportingUser(data.user.id);
      } else {
        invalidateSession();
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Genuine session invalidation (expired/invalid token) — unlike a
        // network hiccup, there's no point retrying with the same token.
        setRestoreError(null);
      } else {
        setRestoreError(err instanceof ApiError ? err.message : "Unable to verify your session. Please try again.");
      }
    } finally {
      setIsLoading(false);
    }
  }, [invalidateSession]);

  useEffect(() => {
    restore();
  }, [restore]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await api.post<AuthResponse>("/api/auth/mobile/login", { email, password }, { anonymous: true });
    await setToken(data.token);
    setUser(data.user);
    void registerForPush();
    void loginPurchases(data.user.id);
    setCrashReportingUser(data.user.id);
  }, []);

  const register = useCallback(async (fields: Parameters<AuthContextValue["register"]>[0]) => {
    const data = await api.post<AuthResponse>("/api/auth/mobile/register", fields, { anonymous: true });
    await setToken(data.token);
    setUser(data.user);
    void registerForPush();
    void loginPurchases(data.user.id);
    setCrashReportingUser(data.user.id);
  }, []);

  const logout = useCallback(async () => {
    // Both need the bearer token — must run before setToken(null). Best-effort:
    // a network hiccup shouldn't block the user from logging out locally, and
    // the session will still expire on its own even if this call fails.
    await unregisterForPush().catch(() => {});
    await api.post("/api/auth/logout").catch(() => {});
    await setToken(null);
    setUser(null);
    void logoutPurchases();
    clearCrashReportingUser();
  }, []);

  // Fires on a 401 from an already-authenticated request — the token itself
  // was rejected (revoked, not just "this one call happened to fail"), so
  // there's no live session left to call unregisterForPush with. AuthGate
  // (app/_layout.tsx) reacts to user becoming null and routes to login.
  useEffect(() => {
    setUnauthorizedHandler(invalidateSession);
    return () => setUnauthorizedHandler(null);
  }, [invalidateSession]);

  const refreshUser = useCallback(async () => {
    try {
      const data = await api.get<{ user: AppUser | null }>("/api/auth/me");
      if (data.user) setUser(data.user);
      else invalidateSession();
    } catch {
      /* keep last-known user on a transient failure */
    }
  }, [invalidateSession]);

  return (
    <AuthContext.Provider
      value={{ user, isLoading, restoreError, retryRestore: restore, sessionMessage, clearSessionMessage, login, register, logout, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}

export { ApiError };
