// Run from the repository root after the OpenNext production build.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { SignJWT } from 'jose';

const directory = mkdtempSync(join(tmpdir(), 'shakti-worker-test-'));
const cli = 'node_modules/wrangler/bin/wrangler.js';
const secret = randomBytes(32).toString('hex');
const port = Number(process.env.TEST_WORKER_PORT ?? 8795);
const origin = `http://127.0.0.1:${port}`;
const url = origin + '/api/admin/notifications';
const local = ['--local', '--persist-to', directory];
let server;
try {
    const sql = join(directory, 'fixtures.sql');
    writeFileSync(sql, `
        INSERT INTO User(id, name, email, updatedAt, role)
        VALUES ('fixture', 'Fixture', 'fixture@example.invalid', CURRENT_TIMESTAMP, 'SUPER_ADMIN');
        INSERT INTO Session(id,userId,expiresAt) VALUES
          ('tracked','fixture','2099-01-01'), ('expired','fixture','2000-01-01');
        INSERT INTO Session(id,userId,expiresAt,revokedAt) VALUES ('revoked','fixture','2099-01-01', CURRENT_TIMESTAMP);
        WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<2000)
        INSERT INTO ContactMessage(id,name,email,message) SELECT x,'Fixture','fixture@example.invalid','Fixture' FROM n;
    `);
    for (const file of ['prisma/d1/0001_init.sql', 'prisma/d1/0002_notification_and_cron_indexes.sql', sql]) {
        execFileSync(process.execPath, [cli, 'd1', 'execute', 'shaktiyoga', ...local, '--file', file], { stdio: 'pipe' });
    }
    server = spawn(process.execPath, [cli, 'dev', ...local, '--local-upstream', 'fixture.test', '--test-scheduled',
        '--ip', '127.0.0.1', '--port', String(port), '--var', 'JWT_SECRET:' + secret, '--var', 'CRON_SECRET:' + secret],
        { stdio: ['ignore', 'pipe', 'pipe'] });
    let logs = '';
    const capture = chunk => { logs = (logs + chunk).slice(-5000); };
    server.stdout.on('data', capture);
    server.stderr.on('data', capture);
    const start = Date.now();
    while (!logs.includes('Ready on')) {
        if (server.exitCode !== null || Date.now() - start > 120000) throw new Error('Worker startup failed: ' + logs);
        await delay(150);
    }
    const token = async (overrides = {}) => new SignJWT({
        id: 'fixture', email: 'fixture@example.invalid', name: 'Fixture', role: 'admin', tv: 0, jti: 'tracked', ...overrides,
    }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('5m').sign(new TextEncoder().encode(secret));
    const admin = await token();
    async function call(headers, status = 200, body) {
        const response = await fetch(url, {
            method: body ? 'POST' : 'GET', headers: { ...headers, 'Content-Type': 'application/json' },
            body: body && JSON.stringify(body), signal: AbortSignal.timeout(12000),
        });
        assert.equal(response.status, status);
        assert.match(response.headers.get('Cache-Control'), /private.*no-store/);
        return response.json();
    }
    const missing = await fetch(origin + '/wp-includes/absent.php');
    assert.equal(missing.status, 404);
    assert.equal(await missing.text(), '');
    await call({}, 403);
    for (const claims of [{ role: 'teacher' }, { dept: 'CONTENT' }, { tv: 1 }, { jti: 'expired' }, { jti: 'revoked' }]) {
        await call({ authorization: 'Bearer ' + await token(claims) }, 403);
    }
    const cookie = { cookie: 'token=' + admin };
    await call({ ...cookie, authorization: 'Bearer invalid' }, 403);
    const feed = await call(cookie);
    assert.equal(feed.unreadCount, 1);
    assert.equal(feed.items[0].title, '2000 unread messages');
    const durations = [];
    for (let group = 0; group < 6; group++) {
        await Promise.all(Array.from({ length: 4 }, async () => {
            const started = performance.now();
            assert.deepEqual(await call(cookie), feed);
            durations.push(performance.now() - started);
        }));
    }
    durations.sort((a, b) => a - b);
    console.log(`24 authenticated GETs, concurrency 4, wall p50 ${durations[11].toFixed(1)} ms, p95 ${durations[22].toFixed(1)} ms`);
    await call(cookie, 400, { action: 'invalid' });
    await Promise.all([call(cookie, 200, { action: 'markAllRead' }), call(cookie, 200, { action: 'dismiss', id: feed.items[0].id })]);
    const after = await call(cookie);
    assert.equal(after.unreadCount, 0);
    assert.ok(after.seenAt);
    assert.deepEqual(after.items, []);
    const event = await fetch(origin + '/__scheduled?cron=' + encodeURIComponent('*/5 * * * *'), { signal: AbortSignal.timeout(30000) });
    assert.equal(event.status, 200, await event.text());
    console.log('Workerd notification, authorization, cache, mutation and scheduled checks passed');
} finally {
    if (server && server.exitCode === null && server.signalCode === null) {
        const closed = new Promise(resolve => server.once('exit', resolve));
        server.kill('SIGTERM');
        await closed;
    }
    rmSync(directory, { recursive: true, force: true });
}
