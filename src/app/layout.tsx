import type { Metadata, Viewport } from "next";
import { Playfair_Display, Lato, Inter } from "next/font/google";
import "./globals.css";
import Footer from "@/components/Footer";
import ChromeGate from "@/components/ChromeGate";
import { SITE_URL, SITE_NAME, SITE_DESCRIPTION } from "@/lib/site";

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});

const lato = Lato({
  weight: ["300", "400", "700"],
  subsets: ["latin"],
  variable: "--font-lato",
  display: "swap",
});

// UI sans for the admin / member / teacher app shells (see globals.css [data-app-shell]).
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} | Online Yoga & 1:1 Yoga Therapy`,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: ["online yoga", "yoga therapy", "yoga for NRIs", "live yoga classes India", "1:1 yoga therapy", "everyday yoga"],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: `${SITE_NAME} | Online Yoga & 1:1 Yoga Therapy`,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    locale: "en_IN",
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} | Online Yoga & 1:1 Yoga Therapy`,
    description: SITE_DESCRIPTION,
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
      { url: "/favicon-16x16.png", type: "image/png", sizes: "16x16" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  robots: { index: true, follow: true },
};

// Every page renders the DB-backed Footer, and D1 is only reachable inside a
// request on the Worker — so pages render per request, never at build time.
export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#4A6741",
};

import { Providers } from "./providers";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${playfair.variable} ${lato.variable} ${inter.variable} antialiased`}>
        <Providers>
          <ChromeGate footer={<Footer />}>
            {children}
          </ChromeGate>
        </Providers>
      </body>
    </html>
  );
}
