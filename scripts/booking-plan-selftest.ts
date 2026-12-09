import assert from "node:assert/strict";

import {
  getRiderPayableRentalFare,
  isBookableRentalPlan,
  normalizeRiderRentalMode,
} from "../src/lib/riderRentalPlan";

assert.equal(normalizeRiderRentalMode("hourly"), "Hourly");
assert.equal(normalizeRiderRentalMode(" Daily "), "Daily");
assert.equal(normalizeRiderRentalMode("old-plan-value"), "Daily");

// Waive exactly one daily rate for an eligible Daily, Weekly, or Monthly first booking.
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 199,
    dailyRate: 199,
    rentalMode: "Daily",
    firstRideFree: true,
    rentToOwn: false,
  }),
  0
);
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 1393,
    dailyRate: 199,
    rentalMode: "Weekly",
    firstRideFree: true,
    rentToOwn: false,
  }),
  1194
);
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 5970,
    dailyRate: 199,
    rentalMode: "Monthly",
    firstRideFree: true,
    rentToOwn: false,
  }),
  5771
);
assert.equal(
  getRiderPayableRentalFare({
    catalogRate: 60,
    dailyRate: 199,
    rentalMode: "Hourly",
    firstRideFree: true,
    rentToOwn: false,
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
    dailyRate: 250,
    rentalMode: "Rent To Own",
    firstRideFree: true,
    rentToOwn: true,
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
