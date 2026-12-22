import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Use an isolated local D1: successful requests create two synthetic accounts.
const url = new URL(process.env.SIGNUP_TEST_URL || 'http://127.0.0.1:3452');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Never run signup tests on a live site.');
const tag = randomUUID();
const ipSuffix = 1 + Math.floor(Math.random() * 250);
const paths = ['/api/auth/register', '/api/auth/mobile/register'];
for (const [index, path] of paths.entries()) {
    const email = `signup-phone-${tag}-${index}@example.test`;
    const base = { firstName: 'Signup', lastName: 'Test', email, password: 'sample-test-password', country: index ? 'USA' : 'India' };
    const post = async (extra) => {
        const res = await fetch(new URL(path, url), {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'cf-connecting-ip': `192.0.2.${(ipSuffix + index - 1) % 250 + 1}` },
            body: JSON.stringify({ ...base, ...extra }),
        });
        return { status: res.status, body: await res.json() };
    };
    for (const value of [{}, { phone: '   ' }]) {
        assert.deepEqual(await post(value), { status: 400, body: { error: 'Mobile number is required.' } }, path);
    }
    const invalid = await post({ phone: 'abc-123' });
    assert.equal(invalid.status, 400, path);
    assert.match(invalid.body.error, /valid mobile number/);
    const phone = index ? '+1 (202) 555-0147' : '98765 43210';
    const valid = await post({ phone: ` ${phone} ` });
    assert.equal(valid.status, 201, `${path}: ${valid.body.error ?? ''}`);
    assert.equal(valid.body.user.phone, phone, path);
}
const html = await (await fetch(new URL('/signup', url))).text();
const input = html.match(/<input\b[^>]*\bid="phone"[^>]*>/)?.[0];
assert.ok(input && /\brequired(?:=""|\s|>)/.test(input), 'The website field must also be marked required.');
console.log('PASS: website and native endpoints reject blank/invalid numbers and save formatted Indian and international numbers. Website field is required.');
