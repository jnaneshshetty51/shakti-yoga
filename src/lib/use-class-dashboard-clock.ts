"use client";

import { useEffect, useState } from "react";

export function useClassDashboardClock() {
    const [clock, setClock] = useState({ now: 0, timeZone: "Asia/Kolkata" });
    useEffect(() => {
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
        const tick = () => setClock({ now: Date.now(), timeZone });
        tick();
        const interval = window.setInterval(tick, 5000);
        window.addEventListener("focus", tick);
        document.addEventListener("visibilitychange", tick);
        return () => {
            window.clearInterval(interval);
            window.removeEventListener("focus", tick);
            document.removeEventListener("visibilitychange", tick);
        };
    }, []);
    return clock;
}
