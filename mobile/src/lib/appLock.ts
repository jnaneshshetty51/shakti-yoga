import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LocalAuthentication from "expo-local-authentication";

const KEY = "biometric_app_lock";

/** Naming differs by OS — saying "Face ID" on an Android device reads as a bug. */
export const BIOMETRIC_LABEL = Platform.OS === "ios" ? "Face ID" : "fingerprint";
export const PASSCODE_LABEL = Platform.OS === "ios" ? "passcode" : "PIN";

export async function isAppLockOn(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === "1";
  } catch {
    return false;
  }
}

export async function setAppLock(on: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export async function biometricAvailable(): Promise<boolean> {
  const has = await LocalAuthentication.hasHardwareAsync();
  const enrolled = await LocalAuthentication.isEnrolledAsync();
  return has && enrolled;
}

/** Prompt for biometrics/PIN. Returns true if authenticated (or if lock isn't on). */
export async function authenticateIfLocked(): Promise<boolean> {
  if (!(await isAppLockOn())) return true;
  const res = await LocalAuthentication.authenticateAsync({
    promptMessage: "Unlock Shakti",
    fallbackLabel: `Use ${PASSCODE_LABEL}`,
  });
  return res.success;
}
