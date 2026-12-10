// Live smoke test for every API the Shakti Yoga mobile app reads.
//
//   node scripts/test-mobile-live-apis.mjs
//   node scripts/test-mobile-live-apis.mjs --email you@example.com --password '...'
//
// Override the target with API_URL=https://staging.example.com. Read-only: this
// script never POSTs a write, buys anything, or deletes an account.
//
// FAIL  = endpoint unreachable, non-JSON, or missing a field the app reads.
// WARN  = reachable but empty; the app shows an empty state, and an App Store
//         reviewer signing in with a membership will see a hollow screen.

const API = (process.env.API_URL || 'https://shaktiyoga.in').replace(/\/+$/, '');

const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : undefined;
};
const EMAIL = arg('email') ?? process.env.TEST_EMAIL;
const PASSWORD = arg('password') ?? process.env.TEST_PASSWORD;

/** @type {{path: string, keys?: string[], list?: string, note?: string}[]} */
const PUBLIC = [
    { path: '/api/auth/me', keys: ['user'], note: 'visitor session check' },
    { path: '/api/plans', keys: ['region', 'plans', 'trial'], list: 'plans' },
    { path: '/api/content/faqs', note: 'website and app must show the same answers' },
    { path: '/api/content/testimonials', note: 'app/testimonials.tsx' },
    { path: '/api/content/feed?cursor=0&limit=10', keys: ['items', 'nextCursor'], list: 'items' },
    { path: '/api/content/feed?cursor=0&limit=10&type=audio&category=MINDFULNESS', list: 'items', note: 'Practice tab rail 1' },
    { path: '/api/content/feed?cursor=0&limit=6&type=audio&category=SLEEP', list: 'items', note: 'Practice tab rail 2' },
    { path: '/api/content/feed?type=FOUNDER_MESSAGE', list: 'items', note: 'app/founder-messages.tsx' },
    { path: '/api/practices', keys: ['practices'], list: 'practices', note: 'Practice tab core list' },
    { path: '/api/updates', keys: ['updates'], list: 'updates' },
    { path: '/api/challenges', keys: ['challenges'], list: 'challenges' },
    { path: '/api/retreats', keys: ['retreats'], list: 'retreats', note: 'app/events.tsx' },
    { path: '/api/stories', keys: ['stories'], list: 'stories' },
];

/** Requires a signed-in member. Keys are what the screens actually destructure. */
const MEMBER = [
    { path: '/api/me/home', keys: ['role', 'content', 'activity'] },
    { path: '/api/classes', keys: ['today', 'upcoming', 'access'] },
    { path: '/api/progress', keys: ['generatedAt', 'totals', 'sessionCredits'] },
    { path: '/api/me/habits', keys: ['habits', 'week', 'badges'], list: 'habits' },
    { path: '/api/me/achievements', keys: ['achievements', 'earnedCount', 'total'], list: 'achievements' },
    { path: '/api/billing', keys: ['subscription'] },
    { path: '/api/bookings', keys: ['bookings'], list: 'bookings' },
    { path: '/api/activity' },
    { path: '/api/family' },
    { path: '/api/referral' },
    { path: '/api/support', keys: ['conversation'] },
    { path: '/api/certificates', keys: ['certificates'], list: 'certificates' },
    { path: '/api/community/feed?cursor=0', keys: ['posts', 'nextCursor'], list: 'posts' },
    { path: '/api/content/saved?type=all', keys: ['items'], list: 'items' },
    { path: '/api/therapy/intake', keys: ['intake'] },
    { path: '/api/therapy/measurements', keys: ['measurements'], list: 'measurements' },
    { path: '/api/therapy/updates', keys: ['updates'], list: 'updates' },
    { path: '/api/profile', keys: ['profile'] },
];

const dayIn = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

let token = null;
const results = [];

async function hit(path) {
    const res = await fetch(API + path, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(25_000),
    });
    const text = await res.text();
    let body = null;
    let isJson = false;
    try { body = JSON.parse(text); isJson = true; } catch { /* html or empty */ }
    return { status: res.status, type: res.headers.get('content-type') || '', body, isJson, text };
}

function record(name, status, verdict, detail) {
    results.push({ name, status, verdict, detail });
    const mark = { PASS: '✓', FAIL: '✗', WARN: '!', SKIP: '-' }[verdict];
    console.log(`${mark} ${verdict.padEnd(4)} ${String(status).padStart(3)}  ${name}${detail ? `  — ${detail}` : ''}`);
}

