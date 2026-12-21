import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildJournalQuerySpec,
    parseJournalCategory,
    parseJournalPage,
    parseJournalTag,
} from '../src/lib/journal';

test('Journal listing SQL never selects Markdown body and filters tags before pagination', () => {
    const spec = buildJournalQuerySpec({
        nowIso: '2026-12-21T14:00:00.000Z',
        category: 'BREATHING',
        tag: 'pranayama',
        limit: 12,
        offset: 24,
    });

    assert.equal(/\bbody\b/i.test(spec.listSql), false, 'listSql must never select or scan c.body');
    assert.equal(/\bbody\b/i.test(spec.countSql), false, 'countSql must never touch c.body');
    assert.match(spec.listSql, /COALESCE\(c\.readMinutes, 1\) AS readMinutes/);
    assert.match(spec.listSql, /c\.status = 'PUBLISHED'/);
    assert.match(spec.listSql, /c\.access = 'PUBLIC'/);
    assert.match(spec.listSql, /julianday\(c\.publishedAt\) <= julianday\(\?1\)/);
    assert.match(spec.listSql, /julianday\(c\.scheduledAt\) <= julianday\(\?1\)/);
    assert.match(spec.listSql, /julianday\(c\.expiresAt\) > julianday\(\?1\)/);
    assert.match(spec.listSql, /c\.category = \?2/);
    assert.match(spec.listSql, /json_each\(c\.tags\)/);
    assert.ok(
        spec.listSql.indexOf('json_each(c.tags)') < spec.listSql.indexOf('LIMIT ?4 OFFSET ?5'),
        'tag predicate must run before LIMIT/OFFSET',
    );
    assert.match(
        spec.listSql,
        /ORDER BY COALESCE\(c\.publishedAt, c\.createdAt\) DESC, c\.createdAt DESC, c\.id DESC/,
        'ordering must include deterministic id tie-breaker',
    );
    assert.deepEqual(spec.listBindings, ['2026-12-21T14:00:00.000Z', 'BREATHING', 'pranayama', 12, 24]);
});

test('Journal parameter parsers normalize tags, categories, and page numbers', () => {
    assert.equal(parseJournalTag('  #Pranayama  '), 'Pranayama');
    assert.equal(parseJournalTag('   '), null);
    assert.equal(parseJournalCategory('mindfulness'), 'MINDFULNESS');
    assert.equal(parseJournalCategory('unknown'), null);
    assert.equal(parseJournalPage('3'), 3);
    assert.equal(parseJournalPage('-2'), 1);
    assert.equal(parseJournalPage('abc'), 1);
});
