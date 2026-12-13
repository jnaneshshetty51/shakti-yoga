import Purchases, {
  LOG_LEVEL,
  PURCHASES_ERROR_CODE,
  type CustomerInfo,
  type PurchasesError,
  type PurchasesPackage,
} from "react-native-purchases";
import { Platform } from "react-native";

/**
 * RevenueCat client wiring. The backend webhook already exists at
 * /api/webhooks/revenuecat and reconciles by app_user_id — this file's job is
 * only to configure the SDK, keep app_user_id in sync with our own login
 * state (Purchases.logIn/logOut), and drive a purchase.
 *
 * Requires real keys before this does anything: set
 * EXPO_PUBLIC_REVENUECAT_IOS_KEY / EXPO_PUBLIC_REVENUECAT_ANDROID_KEY (from
 * RevenueCat > Project settings > API keys) in `.env`. Until then,
 * initPurchases() logs a warning and every other function here is a no-op —
 * the rest of the app keeps working, there's just nothing to purchase.
 *
 * Also requires: real products created in App Store Connect / Google Play
 * Console with these exact identifiers (already defined server-side in
 * src/lib/pricing.ts's `rcProductId`, and configured into RevenueCat
 * Offerings on the RevenueCat dashboard — this file doesn't hardcode them,
 * it just displays whatever the dashboard's "current" offering returns):
 *   sy_everyday_monthly, sy_everyday_annual,
 *   sy_therapy_monthly, sy_therapy_annual, sy_family_monthly, sy_family_annual
 *   (sy_starter_monthly is retired — existing subscribers keep it, but it is
 *   never offered for sale; see RETIRED_PRODUCTS below.)
 *
 * IMPORTANT: react-native-purchases is a native module — it will NOT run in
 * plain Expo Go. Building/running the app after this change needs a custom
 * dev client (`npx expo run:ios` / `run:android`, or an EAS dev build).
 */

const IOS_KEY = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY || process.env.EXPO_PUBLIC_REVENUECAT_APPLE_KEY || "";
const ANDROID_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY || process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY || "";

let configured = false;

export function initPurchases(): void {
  if (configured) return;
  const apiKey = Platform.OS === "ios" ? IOS_KEY : ANDROID_KEY;
  if (!apiKey) {
    console.warn(
      "[purchases] No RevenueCat API key configured — in-app purchases are disabled. " +
        "Set EXPO_PUBLIC_REVENUECAT_IOS_KEY / EXPO_PUBLIC_REVENUECAT_ANDROID_KEY. See mobile/README.md.",
    );
    return;
  }
  if (__DEV__) void Purchases.setLogLevel(LOG_LEVEL.DEBUG);
  Purchases.configure({ apiKey });
  configured = true;
}

/** Whether a real API key was found — screens use this to decide whether to show a paywall or a "not configured yet" state. */
export function purchasesReady(): boolean {
  return configured;
}

/** Call right after our own login/register succeeds, so RevenueCat's app_user_id matches the backend's user id (what the webhook keys off). */
export async function loginPurchases(userId: string): Promise<void> {
  if (!configured) return;
  try {
    await Purchases.logIn(userId);
  } catch (e) {
    console.warn("[purchases] logIn failed", e);
  }
}

/** Call on our own logout — resets to an anonymous RevenueCat user. */
export async function logoutPurchases(): Promise<void> {
  if (!configured) return;
  try {
    await Purchases.logOut();
  } catch (e) {
    console.warn("[purchases] logOut failed", e);
  }
}

/** Store products no longer sold (Starter retired 2026-11-30) — hidden even if still in the dashboard Offering. */
const RETIRED_PRODUCTS = new Set(["sy_starter_monthly"]);

/** Packages in the dashboard's current Offering — empty if not configured or nothing's set up yet. */
export async function getCurrentOfferingPackages(): Promise<PurchasesPackage[]> {
  if (!configured) return [];
  try {
    const offerings = await Purchases.getOfferings();
    return (offerings.current?.availablePackages ?? []).filter(
      (p) => !RETIRED_PRODUCTS.has(p.product.identifier.split(":")[0]),
    );
  } catch (e) {
    console.warn("[purchases] getOfferings failed", e);
    return [];
  }
}

export type PurchaseOutcome = { ok: true } | { ok: false; cancelled: boolean; message: string };

async function ensurePurchaseUser(userId: string): Promise<void> {
  if (!configured) throw new Error("Store purchases are unavailable right now.");
  if ((await Purchases.getAppUserID()) !== userId) await Purchases.logIn(userId);
}

/**
 * The SDK's own messages are written for developers ("Error Domain=StoreKit
 * Code=7 ..."), and subscribe.tsx shows this string verbatim in an alert. The
 * detail goes to the console instead.
 */
const PURCHASE_ERROR_TEXT: Partial<Record<PURCHASES_ERROR_CODE, string>> = {
  [PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR]: "Purchases are turned off on this device. Check Screen Time settings and try again.",
  [PURCHASES_ERROR_CODE.PURCHASE_INVALID_ERROR]: "The store rejected this purchase. Please try again.",
  [PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR]: "You already own this membership. Restore purchases to sync it with your account.",
  [PURCHASES_ERROR_CODE.NETWORK_ERROR]: "We couldn't reach the store. Check your connection and try again.",
  [PURCHASES_ERROR_CODE.OFFLINE_CONNECTION_ERROR]: "You appear to be offline. Reconnect and try again.",
  [PURCHASES_ERROR_CODE.STORE_PROBLEM_ERROR]: "The store is unavailable right now. Please try again in a few minutes.",
  [PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR]: "Your payment is pending with the store. Your membership unlocks as soon as it clears.",
  [PURCHASES_ERROR_CODE.PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR]: "This plan isn't available for purchase right now. Please try another plan.",
};

export async function purchase(pkg: PurchasesPackage, userId: string): Promise<PurchaseOutcome> {
  if (!configured) {
    return { ok: false, cancelled: false, message: "Store purchases aren't available in this build yet." };
  }
  try {
    await ensurePurchaseUser(userId);
    await Purchases.purchasePackage(pkg);
    return { ok: true };
  } catch (e) {
    const err = e as Partial<PurchasesError>;
    const code = err.code;
    const cancelled = code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR || Boolean(err.userCancelled);
    console.warn("[purchases] purchasePackage failed", code, err.message);
    return {
      ok: false,
      cancelled,
      message:
        (code && PURCHASE_ERROR_TEXT[code]) ||
        "We couldn't complete that purchase. Please try again.",
    };
  }
}

/** Restores prior purchases (reinstalls, new device). */
export async function restorePurchases(userId: string): Promise<CustomerInfo> {
  await ensurePurchaseUser(userId);
  return Purchases.restorePurchases();
}

/** Get latest CustomerInfo from RevenueCat cache/network. */
export async function getCustomerInfo(): Promise<CustomerInfo | null> {
  if (!configured) return null;
  try {
    return await Purchases.getCustomerInfo();
  } catch (e) {
    console.warn("[purchases] getCustomerInfo failed", e);
    return null;
  }
}

/** Check if any subscription entitlement is currently active. */
export async function hasActiveEntitlement(entitlementId = "membership"): Promise<boolean> {
  const info = await getCustomerInfo();
  if (!info) return false;
  return typeof info.entitlements.active[entitlementId] !== "undefined";
}
