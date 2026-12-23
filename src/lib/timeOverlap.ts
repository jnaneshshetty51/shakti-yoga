import { parseTimeSlot } from '@/lib/batch-schedule';

/** Parse "HH:MM", "08:30 PM", or "06:00 AM" to minutes since midnight. */
export function toMinutes(hm: string): number {
    const { hour, minute } = parseTimeSlot(hm);
    return hour * 60 + minute;
}

/** Whether [aStart, aEnd) and [bStart, bEnd) (minutes since midnight) overlap. */
export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
    return aStart < bEnd && bStart < aEnd;
}
