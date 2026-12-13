import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

/**
 * Base URL for the Shakti Yoga backend (the same Next.js app the website runs
 * on — mobile authenticates with `Authorization: Bearer <token>` instead of a
 * cookie; every other route is shared with the web dashboard).
 * Set EXPO_PUBLIC_API_URL in `.env` for local dev against `next dev`.
 */
/** Website links (legal pages, articles, calendar notes) follow the same environment as the API. */
export const SITE_URL = (
  process.env.EXPO_PUBLIC_SITE_URL || process.env.EXPO_PUBLIC_API_URL || "https://shaktiyoga.in"
).replace(/\/+$/, "");
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || SITE_URL).replace(/\/+$/, "");

const TOKEN_KEY = "shakti_session_token";

let cachedToken: string | null | undefined;
let sessionGeneration = 0;
let storageWrite = Promise.resolve();

// expo-secure-store has no web implementation (there's no OS keychain to wrap)
// — the web build falls back to localStorage, same trust model as any other
// bearer-token web app. Native platforms keep using the OS keychain.
async function storageGet(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

async function storageSet(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function storageDelete(key: string): Promise<void> {
  if (Platform.OS === "web") {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function getToken(): Promise<string | null> {
  if (cachedToken !== undefined) return cachedToken;
  const stored = await storageGet(TOKEN_KEY);
  if (cachedToken === undefined) cachedToken = stored;
  return cachedToken;
}

function persistToken(token: string | null): Promise<void> {
  cachedToken = token;
  const write = storageWrite.then(() =>
    token ? storageSet(TOKEN_KEY, token) : storageDelete(TOKEN_KEY),
  );
  storageWrite = write.catch(() => {});
  return write;
}

export function setToken(token: string | null): Promise<void> {
  sessionGeneration += 1;
  return persistToken(token);
}

export class ApiError extends Error {
  status: number;
  /** The parsed response body, so callers can read fields beyond `error`. */
  data: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Route handlers use these tokens for their own logs and admin UIs (they
 * appear ~300 times across src/app/api). On mobile they land straight in an
 * alert, so swap them for a sentence a member can act on. Any specific message
 * a route writes ("Pick a valid date and time slot.") passes through.
 */
const GENERIC_SERVER_ERRORS = new Set([
  "unauthorized",
  "forbidden",
  "not found",
  "internal server error",
  "bad request",
  "method not allowed",
  "failed to load",
]);

function userFacingError(raw: string | undefined, status: number): string {
  const generic = !raw || GENERIC_SERVER_ERRORS.has(raw.trim().toLowerCase());
  if (!generic) return raw;
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You don't have access to this.";
  if (status === 404) return "We couldn't find what you were looking for.";
  if (status === 0 || status >= 500) return "Something went wrong on our side. Please try again.";
  return "Something went wrong. Please try again.";
}

/**
 * Called on a 401 from an authenticated request — i.e. the token this app is
 * holding has been revoked server-side (password reset, admin deactivation)
 * mid-session, not just "this login attempt had the wrong password." Set by
 * AuthContext so it can clear the session; without this, every screen using
 * this token just showed the raw "Unauthorized" error string forever instead
 * of routing back to login.
 */
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  /** Skip attaching the bearer token (login/register calls). */
  anonymous?: boolean;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const generation = sessionGeneration;
  const token = opts.anonymous ? null : await getToken();
  if (!opts.anonymous && generation !== sessionGeneration) {
    throw new ApiError("Your session changed. Please try again.", 409);
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new ApiError("The request timed out. Check your connection and try again.", 0);
    }
    throw new ApiError("You appear to be offline. Check your connection and try again.", 0);
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  if (!opts.anonymous && generation !== sessionGeneration) {
    throw new ApiError("Your session changed. Please try again.", 409);
  }
  // A gateway/proxy error (502, etc.) or an HTML error page isn't JSON — don't
  // let JSON.parse's exception replace a clear "server error" with a raw
  // parser message.
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new ApiError(
        res.ok ? "We got an unexpected answer from our servers. Please try again." : userFacingError(undefined, res.status),
        res.status,
      );
    }
  }

  if (!res.ok) {
    if (res.status === 401 && token && token === cachedToken) onUnauthorized?.();
    throw new ApiError(userFacingError(data?.error as string | undefined, res.status), res.status, data);
  }

  // Some routes (e.g. /api/auth/me) roll the session forward and hand back a
  // fresh token — the app has no cookie jar, so it must persist it itself.
  if (token && token === cachedToken && typeof data?.token === "string") {
    await persistToken(data.token);
    if (generation !== sessionGeneration) {
      throw new ApiError("Your session changed. Please try again.", 409);
    }
  }

  return data as T;
}

export const api = {
  get: <T>(path: string, opts?: Pick<RequestOptions, "anonymous">) => request<T>(path, opts),
  post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...opts, method: "POST", body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: "PATCH", body }),
  del: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  upload: async <T>(path: string, formData: FormData): Promise<T> => {
    const generation = sessionGeneration;
    const token = await getToken();
    if (generation !== sessionGeneration) {
      throw new ApiError("Your session changed. Please try again.", 409);
    }
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);

    let res: Response;
    try {
      res = await fetch(`${API_URL}${path}`, {
        method: "POST",
        headers,
        body: formData,
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new ApiError("The upload timed out. Check your connection and try again.", 0);
      }
      throw new ApiError("Upload failed. Check your connection and try again.", 0);
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text();
    if (generation !== sessionGeneration) {
      throw new ApiError("Your session changed. Please try again.", 409);
    }
    let data: Record<string, unknown> = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        throw new ApiError(
          res.ok ? "We got an unexpected answer from our servers." : userFacingError(undefined, res.status),
          res.status,
        );
      }
    }

    if (!res.ok) {
      if (res.status === 401 && token && token === cachedToken) onUnauthorized?.();
      throw new ApiError(userFacingError(data?.error as string | undefined, res.status), res.status, data);
    }

    return data as T;
  },
};

function guessImageMime(uri: string): string {
  const ext = uri.split("?")[0].split(".").pop()?.toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/jpeg";
}

/**
 * Appends a locally-picked image to a FormData "file" part. Native RN has a fetch/FormData
 * polyfill that knows how to read the special {uri,type,name} object; the web platform (now
 * supported via react-native-web) has no such polyfill and needs a real Blob, fetched from
 * the local blob:/data: URI first.
 */
export async function appendImageFile(
  formData: FormData,
  field: string,
  uri: string,
  mimeType: string | null | undefined,
  filename: string,
): Promise<void> {
  const type = mimeType || guessImageMime(uri);
  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    formData.append(field, blob, filename);
  } else {
    formData.append(field, { uri, type, name: filename } as unknown as Blob);
  }
}

