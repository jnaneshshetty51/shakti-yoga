import type { Metadata } from "next";
import FaqSearch from "./FaqSearch";

export const metadata: Metadata = {
    title: "Client FAQs",
    robots: { index: false, follow: false },
};

export default function ClientFaqPage() {
    return <FaqSearch />;
}
