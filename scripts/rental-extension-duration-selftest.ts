import assert from "node:assert/strict";
import { rentalSegments } from "../src/lib/rentalSegments";
import { rentalPaymentSnapshot, periodicRentalReturnPatch } from "../src/lib/rentalPaymentSchedule";
import { rentalEndAtStart } from "../src/lib/rentalSchedule";

const start = new Date("2026-01-01T00:00:00Z");
const day = 86400000;
const at = (days: number) => new Date(start.getTime() + days * day);
const booking = {
  rentalMode: "Weekly", rentalUnits: 1, rentalPaymentMode: "PERIOD_END",
  rentalBaseAmount: 1393, rentalBaseEndDate: at(7), actualRideStart: start,
  rideStatus: "In Ride", paymentDue: 2500 + 1393 + 398 + 4600,
  securityDeposit: 2500, securityDepositHeld: 2500, receivedAmount: 2500,
  rentalExtensions: [
    { mode: "Daily", units: 2, startsAt: at(7), endsAt: at(9), rentalAmount: 398, paymentSchedule: "DAILY" },
    { mode: "Monthly", units: 1, startsAt: at(9), endsAt: at(39), rentalAmount: 4600, paymentSchedule: "TERM_END" },
  ],
};
assert.equal(rentalSegments(booking)?.length, 3);
assert.equal(rentalPaymentSnapshot(booking, at(6).getTime()).dueNow, 0);
assert.equal(rentalPaymentSnapshot(booking, at(7).getTime()).dueNow, 1393);
assert.equal(rentalPaymentSnapshot({ ...booking, receivedAmount: 3893 }, at(8).getTime()).dueNow, 199);
assert.equal(rentalPaymentSnapshot({ ...booking, receivedAmount: 4291 }, at(9).getTime()).dueNow, 0);
assert.equal(rentalPaymentSnapshot({ ...booking, receivedAmount: 4291 }, at(39).getTime()).dueNow, 4600);
assert.equal(periodicRentalReturnPatch(booking, at(8)).paymentDue, 2500 + 1393 + 199);
assert.equal(rentalEndAtStart(start, "Weekly", undefined, undefined, 2, Number.MAX_SAFE_INTEGER)?.getTime(), at(14).getTime());
assert.equal(rentalEndAtStart(start, "Monthly", undefined, undefined, 3, Number.MAX_SAFE_INTEGER)?.getTime(), at(90).getTime());
assert.equal(rentalEndAtStart(start, "Daily", undefined, undefined, 45, Number.MAX_SAFE_INTEGER)?.getTime(), at(45).getTime());
const upfront = { ...booking, rentalPaymentMode: "UPFRONT", rentalExtensions: [
  { mode: "Daily", units: 2, startsAt: at(7), endsAt: at(9), rentalAmount: 398, paymentSchedule: "DAILY" },
] };
assert.equal(rentalPaymentSnapshot(upfront, at(1).getTime()).dueNow, 1393);
assert.equal(rentalPaymentSnapshot(upfront, at(8).getTime()).dueNow, 1592);
const changed = { ...booking, rentalMode: "Monthly", rentalUnits: 2, rentalPaymentMode: "TERM_END",
  rentalBaseMode: "Weekly", rentalBaseUnits: 1, rentalBasePaymentMode: "PERIOD_END" };
assert.equal(rentalSegments(changed)?.[0].mode, "Weekly");
assert.equal(rentalSegments(changed)?.[0].units, 1);
assert.equal(rentalSegments(changed)?.[0].schedule, "PERIOD_END");
assert.equal(rentalPaymentSnapshot(changed, at(7).getTime()).dueNow, 1393);
const earlyChange = { ...booking, rentalMode: "Daily", rentalUnits: 2, rentalPaymentMode: "TERM_END",
  rentalBaseMode: "Weekly", rentalBaseUnits: 1, rentalBasePaymentMode: "PERIOD_END",
  rentalBaseClosedAt: at(3), receivedAmount: 3893,
  rentalExtensions: [{ kind: "PLAN_CHANGE", mode: "Daily", units: 2, startsAt: at(3), endsAt: at(5),
    rentalAmount: 398, paymentSchedule: "TERM_END" }],
};
assert.equal(rentalPaymentSnapshot(earlyChange, at(4).getTime()).dueNow, 0);
assert.equal(rentalPaymentSnapshot(earlyChange, at(5).getTime()).dueNow, 398);
assert.equal(periodicRentalReturnPatch(earlyChange, at(4)).paymentDue, 2500 + 1393 + 398);
console.log("Rental extension duration and payment schedule self-test passed.");
