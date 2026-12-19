import assert from "node:assert/strict";
import { test } from "node:test";
import { isReplaceableFreeTrial } from "../src/lib/subscription-trial";

const olderTrial = {
    planType: "EVERYDAY_YOGA",
    planKey: "trial",
    status: "ACTIVE",
    billingProviderId: null,
    recurring: false,
    familyOwnerId: null,
};

test("the recorded trial plan key works for older active group accounts", () => {
    assert.equal(isReplaceableFreeTrial(olderTrial), true);
    assert.equal(isReplaceableFreeTrial({ ...olderTrial, planType: "TRIAL", planKey: null, status: "TRIAL" }), true);
});

test("do not replace paid plans, provider agreements or family seats", () => {
    for (const override of [
        { planKey: "everyday" },
        { billingProviderId: "provider-reference" },
        { recurring: true },
        { familyOwnerId: "family-owner" },
        { status: "PAUSED" },
    ]) {
        assert.equal(isReplaceableFreeTrial({ ...olderTrial, ...override }), false);
    }
    assert.equal(isReplaceableFreeTrial(null), false);
});
