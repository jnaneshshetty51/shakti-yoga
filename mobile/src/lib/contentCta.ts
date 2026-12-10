import { router } from "expo-router";
import type { Cta } from "@/lib/types";

/** Resolve a content CTA to a navigation action. */
export function runCta(cta: Cta, isSignedIn = true): void {
  switch (cta.type) {
    case "join_next_class":
    case "view_classes":
      router.push(isSignedIn ? "/(tabs)/classes" : "/info/everyday");
      break;
    case "book_therapy":
      router.push(isSignedIn ? "/therapy-intake" : "/info/therapy");
      break;
    case "open_content":
      if (cta.contentId) router.push(`/content/${cta.contentId}`);
      break;
    case "open_practice":
      if (cta.contentId) router.push(`/practice/${cta.contentId}`);
      else router.push("/practices");
      break;
    default:
      break;
  }
}

export function ctaLabel(cta: Cta): string {
  if (cta.label) return cta.label;
  return (
    {
      join_next_class: "Join the next class",
      view_classes: "See the timetable",
      book_therapy: "Begin Yoga Therapy",
      open_content: "Read more",
      open_practice: "Open the practice",
      none: "",
    } as const
  )[cta.type];
}
