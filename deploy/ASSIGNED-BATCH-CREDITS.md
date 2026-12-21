# Assigned group class credits
For monthly Everyday Yoga and Family, each assigned member's own cycle is charged one credit once their batch's class has ended, on the next five-minute Worker tick. This is independent of check-in and teacher attendance. The class must have started while that batch and paid cycle were in force. Unassigned members keep the existing attendance-based behavior; trial, annual and 1:1 plans do not opt into assigned-class billing. Cancelled, free/open and one-off classes do not cost assigned-batch credits. The job will not take a balance below zero.

## Release
1. Start from the verified production sources, including the live client FAQ.
2. Generate Prisma clients, type-check, and test locally. In a fresh local D1, run `npm run db:migrate:local`, then `node --import tsx scripts/test-assigned-batch-credits.ts`.
3. Apply D1 migration `0007_assigned_batch_credits.sql` before deploying the Worker.
4. Deploy. The first successful scheduled invocation establishes the cutover; classes that started before it are not automatically charged. Do not seed or backdate the cutover.
5. Verify the health endpoint and a successful Worker job. After an eligible class, verify a single `CLASS_ASSIGNED` entry in the current or prior cycle as applicable. Do not run a synthetic attendance write on a real member.

If the deduction job must be paused after cutover, remove only the job from the Worker schedule in a forward patch. Retain the attendance guard and ledger data; rolling back to pre-cutover code can reintroduce duplicate attendance charges. Admin ledger adjustments are the correction mechanism for a cancellation made after an already-ended class was settled.
