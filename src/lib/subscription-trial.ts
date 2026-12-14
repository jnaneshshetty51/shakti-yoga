interface TrialCandidate {
    planType: string;
    planKey: string | null;
    status: string;
    billingProviderId: string | null;
    recurring: boolean;
    familyOwnerId: string | null;
}

/** Older trial accounts can carry active/group labels, but never replace a real billing agreement. */
export function isReplaceableFreeTrial(existing: TrialCandidate | null): boolean {
    return existing != null && !existing.billingProviderId && !existing.recurring && !existing.familyOwnerId && (
        (existing.planType === 'TRIAL' && existing.status === 'TRIAL') ||
        (existing.planKey === 'trial' && (existing.status === 'TRIAL' || existing.status === 'ACTIVE'))
    );
}
