import assert from "node:assert/strict";

import {
  isUnpaidReserveTimedOut,
  UNPAID_RESERVE_TTL_MS,
} from "../src/lib/bookingReserveTimeout";

const now = Date.now();
const reserve = {
  _id: "mongo-booking-id",
  bookingId: "BK-TIMEOUT-1",
  vehicleId: "EVUDDY-001",
  rideStatus: "Payment Pending",
  paymentStatus: "Pending",
  receivedAmount: 0,
};

assert.equal(UNPAID_RESERVE_TTL_MS, 4 * 60 * 1000);
assert.equal(
  isUnpaidReserveTimedOut({ ...reserve, createdAt: new Date(now - UNPAID_RESERVE_TTL_MS + 1) }, now),
  false,
  "a reserve remains available for payment until the four-minute boundary"
);
assert.equal(
  isUnpaidReserveTimedOut({ ...reserve, createdAt: new Date(now - UNPAID_RESERVE_TTL_MS) }, now),
  true,
  "an unpaid reserve expires at four minutes"
);
assert.equal(
  isUnpaidReserveTimedOut({ ...reserve, paymentStatus: "Paid", createdAt: new Date(now - UNPAID_RESERVE_TTL_MS - 1) }, now),
  false,
  "paid bookings are not treated as abandoned holds"
);
assert.equal(
  isUnpaidReserveTimedOut({ ...reserve, rideStatus: "Cancelled", createdAt: new Date(now - UNPAID_RESERVE_TTL_MS - 1) }, now),
  false,
  "already cancelled bookings are not processed as live unpaid holds"
);

console.log("Booking reserve timeout self-test passed.");
