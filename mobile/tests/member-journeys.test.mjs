import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getAuthIntent, routeAfterAuth } from '../src/lib/auth-intent.ts';
import { describeIstSlot } from '../src/lib/ist.ts';
import { CLIENT_FAQS, searchClientFaqs } from '../src/lib/client-faq.ts';

test('member flows resume only known internal destinations', () => {
  assert.equal(routeAfterAuth('consult'), '/book-consult');
  assert.equal(routeAfterAuth('assessment'), '/therapy-intake');
  assert.equal(routeAfterAuth('family'), '/family');
  for (const value of [null, undefined, [], ['family'], 'toString', 'https://example.test', '/family']) {
    assert.equal(getAuthIntent(value), undefined);
    assert.equal(routeAfterAuth(value), '/(tabs)');
  }
});

test('booking time keeps the studio slot and exposes a local previous-day start', () => {
  const slot = '08:00 AM - 08:45 AM';
  assert.equal(describeIstSlot('2026-12-11', slot, 'Asia/Kolkata').studio, slot + ' IST');
  assert.equal(describeIstSlot('2026-12-11', slot, 'Asia/Kolkata').local, null);
  assert.match(describeIstSlot('2026-12-11', slot, 'America/New_York').local, /Thu.*9:30 PM/);
  assert.equal(describeIstSlot('not a date', slot).local, null);
});

test('help search includes the Family and invoice client guides', () => {
  assert.equal(CLIENT_FAQS.length, 41);
  assert.equal(new Set(CLIENT_FAQS.map(x => x.id)).size, 41);
  assert.ok(searchClientFaqs('family invite', 'family').some(x => x.id === 'join-family'));
  assert.ok(searchClientFaqs('invoice', 'billing').length > 0);
  assert.equal(searchClientFaqs('unknown words').length, 0);
});
