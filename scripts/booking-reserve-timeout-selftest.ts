import assert from "node:assert/strict";

import {
  CASH_AT_YARD_RESERVE_TTL_MS,
  isUnpaidReserveTimedOut,
  UNPAID_RESERVE_TTL_MS,
} from "../src/lib/bookingReserveTimeout";
import { BOOKING_DESK_FILTER } from "../src/lib/realOpsBookings";
import { hasCashAtYardRequest } from "../src/lib/unpaidPrePaymentReserve";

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
assert.equal(CASH_AT_YARD_RESERVE_TTL_MS, 30 * 60 * 1000);
assert.equal(hasCashAtYardRequest({ cashAtYardRequestedAt: new Date(now) }), true);
assert.equal(hasCashAtYardRequest({ cashAtYardRequestedAt: null }), false);
assert.equal(
  isUnpaidReserveTimedOut({
    ...reserve,
    createdAt: new Date(now - CASH_AT_YARD_RESERVE_TTL_MS * 2),
    cashAtYardRequestedAt: new Date(now - UNPAID_RESERVE_TTL_MS),
  }, now),
  false,
  "cash-at-yard requests are not released by the ordinary four-minute checkout timeout"
);
assert.equal(
  isUnpaidReserveTimedOut({
    ...reserve,
    cashAtYardRequestedAt: new Date(now - CASH_AT_YARD_RESERVE_TTL_MS),
  }, now),
  true,
  "unpaid cash-at-yard requests expire after the 30-minute yard window"
);
assert.equal(
  JSON.stringify(BOOKING_DESK_FILTER).includes('"Payment Pending"'),
  true,
  "the booking desk includes live pre-pickup payment-pending bookings"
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
