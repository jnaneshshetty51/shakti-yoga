import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Constant-time string comparison. Hashing both sides first gives fixed-length
 * buffers, so neither the length nor a shared prefix of `a` and `b` leaks
 * through response timing. Use for any secret/verification-token check.
 */
export function constantTimeEqual(a: string, b: string): boolean {
    const ha = createHash('sha256').update(a, 'utf8').digest();
    const hb = createHash('sha256').update(b, 'utf8').digest();
    return timingSafeEqual(ha, hb);
}