async function check(label, path, spec) {
    let r;
    try {
        r = await hit(path);
    } catch (e) {
        return record(label, 'ERR', 'FAIL', `${e.name}: ${e.message}`);
    }
    if (r.status !== 200) {
        return record(label, r.status, 'FAIL', r.text.slice(0, 80).replace(/\s+/g, ' '));
    }
    // A Next.js 404 page answers 200-adjacent routes with HTML — the app would
    // crash on JSON.parse, so this is a hard failure, not a warning.
    if (!r.isJson) {
        return record(label, r.status, 'FAIL', `returned ${r.type || 'unknown type'}, not JSON`);
    }
    const missing = (spec.keys || []).filter((k) => r.body == null || !(k in r.body));
    if (missing.length) {
        return record(label, r.status, 'FAIL', `missing field(s): ${missing.join(', ')}`);
    }
    if (spec.list) {
        const rows = Array.isArray(r.body[spec.list]) ? r.body[spec.list] : Array.isArray(r.body) ? r.body : null;
        if (rows === null) return record(label, r.status, 'FAIL', `${spec.list} is not an array`);
        if (rows.length === 0) return record(label, r.status, 'WARN', `empty ${spec.list} — screen shows an empty state`);
        return record(label, r.status, 'PASS', `${rows.length} ${spec.list}`);
    }
    return record(label, r.status, 'PASS');
}

console.log(`\nMobile API smoke test → ${API}\n${'='.repeat(64)}`);

console.log('\n[1/4] public endpoints (signed-out visitor)');
for (const spec of PUBLIC) await check(spec.path, spec.path, spec);

console.log('\n[2/4] member endpoints must reject anonymous callers');
for (const path of ['/api/me/home', '/api/classes', '/api/billing']) {
    const r = await hit(path).catch((e) => ({ status: 'ERR', text: e.message }));
    const ok = r.status === 401;
    record(`anon ${path}`, r.status, ok ? 'PASS' : 'FAIL', ok ? 'correctly 401' : r.text?.slice(0, 60));
}

console.log('\n[3/4] sign in with a member account');
if (!EMAIL || !PASSWORD) {
    console.log('- SKIP pass a test member with --email/--password (or TEST_EMAIL/TEST_PASSWORD) to run the 18 authenticated endpoints');
} else {
    let res;
    try { res = await fetch(`${API}/api/auth/mobile/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }), signal: AbortSignal.timeout(25_000) }); }
    catch (e) { record('POST /api/auth/mobile/login', 'ERR', 'FAIL', e.message); }
    const data = res && await res.json().catch(() => null);
    if (!res?.ok || !data?.token) {
        record('POST /api/auth/mobile/login', res?.status ?? 'ERR', 'FAIL', JSON.stringify(data)?.slice(0, 80) ?? 'no token in body');
    } else {
        token = data.token;
        record('POST /api/auth/mobile/login', res.status, 'PASS', 'bearer token issued');
        console.log('\n[4/4] member endpoints');
        for (const spec of MEMBER) await check(spec.path, spec.path, spec);
        await check(`/api/therapy/slots?date=${dayIn(3)}`, `/api/therapy/slots?date=${dayIn(3)}`, { keys: ['slots'], list: 'slots' });

        // Detail screens need a real id, which only exists if the list has rows.
        const feed = await hit('/api/content/feed?cursor=0&limit=1');
        const firstItem = feed.body?.items?.[0];
        if (firstItem?.id) await check(`/api/content/${firstItem.id}`, `/api/content/${firstItem.id}`, {});
        const practices = await hit('/api/practices');
        const firstPractice = practices.body?.practices?.[0];
        if (firstPractice?.id) await check(`/api/practices/${firstPractice.id}`, `/api/practices/${firstPractice.id}`, { keys: ['practice'] });
        if (!firstPractice?.id) record('/api/practices/[id]', 'n/a', 'WARN', 'no practice rows live, so the detail screen cannot be exercised');
    }
}

const fails = results.filter((r) => r.verdict === 'FAIL');
const warns = results.filter((r) => r.verdict === 'WARN');
const passes = results.filter((r) => r.verdict === 'PASS');

console.log(`\n${'='.repeat(64)}`);
console.log(`PASS ${passes.length}   WARN ${warns.length}   FAIL ${fails.length}`);
if (warns.length) {
    console.log('\nLive but empty — content to publish in Admin before store review:');
    for (const w of warns) console.log(`  ! ${w.name}${w.detail ? ` (${w.detail})` : ''}`);
}
if (fails.length) {
    console.log('\nBroken:');
    for (const f of fails) console.log(`  ✗ ${f.name} [${f.status}] ${f.detail ?? ''}`);
}
console.log('');
process.exit(fails.length ? 1 : 0);
