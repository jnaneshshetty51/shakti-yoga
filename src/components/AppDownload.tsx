import type { ReactNode } from "react";
import { FaApple, FaGooglePlay } from "react-icons/fa";

/**
 * Homepage "Get the Shakti Yoga app" — App Store + Google Play download
 * buttons. Links are set in /admin → Pages CMS → Homepage → Mobile App
 * Download Links; an empty link shows a disabled "Coming soon" badge instead.
 */

const FEATURES = [
    "Join live classes in one tap",
    "Short practices & guided meditation",
    "Class credits, fee reminders & streaks",
    "Daily habits — water, steps & mindfulness",
];

function StoreButton({
    href,
    icon,
    small,
    big,
}: {
    href: string;
    icon: ReactNode;
    small: string;
    big: string;
}) {
    const inner = (
        <>
            <span className="text-3xl" aria-hidden="true">{icon}</span>
            <span className="flex flex-col text-left leading-tight">
                <span className="text-[11px] font-medium opacity-80">{href ? small : "Coming soon to"}</span>
                <span className="text-lg font-semibold tracking-tight">{big}</span>
            </span>
        </>
    );
    const cls =
        "inline-flex min-w-[200px] items-center gap-3 rounded-xl px-5 py-3 font-sans transition-colors";
    return href ? (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={`${cls} bg-black text-white hover:bg-black/85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`}
        >
            {inner}
        </a>
    ) : (
        <span className={`${cls} cursor-default bg-white/10 text-white/70 border border-white/20`} aria-disabled="true">
            {inner}
        </span>
    );
}

export default function AppDownload({ appStoreUrl = "", playStoreUrl = "" }: { appStoreUrl?: string; playStoreUrl?: string }) {
    const hasStoreLink = Boolean(appStoreUrl || playStoreUrl);

    return (
        <section className="bg-secondary px-4 py-16 text-white sm:px-8 sm:py-24" aria-labelledby="app-download-title">
            <div className="mx-auto flex max-w-5xl flex-col items-center gap-10 text-center lg:flex-row lg:text-left">
                <div className="flex-1">
                    <p className="font-sans text-xs uppercase tracking-widest opacity-80">The Shakti Yoga app</p>
                    <h2 id="app-download-title" className="mt-3 font-serif text-3xl md:text-4xl">
                        Your practice, in your pocket.
                    </h2>
                    <p className="mt-4 font-sans text-base sm:text-lg font-light opacity-90">
                        {hasStoreLink
                            ? "Get the Shakti Yoga Kendra app from an available store below."
                            : "The Shakti Yoga Kendra app is coming soon. In the meantime, join your classes from the website."}
                    </p>
                    <ul className="mt-6 grid grid-cols-1 gap-2 text-left font-sans text-sm sm:grid-cols-2 sm:text-[15px]">
                        {FEATURES.map((f) => (
                            <li key={f} className="flex items-start gap-2">
                                <span aria-hidden="true" className="mt-0.5">✓</span>
                                <span className="opacity-95">{f}</span>
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row lg:flex-col">
                    <StoreButton href={appStoreUrl} icon={<FaApple />} small="Download on the" big="App Store" />
                    <StoreButton href={playStoreUrl} icon={<FaGooglePlay />} small="Get it on" big="Google Play" />
                </div>
            </div>
        </section>
    );
}
