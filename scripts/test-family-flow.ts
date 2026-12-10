/**
 * Family plan end-to-end verification.
 *
 * Drives the real /api/family routes over HTTP instead of calling lib/family.ts
 * directly, because joinFamily() -> activatePlan() issues a session cookie, and
 * next/headers `cookies()` throws outside a request scope. Setup and assertions
 * run in-process against the same local D1 that `next dev` is bound to.
 *
 *   npx next dev -p 3000                     # first, in another shell
 *   npx tsx scripts/test-family-flow.ts
 *
 * Never touches production data.
 */
import { prisma } from '../src/lib/prisma';
import { withScriptDb } from './lib/db';
import { PLANS, LADDER, getPlan } from '../src/lib/pricing';
import { activatePlan } from '../src/lib/subscription';
import { getSessionBalance } from '../src/lib/sessionCredits';
import { ensureFamilyCode, reconcileFamilySeats } from '../src/lib/family';
import { issueSession, mapDatabaseRole } from '../src/lib/auth';
import { Role, SubscriptionStatus } from '../src/generated/prisma/client';

const BASE = process.env.FAMILY_TEST_BASE_URL ?? 'http://localhost:3000';
const stamp = Date.now();

interface FamilyViewBody {
    isFamily: boolean;
    isOwner: boolean;
    code: string | null;
    seatsUsed: number;
    seatsTotal: number;
    members: { id?: string; name: string; owner: boolean }[];
    ownerName?: string;
}

interface Res {
    status: number;
    body: Record<string, unknown> | null;
}

const results: { name: string; ok: boolean; detail: string }[] = [];
function check(name: string, ok: boolean, detail = '') {
    results.push({ name, ok, detail });
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n          got: ${detail}`}`);
}

