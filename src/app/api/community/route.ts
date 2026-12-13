import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSession } from '@/lib/auth';
import { Role } from '@/generated/prisma/client';

export async function GET() {
    try {
        const payload = await getSession();
        if (!payload) return NextResponse.json({ groups: [] });

        const user = await prisma.user.findUnique({
            where: { id: payload.id },
            select: { role: true },
        });
        if (!user) return NextResponse.json({ groups: [] });

        const roles: Role[] = [user.role];
        // Therapy and Starter members also see the everyday community.
        if (user.role === Role.MEMBER_THERAPY || user.role === Role.MEMBER_STARTER) {
            roles.push(Role.MEMBER_EVERYDAY);
        }

        const groups = await prisma.whatsAppGroup.findMany({
            where: { active: true, role: { in: roles } },
            orderBy: { name: 'asc' },
        });

        return NextResponse.json({
            groups: groups.map(g => ({
                id: g.id,
                name: g.name,
                whatsappLink: g.link,
                pinnedMessage: g.pinnedMessage || '',
            })),
        });
    } catch (error) {
        console.error('Community API error:', error);
        return NextResponse.json({ groups: [] });
    }
}
