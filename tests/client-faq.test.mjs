import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIENT_FAQS, FAQ_GROUPS, searchClientFaqs } from "../src/lib/client-faq.ts";

test("all guides have unique anchors, a known category and client-only links", () => {
    assert.equal(new Set(CLIENT_FAQS.map(item => item.id)).size, CLIENT_FAQS.length);
    assert.ok(CLIENT_FAQS.every(item => FAQ_GROUPS.some(group => group.id === item.group) && item.steps.length >= 2 && item.link.href.startsWith("/") && !item.link.href.startsWith("/admin")));
});
test("empty search and topic filters", () => {
    assert.equal(searchClientFaqs("   ").length, CLIENT_FAQS.length);
    assert.ok(searchClientFaqs("", "family").every(item => item.group === "family"));
    assert.equal(searchClientFaqs("family invite", "therapy").length, 0);
});
test("common queries match across question, keywords and answer", () => {
    for (const [query, expected] of [
        ["How do I join a group class?", "join-group"],
        ["family invite", "join-family"],
        ["forgot password", "reset-password"],
        ["payment debited", "failed-payment"],
        ["invoice pdf", "invoice"],
        ["24 hours reschedule", "therapy-change"],
        ["can't join class", "missing-join"],
        ["Can I CLÀSS link?", "join-group"],
    ]) assert.ok(searchClientFaqs(query).some(item => item.id === expected), query);
    assert.deepEqual(searchClientFaqs("nonsense-xyz-not-a-yoga-topic"), []);
});
