import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Today's step count from Apple Health (iOS) or Health Connect (Android), for
 * the Daily Habits screen. Read-only — the app never writes health data.
 *
 * The native modules are required lazily and every call is wrapped, so an
 * Expo Go session or a device without Health Connect degrades to manual entry
 * instead of crashing.
 */

export type HealthSource = "apple_health" | "health_connect";

const CONNECTED_KEY = "sy_health_connected";

export const healthSource: HealthSource | null =
  Platform.OS === "ios" ? "apple_health" : Platform.OS === "android" ? "health_connect" : null;

export const healthAppName = Platform.OS === "ios" ? "Apple Health" : "Health Connect";

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/* eslint-disable @typescript-eslint/no-require-imports -- lazy native modules */
function healthKit(): typeof import("@kingstinct/react-native-healthkit") | null {
  if (Platform.OS !== "ios") return null;
  try {
    return require("@kingstinct/react-native-healthkit");
  } catch {
    return null;
  }
}

function healthConnect(): typeof import("react-native-health-connect") | null {
  if (Platform.OS !== "android") return null;
  try {
    return require("react-native-health-connect");
  } catch {
    return null;
  }
}
/* eslint-enable @typescript-eslint/no-require-imports */

/** Can this device provide step data at all? */
export async function healthAvailable(): Promise<boolean> {
  try {
    const hk = healthKit();
    if (hk) return await hk.isHealthDataAvailableAsync();
    const hc = healthConnect();
    if (hc) return (await hc.getSdkStatus()) === hc.SdkAvailabilityStatus.SDK_AVAILABLE;
  } catch {
    /* fall through */
  }
  return false;
}

/** Has the member connected the health app before (so we auto-sync on open)? */
export async function isHealthConnected(): Promise<boolean> {
  return (await AsyncStorage.getItem(CONNECTED_KEY).catch(() => null)) === "1";
}

export async function disconnectHealth(): Promise<void> {
  await AsyncStorage.removeItem(CONNECTED_KEY).catch(() => {});
}

/** Ask for read access to steps. Returns true when we can read. */
export async function connectHealth(): Promise<boolean> {
  try {
    const hk = healthKit();
    if (hk) {
      // HealthKit never reveals whether READ was granted (privacy) — a denied
      // read simply returns no samples, which we show as 0 steps.
      await hk.requestAuthorization({ toRead: ["HKQuantityTypeIdentifierStepCount"] });
      await AsyncStorage.setItem(CONNECTED_KEY, "1");
      return true;
    }
    const hc = healthConnect();
    if (hc) {
      if (!(await hc.initialize())) return false;
      const granted = await hc.requestPermission([{ accessType: "read", recordType: "Steps" }]);
      const ok = granted.some((p) => "recordType" in p && p.recordType === "Steps" && p.accessType === "read");
      if (ok) await AsyncStorage.setItem(CONNECTED_KEY, "1");
      return ok;
    }
  } catch (e) {
    console.warn("[health] connect failed", e);
  }
  return false;
}

/** Total steps so far today, or null if unavailable. */
export async function readTodaySteps(): Promise<number | null> {
  const start = startOfToday();
  const end = new Date();
  try {
    const hk = healthKit();
    if (hk) {
      const res = await hk.queryStatisticsForQuantity("HKQuantityTypeIdentifierStepCount", ["cumulativeSum"], {
        filter: { date: { startDate: start, endDate: end } },
        unit: "count",
      });
      return Math.round(res.sumQuantity?.quantity ?? 0);
    }
    const hc = healthConnect();
    if (hc) {
      await hc.initialize();
      const res = await hc.aggregateRecord({
        recordType: "Steps",
        timeRangeFilter: { operator: "between", startTime: start.toISOString(), endTime: end.toISOString() },
      });
      return Math.round(res.COUNT_TOTAL ?? 0);
    }
  } catch (e) {
    console.warn("[health] read steps failed", e);
  }
  return null;
}
