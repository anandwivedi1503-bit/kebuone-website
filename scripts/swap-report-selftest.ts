import assert from "node:assert/strict";
import { PROVIDER_MAX_DAILY_SWAPS, swapReportFlags } from "../src/lib/riderSwapReportSummary";
import { batterySwapDayKey, batterySwapEntitlement, batterySwapUsageCount } from "../src/lib/batterySwapEntitlement";

assert.equal(batterySwapDayKey(new Date("2026-12-31T18:29:59Z")), "2026-12-31");
assert.equal(batterySwapDayKey(new Date("2026-12-31T18:30:00Z")), "2027-01-01");
assert.deepEqual(swapReportFlags(3, 4, false, 20), []);
assert.deepEqual(swapReportFlags(4, 4, false, 5), ["DAILY_ALLOWANCE_EXCEEDED", "BATTERYSMART_DAILY_CAP_EXCEEDED", "SHORT_INTERVAL"]);
assert.deepEqual(swapReportFlags(0, 0, true), ["PAY_PER_USE_REVIEW"]);
assert.deepEqual(swapReportFlags(4, 0, true), ["PAY_PER_USE_REVIEW", "BATTERYSMART_DAILY_CAP_EXCEEDED"]);
assert.equal(PROVIDER_MAX_DAILY_SWAPS, 4);
assert.equal(batterySwapUsageCount({ batterySwapUsageDay: "2026-12-31", batterySwapsUsed: 3 }, 1, "2027-01-01"), 1);
assert.equal(batterySwapEntitlement({ rentalPlanId: "pro" }, 4, "2027-01-01").remaining, 0);
console.log("Swap report rules self-test passed.");
