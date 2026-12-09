import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { Role } from "@/generated/prisma/client";
import SetupClient from "@/components/SetupClient";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
    const adminCount = await prisma.user.count({ where: { role: Role.SUPER_ADMIN } });
    if (adminCount > 0) {
        redirect("/login");
    }

    return <SetupClient configured={Boolean(process.env.SETUP_TOKEN)} />;
}
