import assert from "node:assert/strict";

import { CATALOG_RATES, RENTAL_PLAN_TIERS } from "../src/lib/rentalPlans";
import { normalizeManagedRentalCatalog } from "../src/lib/managedRentalCatalog";

const current = {
  hourlyRate: CATALOG_RATES.Hourly,
  features: { showRentToOwnPromo: true },
  planRates: RENTAL_PLAN_TIERS.map((plan) => ({
    id: plan.id,
    daily: plan.rates.Daily,
    weekly: plan.rates.Weekly,
    monthly: plan.rates.Monthly,
  })),
};

const normalized = normalizeManagedRentalCatalog(current);
assert.ok(normalized, "current published catalogue validates");
assert.equal(normalized.hourlyRate, 60);
assert.deepEqual(normalized.planRates.map((row) => row.id), ["lite", "plus", "pro", "prime"]);
assert.equal(normalized.planRates[0].daily, 199);
assert.equal(normalized.features.showRentToOwnPromo, true);

assert.equal(
  normalizeManagedRentalCatalog({ ...current, hourlyRate: 0 }),
  null,
  "zero rates are rejected"
);
assert.equal(
  normalizeManagedRentalCatalog({ ...current, hourlyRate: 100001 }),
  null,
  "rates above the configured safe limit are rejected"
);
assert.equal(
  normalizeManagedRentalCatalog({ ...current, planRates: current.planRates.slice(1) }),
  null,
  "all existing plan IDs are required"
);
assert.equal(
  normalizeManagedRentalCatalog({
    ...current,
    planRates: [current.planRates[0], current.planRates[0], ...current.planRates.slice(2)],
  }),
  null,
  "duplicate plan IDs are rejected"
);
assert.equal(
  normalizeManagedRentalCatalog({ ...current, features: { showRentToOwnPromo: "false" } }),
  null,
  "feature switches must be booleans"
);

console.log("Managed rental catalogue self-test passed.");
