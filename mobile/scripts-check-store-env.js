/**
 * EAS build guard (runs as the "eas-build-pre-install" npm hook). A production
 * store build without RevenueCat keys ships an app whose Subscribe screen
 * says "Plans are unavailable" — App Review rejects that — so fail the build
 * early with a clear message instead.
 */
const profile = process.env.EAS_BUILD_PROFILE;
const platform = process.env.EAS_BUILD_PLATFORM;
if (profile !== "production") process.exit(0);

const need = platform === "ios"
  ? ["EXPO_PUBLIC_REVENUECAT_IOS_KEY", "EXPO_PUBLIC_REVENUECAT_APPLE_KEY"]
  : ["EXPO_PUBLIC_REVENUECAT_ANDROID_KEY", "EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY"];
if (!need.some((k) => (process.env[k] || "").trim())) {
  console.error(`\n✖ Missing ${need[0]} for the ${platform} production build.`);
  console.error("  Add it in expo.dev → Project → Environment variables → production, then rebuild.\n");
  process.exit(1);
}
if ((process.env.EXPO_PUBLIC_API_URL || "https://shaktiyoga.in") !== "https://shaktiyoga.in") {
  console.error("\n✖ Production builds must use EXPO_PUBLIC_API_URL=https://shaktiyoga.in\n");
  process.exit(1);
}
console.log(`✓ Store env OK for ${platform} production build`);
