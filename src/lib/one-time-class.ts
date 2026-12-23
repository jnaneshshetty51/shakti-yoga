import { istParts, istToUtc, toD1DateString } from '@/lib/batch-schedule';

type D1Db = CloudflareEnv['DB'];
type D1Stmt = ReturnType<D1Db['prepare']>;

const IST_OFFSET_MIN = 5 * 60 + 30;
const NAIVE_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Parse a one-time class date/time. Naive `datetime-local` values (without `Z`
 * or `±HH:MM`) are interpreted in IST (Asia/Kolkata, +05:30) so admins always
 * schedule at the intended IST wall-clock time regardless of worker timezone.
 */
export function parseOneTimeIstDate(raw: unknown): Date | null {
    if (raw instanceof Date) {
        return Number.isNaN(raw.getTime()) ? null : raw;
    }
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    const naive = trimmed.match(NAIVE_DATETIME_RE);
    if (naive) {
        const year = Number(naive[1]);
        const month = Number(naive[2]);
        const day = Number(naive[3]);
        const hour = Number(naive[4]);
        const minute = Number(naive[5]);
        const second = naive[6] ? Number(naive[6]) : 0;
        if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
            return null;
        }
        const utc = istToUtc(year, month, day, hour, minute);
        if (second) utc.setUTCSeconds(second);
        // Reject rolled dates like Feb 31
        const check = istParts(utc);
        if (check.year !== year || check.month1 !== month || check.day !== day) {
            return null;
        }
        return utc;
    }

    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatIstBatchTimeSlot(date: Date): { weekday: string; timeSlot: string } {
    const { weekday } = istParts(date);
    const istWall = new Date(date.getTime() + IST_OFFSET_MIN * 60_000);
    const hour24 = istWall.getUTCHours();
    const minute = istWall.getUTCMinutes();
    const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
    const timeSlot = `${String(hour12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${hour24 < 12 ? 'AM' : 'PM'}`;
    return { weekday, timeSlot };
}

export interface CreateOneTimeParams {
    name: string;
    teacherId: string;
    date: Date;
    durationMin: number;
    capacity: number | null;
    meetingLink: string | null;
    openAccess: boolean;
}

export interface CreatedOneTimeIds {
    batchId: string;
    instanceId: string;
    weekday: string;
    timeSlot: string;
}

/**
 * Create the one-time ClassBatch + its single ClassInstance atomically using
 * D1's native batch transaction (`db.batch`). If either statement fails, D1
 * rolls back both inserts cleanly.
 */
export async function createOneTimeClassAtomic(
    db: D1Db,
    params: CreateOneTimeParams,
    options?: {
        batchId?: string;
        instanceId?: string;
        overrideInstanceStmt?: (db: D1Db, ids: CreatedOneTimeIds) => D1Stmt;
    },
): Promise<CreatedOneTimeIds> {
    const batchId = options?.batchId ?? `otb_${crypto.randomUUID().replace(/-/g, '')}`;
    const instanceId = options?.instanceId ?? `oti_${crypto.randomUUID().replace(/-/g, '')}`;
    const { weekday, timeSlot } = formatIstBatchTimeSlot(params.date);
    const dateIso = toD1DateString(params.date);

    const batchStmt = db
        .prepare(
            `INSERT INTO "ClassBatch" (
                "id", "name", "planType", "daysOfWeek", "timeSlot",
                "durationMin", "teacherId", "active", "capacity",
                "meetingLink", "oneTime", "openAccess"
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
        )
        .bind(
            batchId,
            params.name,
            'EVERYDAY_YOGA',
            JSON.stringify([weekday]),
            timeSlot,
            params.durationMin,
            params.teacherId,
            1,
            params.capacity,
            params.meetingLink,
            1,
            params.openAccess ? 1 : 0,
        );

    const ids: CreatedOneTimeIds = { batchId, instanceId, weekday, timeSlot };
    const instanceStmt = options?.overrideInstanceStmt
        ? options.overrideInstanceStmt(db, ids)
        : db
              .prepare(
                  `INSERT INTO "ClassInstance" (
                      "id", "batchId", "date", "status", "capacity", "meetingLink", "openAccess"
                  ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
              )
              .bind(
                  instanceId,
                  batchId,
                  dateIso,
                  'Scheduled',
                  params.capacity,
                  params.meetingLink,
                  null,
              );

    await db.batch([batchStmt, instanceStmt]);
    return ids;
}

export function describeOneTimeSaveError(error: unknown): { status: number; message: string } {
    const raw = error instanceof Error ? error.message : String(error ?? '');
    if (/UNIQUE constraint/i.test(raw)) {
        return {
            status: 409,
            message: 'A class with that batch and date/time already exists. Refresh the schedule before retrying.',
        };
    }
    if (/FOREIGN KEY constraint/i.test(raw)) {
        return {
            status: 400,
            message: 'Selected teacher account is invalid or unavailable. Choose an active teacher and try again.',
        };
    }
    return {
        status: 500,
        message: 'Could not save the one-time class to the database; no changes were kept. Check the teacher, IST time, and Meet link, then try again.',
    };
}
