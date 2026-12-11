import assert from "node:assert/strict";

import { CATALOG_RATES, rentalTierRate } from "../src/lib/rentalPlans";
import {
  getRiderPayableRentalFare,
  isBookableRentalPlan,
  normalizeRiderRentalMode,
} from "../src/lib/riderRentalPlan";

assert.deepEqual(CATALOG_RATES, {
  Hourly: 60,
  Daily: 199,
  Weekly: 1393,
  Monthly: 5970,
});
assert.equal(rentalTierRate("Weekly", "plus"), 1610);
assert.equal(rentalTierRate("Monthly", "lite"), 5970);

assert.equal(normalizeRiderRentalMode("hourly"), "Hourly");
assert.equal(normalizeRiderRentalMode(" Daily "), "Daily");
assert.equal(normalizeRiderRentalMode("old-plan-value"), "Daily");

// The first rental waives one day for daily, weekly, and monthly plans only.
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 199,
    firstRideFree: true,
    rentToOwn: false,
    rentalMode: "Daily",
    firstDayRate: 199,
  }),
  0
);
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 398,
    firstRideFree: true,
    rentToOwn: false,
    rentalMode: "Daily",
    firstDayRate: 199,
  }),
  199
);
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 1393,
    firstRideFree: true,
    rentToOwn: false,
    rentalMode: "Weekly",
    firstDayRate: 199,
  }),
  1194
);
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 5970,
    firstRideFree: true,
    rentToOwn: false,
    rentalMode: "Monthly",
    firstDayRate: 199,
  }),
  5771
);
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 60,
    firstRideFree: true,
    rentToOwn: false,
    rentalMode: "Hourly",
    firstDayRate: 199,
  }),
  60
);
assert.equal(
  isBookableRentalPlan({
    mode: "Daily",
    catalogRate: 250,
    securityDeposit: 2500,
  }),
  true
);
assert.equal(
  isBookableRentalPlan({ mode: "Hourly", catalogRate: 60, securityDeposit: 2500 }),
  true
);
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 250,
    firstRideFree: true,
    rentToOwn: true,
    rentalMode: "Rent To Own",
    firstDayRate: 250,
  }),
  250
);
assert.equal(
  isBookableRentalPlan({ mode: "Rent To Own", catalogRate: 0, securityDeposit: 2500 }),
  false
);
assert.equal(
  isBookableRentalPlan({ mode: "Daily", catalogRate: 0, securityDeposit: 2500 }),
  false
);
assert.equal(
  isBookableRentalPlan({ mode: "Weekly", catalogRate: 500, securityDeposit: 0 }),
  false
);

console.log("booking-plan-selftest: ok");
