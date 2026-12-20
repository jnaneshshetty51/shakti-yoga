import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import { prisma } from '@/lib/prisma';
import { LeadSource, LeadStatus, Prisma } from '@/generated/prisma/client';
import { auditAs } from '@/lib/audit';
import { offsetMinutesFor } from '@/lib/timezone';

const IST_OFFSET_MIN = offsetMinutesFor('IST');

/** Start of the IST calendar day that is `daysAhead` days from `base`, expressed as a UTC instant. */
function startOfIstDay(base: Date, daysAhead = 0): Date {
    const shifted = new Date(base.getTime() + IST_OFFSET_MIN * 60_000);
    shifted.setUTCHours(0, 0, 0, 0);
    shifted.setUTCDate(shifted.getUTCDate() + daysAhead);
    return new Date(shifted.getTime() - IST_OFFSET_MIN * 60_000);
}

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

export async function GET(request: Request) {
    try {
        const admin = await requireAdmin();
        if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const { searchParams } = new URL(request.url);
        const status = searchParams.get('status');
        const search = searchParams.get('search')?.trim();
        const view = searchParams.get('view');
        const isKanban = view === 'kanban';
        const page = Math.max(1, Number(searchParams.get('page')) || 1);
        const maxLimit = isKanban ? 300 : MAX_PAGE_SIZE;
        const pageSize = Math.min(maxLimit, Math.max(1, Number(searchParams.get('pageSize')) || (isKanban ? 200 : DEFAULT_PAGE_SIZE)));

        const source = searchParams.get('source');
        const programInterest = searchParams.get('programInterest');
        const assignedToId = searchParams.get('assignedToId');
        const followUp = searchParams.get('followUp');

        const whereClause: Prisma.LeadWhereInput = {};

        if (status && status !== 'all' && status.toUpperCase() in LeadStatus) {
            whereClause.status = status.toUpperCase() as LeadStatus;
        }

        if (source && source !== 'all' && source.toUpperCase() in LeadSource) {
            whereClause.source = source.toUpperCase() as LeadSource;
        }

        if (programInterest && programInterest !== 'all') {
            whereClause.programInterest = programInterest;
        }

        if (assignedToId && assignedToId !== 'all') {
            whereClause.assignedToId = assignedToId === 'unassigned' ? null : assignedToId;
        }

        const now = new Date();
        // "Today"/"this week" mean the admissions team's IST calendar day, not the
        // server process's local timezone (which is UTC in production).
        const startOfToday = startOfIstDay(now);
        const endOfToday = new Date(startOfIstDay(now, 1).getTime() - 1);
        const endOfWeek = new Date(startOfIstDay(now, 8).getTime() - 1);

        if (followUp === 'overdue') {
            whereClause.nextFollowUpAt = { lte: now };
            whereClause.status = { notIn: [LeadStatus.CONVERTED, LeadStatus.LOST] };
        } else if (followUp === 'today') {
            whereClause.nextFollowUpAt = { gte: startOfToday, lte: endOfToday };
            whereClause.status = { notIn: [LeadStatus.CONVERTED, LeadStatus.LOST] };
        } else if (followUp === 'week') {
            whereClause.nextFollowUpAt = { gte: startOfToday, lte: endOfWeek };
            whereClause.status = { notIn: [LeadStatus.CONVERTED, LeadStatus.LOST] };
        }

        if (search) {
            whereClause.OR = [
                { name: { contains: search } },
                { email: { contains: search } },
                { phone: { contains: search } },
            ];
        }

        const [leads, totalCount, stageGroup, overdueCount, dueTodayCount, dueWeekCount] = await Promise.all([
            prisma.lead.findMany({
                where: whereClause,
                include: {
                    assignedTo: { select: { id: true, name: true } },
                    _count: { select: { activities: true } }
                },
                orderBy: { createdAt: 'desc' },
                skip: isKanban ? 0 : (page - 1) * pageSize,
                take: pageSize,
            }),
            prisma.lead.count({ where: whereClause }),
            prisma.lead.groupBy({
                by: ['status'],
                _count: { id: true },
            }),
            prisma.lead.count({
                where: {
                    nextFollowUpAt: { lte: now },
                    status: { notIn: [LeadStatus.CONVERTED, LeadStatus.LOST] },
                },
            }),
            prisma.lead.count({
                where: {
                    nextFollowUpAt: { gte: startOfToday, lte: endOfToday },
                    status: { notIn: [LeadStatus.CONVERTED, LeadStatus.LOST] },
                },
            }),
            prisma.lead.count({
                where: {
                    nextFollowUpAt: { gte: startOfToday, lte: endOfWeek },
                    status: { notIn: [LeadStatus.CONVERTED, LeadStatus.LOST] },
                },
            }),
        ]);

        const countsByStatus: Record<string, number> = {
            NEW: 0, CONTACTED: 0, TRIAL: 0, CONVERTED: 0, LOST: 0,
        };
        let grandTotal = 0;
        for (const g of stageGroup) {
            countsByStatus[g.status] = g._count.id;
            grandTotal += g._count.id;
        }

        const metrics = {
            total: grandTotal,
            new: countsByStatus.NEW || 0,
            contacted: countsByStatus.CONTACTED || 0,
            trial: countsByStatus.TRIAL || 0,
            converted: countsByStatus.CONVERTED || 0,
            lost: countsByStatus.LOST || 0,
            overdue: overdueCount,
            dueToday: dueTodayCount,
            dueWeek: dueWeekCount,
            conversionRate: grandTotal > 0 ? Math.round(((countsByStatus.CONVERTED || 0) / grandTotal) * 100) : 0,
        };

        return NextResponse.json({ leads, page, pageSize, totalCount, metrics });
    } catch (error) {
        console.error('Admin leads API error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const admin = await requireAdmin();
        if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const body = await request.json();
        const { name, email, phone, country, source, programInterest, campaign, notes, assignedToId, confirmDuplicate, nextFollowUpAt } = body;

        if (!name || !email) {
            return NextResponse.json({ error: 'Name and email are required' }, { status: 400 });
        }

        let followUpDate: Date | null = null;
        if (nextFollowUpAt != null && nextFollowUpAt !== '') {
            // The Add Lead date input submits a calendar date, not a local time.
            if (typeof nextFollowUpAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(nextFollowUpAt)) {
                return NextResponse.json({ error: 'Invalid follow-up date' }, { status: 400 });
            }
            const date = new Date(nextFollowUpAt + 'T00:00:00.000Z');
            if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== nextFollowUpAt) {
                return NextResponse.json({ error: 'Invalid follow-up date' }, { status: 400 });
            }
            followUpDate = date;
        }

        const rawSource = source ? String(source).toUpperCase() : 'WEBSITE';
        const dbSource = (rawSource in LeadSource ? rawSource : 'OTHER') as LeadSource;

        if (!confirmDuplicate) {
            const [existingUser, existingLead] = await Promise.all([
                prisma.user.findFirst({ where: { email: { equals: email } }, select: { id: true, name: true, role: true } }),
                prisma.lead.findFirst({
                    where: { email: { equals: email } },
                    select: { id: true, name: true, status: true, createdAt: true },
                    orderBy: { createdAt: 'desc' },
                }),
            ]);
            if (existingUser || existingLead) {
                return NextResponse.json({
                    error: 'duplicate',
                    message: existingUser
                        ? `${existingUser.name} already has an account with this email.`
                        : `${existingLead!.name} is already a lead with this email (status: ${existingLead!.status}).`,
                    existingUser,
                    existingLead,
                }, { status: 409 });
            }
        }

        const newLead = await prisma.lead.create({
            data: {
                name,
                email,
                phone,
                country,
                source: dbSource,
                status: 'NEW',
                programInterest: programInterest || null,
                campaign: campaign || null,
                nextFollowUpAt: followUpDate,
                notes,
                assignedToId: assignedToId || undefined
            },
            include: {
                assignedTo: { select: { id: true, name: true } },
                _count: { select: { activities: true } }
            }
        });

        await auditAs({ id: admin.id, email: admin.email }, request)({
            action: 'lead.create', entity: 'Lead', entityId: newLead.id, after: { name, email, source: dbSource },
        });

        return NextResponse.json(newLead);
    } catch (error) {
        console.error('Admin leads POST API error:', error);
        return NextResponse.json({ error: 'Failed to create lead' }, { status: 500 });
    }
}
