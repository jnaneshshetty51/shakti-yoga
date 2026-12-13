import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "My Therapy" };

/**
 * Formerly the self-booking page. 1:1 therapy slots are allocated by the
 * Shakti team on a TherapyPlan, so this route now shows the allocated
 * schedule (or the "awaiting assignment" state) instead of a slot picker.
 */
export default function TherapyBookingPage() {
    redirect("/dashboard/therapy/schedule");
}