async function call(method: 'GET' | 'POST', path: string, token: string | null, body?: unknown): Promise<Res> {
    const res = await fetch(`${BASE}${path}`, {
        method,
        headers: {
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { status: res.status, body: json };
}

const errOf = (r: Res) => String(r.body?.error ?? '');
const viewOf = (r: Res) => (r.body ?? {}) as unknown as FamilyViewBody;

async function mkUser(label: string) {
    const email = `fam-${label}-${stamp}@example.com`;
    const user = await prisma.user.create({ data: { email, name: `Fam ${label}`, role: Role.VISITOR } });
    const token = await issueSession({ id: user.id, email: user.email, name: user.name, role: user.role });
    return { id: user.id, email, name: user.name, role: user.role, token };
}

async function main() {
    console.log('='.repeat(72));
    console.log(`FAMILY PLAN VERIFICATION  (base ${BASE}, local D1)`);
    console.log('='.repeat(72));

    const createdUserIds: string[] = [];
    const mk = async (label: string) => {
        const u = await mkUser(label);
        createdUserIds.push(u.id);
        return u;
    };

    const owner1 = await mk('owner1'); // the plan under test
    const owner2 = await mk('owner2'); // concurrency + leave/remove
    const owner3 = await mk('owner3'); // lapsed payer
    const owner4 = await mk('owner4'); // case-insensitive code
    const seatB = await mk('seatB'); // joins owner1
    const seatC = await mk('seatC'); // races for owner2
    const bruto = await mk('bruto'); // races for owner2, and brute-forces codes
    const lowUser = await mk('lowUser'); // joins owner4 with a lowercase code
    const plain = await mk('plain'); // paying Everyday member, control

    // ---- 1. Plan definition -------------------------------------------------
    console.log('\n1. Plan definition');
    const fam = PLANS.family;
    check('Family price is INR 3499 / USD 99 per month', fam.inr === 3499 && fam.usd === 99, `${fam.inr}/${fam.usd}`);
    check('Family grants exactly one extra seat (2 people total)', fam.extraSeats === 1, `extraSeats=${fam.extraSeats}`);
    check('Each seat is capped at 20 live classes per cycle', fam.sessionsPerCycle === 20, `sessionsPerCycle=${fam.sessionsPerCycle}`);
    check('Seat members carry the Everyday Yoga role', fam.role === 'MEMBER_EVERYDAY', fam.role);
    check('Annual Family is uncapped but still 2 seats',
        PLANS.family_annual.sessionsPerCycle === null && PLANS.family_annual.extraSeats === 1);
    check('Both Family plans are on the public pricing ladder', LADDER.includes('family') && LADDER.includes('family_annual'));

    // ---- 2. Activation ------------------------------------------------------
    console.log('\n2. Activation');
    for (const o of [owner1, owner2, owner3, owner4]) {
        await activatePlan(o.id, getPlan('family'), { region: 'IN', skipCookie: true });
    }
    await activatePlan(plain.id, getPlan('everyday'), { region: 'IN', skipCookie: true });

    const owner1Sub = await prisma.subscription.findUnique({ where: { userId: owner1.id } });
    check('Owner subscription is FAMILY / ACTIVE / billed 3499 INR',
        owner1Sub?.planType === 'FAMILY' && owner1Sub?.status === SubscriptionStatus.ACTIVE &&
        owner1Sub?.amount === 3499 && owner1Sub?.currency === 'INR',
        JSON.stringify({ p: owner1Sub?.planType, s: owner1Sub?.status, a: owner1Sub?.amount, c: owner1Sub?.currency }));
    check('Owner is not attached to anyone else as a seat', owner1Sub?.familyOwnerId === null);

    await prisma.subscription.update({
        where: { userId: owner3.id },
        data: { status: SubscriptionStatus.EXPIRED, renewalDate: new Date(Date.now() - 86_400_000) },
    });

    // ---- 3. Invite code -----------------------------------------------------
    console.log('\n3. Invite code');
    const view1 = viewOf(await call('GET', '/api/family', owner1.token));
    check('Owner sees isFamily + isOwner', view1.isFamily === true && view1.isOwner === true);
    check('Owner seat count starts at 1 of 2', view1.seatsUsed === 1 && view1.seatsTotal === 2, `${view1.seatsUsed}/${view1.seatsTotal}`);
    check('Code is 6 chars from the unambiguous alphabet (no I L O 0 1)',
        /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(view1.code ?? ''), `code=${view1.code}`);

    const view1again = viewOf(await call('GET', '/api/family', owner1.token));
    check('Code is stable across repeat views', view1again.code === view1.code, `${view1.code} vs ${view1again.code}`);

    const plainView = viewOf(await call('GET', '/api/family', plain.token));
    check('A non-Family member is told this is not a family plan', plainView.isFamily === false && plainView.code === null);

    const anon = await call('GET', '/api/family', null);
    check('Unauthenticated /api/family is rejected', anon.status === 401, `status=${anon.status}`);

    // ---- 4. Rejections ------------------------------------------------------
    console.log('\n4. Join rejections');
    const selfJoin = await call('POST', '/api/family/join', owner1.token, { code: view1.code });
    check('Owner cannot redeem their own code', selfJoin.status === 400 && errOf(selfJoin).includes('own family plan'), `${selfJoin.status} ${errOf(selfJoin)}`);

    const badCode = await call('POST', '/api/family/join', seatB.token, { code: 'QQQQQQ' });
    check('Unknown code is rejected', badCode.status === 404 && errOf(badCode).includes('invite code'), `${badCode.status} ${errOf(badCode)}`);

    const shortCode = await call('POST', '/api/family/join', seatB.token, { code: 'AB' });
    check('Malformed code is rejected', shortCode.status === 400 && errOf(shortCode).includes('look right'), `${shortCode.status} ${errOf(shortCode)}`);

    const lapsed = await call('POST', '/api/family/join', seatB.token, { code: (await ensureFamilyCode(owner3.id))! });
    check('Cannot join a lapsed family plan', lapsed.status === 409 && errOf(lapsed).includes('family plan'), `${lapsed.status} ${errOf(lapsed)}`);

    const stillFree = viewOf(await call('GET', '/api/family', owner1.token));
    check('Every rejection left the seat unclaimed', stillFree.seatsUsed === 1, `${stillFree.seatsUsed}`);

    // ---- 5. The join itself -------------------------------------------------
    console.log('\n5. Seat join');
    const ownerRenewal = (await prisma.subscription.findUnique({ where: { userId: owner1.id } }))!.renewalDate.getTime();
    const seatJoin = await call('POST', '/api/family/join', seatB.token, { code: view1.code });
    check('Second person joins with the owner\'s code', seatJoin.status === 200 && seatJoin.body?.ok === true, `${seatJoin.status} ${errOf(seatJoin)}`);
    check('Join reports the Everyday member role', seatJoin.body?.role === mapDatabaseRole(Role.MEMBER_EVERYDAY), String(seatJoin.body?.role));

    const seatBSub = await prisma.subscription.findUnique({ where: { userId: seatB.id } });
    check('Seat is linked to the payer', seatBSub?.familyOwnerId === owner1.id, String(seatBSub?.familyOwnerId));
    check('Seat is never billed', seatBSub?.amount === 0, `amount=${seatBSub?.amount}`);
    check('Seat inherits plan type FAMILY', seatBSub?.planType === 'FAMILY', String(seatBSub?.planType));
    check('Seat renews on the owner\'s date, not its own',
        seatBSub?.renewalDate.getTime() === ownerRenewal,
        `${seatBSub?.renewalDate.toISOString()} vs ${new Date(ownerRenewal).toISOString()}`);
    const seatBUser = await prisma.user.findUnique({ where: { id: seatB.id } });
    check('Seat account gains member access', seatBUser?.role === Role.MEMBER_EVERYDAY, String(seatBUser?.role));

    const ownerAfterJoin = viewOf(await call('GET', '/api/family', owner1.token));
    check('Owner now sees 2 of 2 seats used', ownerAfterJoin.seatsUsed === 2 && ownerAfterJoin.seatsTotal === 2, `${ownerAfterJoin.seatsUsed}/${ownerAfterJoin.seatsTotal}`);
    check('Owner sees both names, marked by role',
        ownerAfterJoin.members.length === 2 &&
        ownerAfterJoin.members.some((m) => m.owner && m.name === owner1.name) &&
        ownerAfterJoin.members.some((m) => !m.owner && m.name === seatB.name),
        JSON.stringify(ownerAfterJoin.members));

    const seatView = viewOf(await call('GET', '/api/family', seatB.token));
    check('Seat holder is shown as a member, not an owner', seatView.isFamily === true && seatView.isOwner === false);
    check('Seat holder is NOT handed an invite code to pass on', seatView.code === null, String(seatView.code));
    check('Seat holder is told who pays', seatView.ownerName === owner1.name, String(seatView.ownerName));
    check('Seat holder sees the same seat count', seatView.seatsUsed === 2 && seatView.seatsTotal === 2);
    check('Seat holder sees themselves marked "(You)"', seatView.members.some((m) => m.name.includes('(You)')), JSON.stringify(seatView.members));

    // ---- 6. Two logins, two independent allowances --------------------------
    console.log('\n6. Independence of the two accounts');
    const ownerBal = await getSessionBalance(owner1.id);
    const seatBal = await getSessionBalance(seatB.id);
    check('Owner has their own 20 classes', ownerBal?.granted === 20 && ownerBal.remaining === 20, JSON.stringify(ownerBal));
    check('Seat member has their OWN 20 classes, not a shared pool',
        seatBal?.granted === 20 && seatBal.remaining === 20, JSON.stringify(seatBal));
    const ledger = await prisma.sessionCreditEntry.findMany({ where: { userId: { in: [owner1.id, seatB.id] } }, select: { userId: true } });
    check('Credit ledger rows are per person', new Set(ledger.map((l) => l.userId)).size === 2);

    const thirdSeat = await call('POST', '/api/family/join', seatC.token, { code: view1.code });
    check('A third person cannot join a two-seat plan', thirdSeat.status === 409 && errOf(thirdSeat).includes('full'), `${thirdSeat.status} ${errOf(thirdSeat)}`);
    check('The rejected third person gained no subscription',
        (await prisma.subscription.findUnique({ where: { userId: seatC.id } })) === null);

    // ---- 7. Codes are matched case-insensitively ----------------------------
    console.log('\n7. Invite code entry');
    const code4 = (await ensureFamilyCode(owner4.id))!;
    const lowerJoin = await call('POST', '/api/family/join', lowUser.token, { code: code4.toLowerCase() });
    check('A lowercase-typed code still redeems', lowerJoin.status === 200 && lowerJoin.body?.ok === true, `${lowerJoin.status} ${errOf(lowerJoin)}`);
    const lowSub = await prisma.subscription.findUnique({ where: { userId: lowUser.id } });
    check('Lowercase join links to the right payer', lowSub?.familyOwnerId === owner4.id, String(lowSub?.familyOwnerId));

    // ---- 8. Overselling under concurrency -----------------------------------
    console.log('\n8. Concurrent joins (oversell guard)');
    const code2 = (await ensureFamilyCode(owner2.id))!;
    const [raceC, raceBruto] = await Promise.all([
        call('POST', '/api/family/join', seatC.token, { code: code2 }),
        call('POST', '/api/family/join', bruto.token, { code: code2 }),
    ]);
    const racers = [
        { res: raceC, id: seatC.id, token: seatC.token },
        { res: raceBruto, id: bruto.id, token: bruto.token },
    ];
    const winners = racers.filter((r) => r.res.status === 200);
    const losers = racers.filter((r) => r.res.status === 409);
    check('Exactly one of two simultaneous joins succeeds', winners.length === 1,
        `statuses=${raceC.status},${raceBruto.status}`);
    check('The loser is told the plan is full', losers.length === 1 && errOf(losers[0]?.res ?? { status: 0, body: null }).includes('full'),
        errOf(losers[0]?.res ?? { status: 0, body: null }));
    const owner2Sub = await prisma.subscription.findUnique({ where: { userId: owner2.id } });
    const seatsOn2 = await prisma.subscription.count({ where: { familyOwnerId: owner2.id } });
    check('Owner seat counter matches reality (1 claimed)', owner2Sub?.seatsClaimed === 1 && seatsOn2 === 1,
        `claimed=${owner2Sub?.seatsClaimed} rows=${seatsOn2}`);
    const winner = winners[0] ?? racers[0];
    const loser = racers.find((r) => r.id !== winner.id)!;
    check('The losing joiner was not silently added', (await prisma.subscription.findUnique({ where: { userId: loser.id } })) === null);

    // ---- 9. Leaving and removal ---------------------------------------------
    console.log('\n9. Leaving and removal');
    const strangerRemove = await call('POST', '/api/family/remove', owner3.token, { memberId: winner.id });
    check('Another owner cannot remove this member', strangerRemove.status === 400 && errOf(strangerRemove).includes('not on your family plan'),
        `${strangerRemove.status} ${errOf(strangerRemove)}`);

    const leave = await call('POST', '/api/family/leave', winner.token, undefined);
    check('A seat member can leave on their own', leave.status === 200 && leave.body?.ok === true, `${leave.status} ${errOf(leave)}`);
    check('Leaving deletes only their own subscription',
        (await prisma.subscription.findUnique({ where: { userId: winner.id } })) === null);
    const leftUser = await prisma.user.findUnique({ where: { id: winner.id } });
    check('Leaving drops them back to visitor', leftUser?.role === Role.VISITOR, String(leftUser?.role));
    const owner2AfterLeave = await prisma.subscription.findUnique({ where: { userId: owner2.id } });
    check('Leaving frees the seat', owner2AfterLeave?.seatsClaimed === 0, `claimed=${owner2AfterLeave?.seatsClaimed}`);
    check('Owner sees 1 of 2 again', viewOf(await call('GET', '/api/family', owner2.token)).seatsUsed === 1);

    const rejoin = await call('POST', '/api/family/join', winner.token, { code: code2 });
    check('A member who left can rejoin the same plan', rejoin.status === 200, `${rejoin.status} ${errOf(rejoin)}`);

    const removeByOwner = await call('POST', '/api/family/remove', owner2.token, { memberId: winner.id });
    check('Owner CAN remove a seat member', removeByOwner.status === 200 && removeByOwner.body?.ok === true,
        `${removeByOwner.status} ${errOf(removeByOwner)}`);
    check('Removed member loses access',
        (await prisma.subscription.findUnique({ where: { userId: winner.id } })) === null &&
        (await prisma.user.findUnique({ where: { id: winner.id } }))?.role === Role.VISITOR);
    const owner2AfterRemove = await prisma.subscription.findUnique({ where: { userId: owner2.id } });
    check('Removing also releases the seat', owner2AfterRemove?.seatsClaimed === 0, `claimed=${owner2AfterRemove?.seatsClaimed}`);

    const leaveNonMember = await call('POST', '/api/family/leave', plain.token, undefined);
    check('A non-seat member cannot "leave" a family', leaveNonMember.status === 400 && errOf(leaveNonMember).includes('not on a family plan'),
        `${leaveNonMember.status} ${errOf(leaveNonMember)}`);

    // ---- 10. Conflicting membership ------------------------------------------
    console.log('\n10. Conflicting membership');
    const conflict = await call('POST', '/api/family/join', plain.token, { code: code2 });
    check('An existing paying member cannot just attach to a family plan',
        conflict.status === 409 && errOf(conflict).includes('membership'), `${conflict.status} ${errOf(conflict)}`);

    // ---- 11. Brute-forcing invite codes --------------------------------------
    console.log('\n11. Invite-code guessing is rate limited');
    const attempts: number[] = [];
    for (let i = 0; i < 9; i++) {
        attempts.push((await call('POST', '/api/family/join', bruto.token, { code: 'AAAAAA' })).status);
    }
    check('Repeated wrong codes are eventually blocked', attempts.includes(429), attempts.join(','));

    // ---- 12. Owner lapsing expires the seats ---------------------------------
    console.log('\n12. Payer lapsing cascades to the seat');
    const seatBefore = await prisma.subscription.findUnique({ where: { userId: seatB.id } });
    check('Seat is live before the owner lapses', seatBefore?.status === SubscriptionStatus.ACTIVE, String(seatBefore?.status));
    await prisma.subscription.update({
        where: { userId: owner1.id },
        data: { status: SubscriptionStatus.EXPIRED, renewalDate: new Date(Date.now() - 86_400_000) },
    });
    const expiredCount = await reconcileFamilySeats();
    const seatAfter = await prisma.subscription.findUnique({ where: { userId: seatB.id } });
    const seatUserAfter = await prisma.user.findUnique({ where: { id: seatB.id } });
    check('Reconciler expires the orphaned seat',
        expiredCount >= 1 && seatAfter?.status === SubscriptionStatus.EXPIRED,
        `expired=${expiredCount} status=${seatAfter?.status}`);
    check('Orphaned seat member is demoted to visitor', seatUserAfter?.role === Role.VISITOR, String(seatUserAfter?.role));
    const deadSeatView = viewOf(await call('GET', '/api/family', seatB.token));
    check('An expired seat is never promoted to owner', deadSeatView.isOwner === false && deadSeatView.code === null);

    // ---- summary -------------------------------------------------------------
    const failed = results.filter((r) => !r.ok);
    console.log('\n' + '='.repeat(72));
    console.log(`${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length) {
        console.log('\nFAILURES:');
        for (const f of failed) console.log(`  - ${f.name}${f.detail ? `\n      ${f.detail}` : ''}`);
    }
    console.log('='.repeat(72));

    // ---- cleanup -------------------------------------------------------------
    console.log('\nCleaning up test records...');
    await prisma.sessionCreditEntry.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.subscription.updateMany({ where: { familyOwnerId: { in: createdUserIds } }, data: { familyOwnerId: null } });
    for (const id of createdUserIds) {
        await prisma.$executeRaw`DELETE FROM "RateLimit" WHERE "key" = ${`family-join:${id}`}`;
    }
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    console.log('Cleanup complete.');

    if (failed.length) process.exitCode = 1;
}

withScriptDb(main).catch((err) => {
    console.error('Test crashed:', err);
    process.exit(1);
});
