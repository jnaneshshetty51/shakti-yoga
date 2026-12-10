import { useState } from "react";
import { Alert } from "react-native";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { api, ApiError } from "@/lib/api";

/** Shared "tap Join -> check in -> open Google Meet" flow for group classes and 1:1 bookings. */
export function useJoin() {
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);

  const handleError = (err: unknown, action: "join" | "leave" = "join") => {
    const title = action === "join" ? "Can't join yet" : "Couldn't leave that class";
    if (err instanceof ApiError) {
      const body = err.data as { outOfSessions?: boolean } | null;
      if (body?.outOfSessions) {
        Alert.alert("You're out of sessions this cycle", err.message, [
          { text: "Not now", style: "cancel" },
          { text: "View Plans", onPress: () => router.push("/subscribe") },
        ]);
        return;
      }
      Alert.alert(title, err.message);
      return;
    }
    Alert.alert(title, "Please try again.");
  };

  const joinClass = async (instanceId: string) => {
    setJoiningId(instanceId);
    try {
      const { meetingLink } = await api.post<{ meetingLink: string }>(`/api/classes/${instanceId}/join`);
      await WebBrowser.openBrowserAsync(meetingLink);
      return true;
    } catch (err) {
      handleError(err);
      return false;
    } finally {
      setJoiningId(null);
    }
  };

  const joinBooking = async (bookingId: string) => {
    setJoiningId(bookingId);
    try {
      const { meetingLink } = await api.get<{ meetingLink: string }>(`/api/bookings/${bookingId}`);
      await WebBrowser.openBrowserAsync(meetingLink);
    } catch (err) {
      handleError(err);
    } finally {
      setJoiningId(null);
    }
  };

  /** Undo a self check-in on a class before a teacher finalises attendance. Returns whether it succeeded, so callers can refetch their list. */
  const leaveClass = async (instanceId: string): Promise<boolean> => {
    setLeavingId(instanceId);
    try {
      await api.del(`/api/classes/${instanceId}/join`);
      return true;
    } catch (err) {
      handleError(err, "leave");
      return false;
    } finally {
      setLeavingId(null);
    }
  };

  return { joiningId, leavingId, joinClass, joinBooking, leaveClass };
}
