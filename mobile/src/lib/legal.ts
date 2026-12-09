import * as WebBrowser from "expo-web-browser";
import { SITE_URL } from "@/lib/api";

/** Public policy pages on shaktiyoga.in, opened in the in-app browser (required by App Store 5.1.1 / Play User Data policy). */
export const LEGAL_PAGES = {
  privacy: { label: "Privacy Policy", path: "/privacy" },
  terms: { label: "Terms of Service", path: "/terms" },
  refund: { label: "Refund Policy", path: "/refund-policy" },
  deletion: { label: "Delete my account (web)", path: "/delete-account" },
} as const;

export type LegalPage = keyof typeof LEGAL_PAGES;

export function legalUrl(page: LegalPage): string {
  return `${SITE_URL}${LEGAL_PAGES[page].path}`;
}

export function openLegal(page: LegalPage): void {
  WebBrowser.openBrowserAsync(legalUrl(page)).catch(() => {});
}
