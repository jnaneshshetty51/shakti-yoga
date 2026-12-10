"use client";

import { AuthProvider } from "@/context/AuthContext";
import TrialInvite from "@/components/TrialInvite";

export function Providers({ children }: { children: React.ReactNode }) {
    return (
        <AuthProvider>
            {children}
            <TrialInvite />
        </AuthProvider>
    );
}
