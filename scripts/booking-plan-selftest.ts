import assert from "node:assert/strict";

import {
  getRiderPayableRentalFare,
  isBookableRentalPlan,
  normalizeRiderRentalMode,
} from "../src/lib/riderRentalPlan";

assert.equal(normalizeRiderRentalMode("hourly"), "Hourly");
assert.equal(normalizeRiderRentalMode(" Daily "), "Daily");
assert.equal(normalizeRiderRentalMode("old-plan-value"), "Daily");

// The first ride can be free while the selected paid plan remains valid.
assert.equal(
  getRiderPayableRentalFare({ catalogRate: 250, firstRideFree: true, rentToOwn: false }),
  0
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
  getRiderPayableRentalFare({ catalogRate: 250, firstRideFree: true, rentToOwn: true }),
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
