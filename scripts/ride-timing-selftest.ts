import assert from "node:assert/strict";
import { rideTiming } from "../src/lib/rideTiming";

const start = "2026-12-01T10:00:00.000Z";
const extendedEnd = "2026-12-15T10:00:00.000Z";
const extended = rideTiming({ actualRideStart: start, rentalEndDate: extendedEnd, rentalMode: "Weekly", rentalUnits: 2 });
assert.equal(extended.end?.toISOString(), extendedEnd);
assert.equal(extended.estimated, false);
const missingStart = rideTiming({ rentalEndDate: extendedEnd });
assert.equal(missingStart.start, null);
assert.equal(missingStart.end?.toISOString(), extendedEnd);
const fallback = rideTiming({ actualRideStart: start, rentalMode: "Weekly", rentalUnits: 6 });
assert.equal(fallback.end?.getTime(), new Date(start).getTime() + 42 * 86400000);
assert.equal(fallback.estimated, true);
assert.equal(rideTiming({ actualRideStart: "invalid", rentalEndDate: "invalid" }).end, null);
console.log("Ride timing self-test passed.");
