import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Parivarthan — Transformative Stories",
    description: "Real results from Shakti Yoga members — pain relief, calmer minds, and a practice that finally stuck.",
    alternates: { canonical: "/parivarthan" },
};

export default function StoriesLayout({ children }: { children: React.ReactNode }) {
    return children;
}
