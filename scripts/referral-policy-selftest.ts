import assert from "node:assert/strict";
import { completedPaidRideDays, referralOnboardingComplete, tierDaysForReferralCount } from "../src/lib/referrals";

assert.deepEqual([0, 1, 2, 3, 5, 10, 11].map(tierDaysForReferralCount), [0, 2, 2, 5, 9, 15, 15]);

const ride = {
  rideStatus: "Completed",
  paymentStatus: "Paid",
  pendingAmount: 0,
  rentalMode: "Weekly",
  actualRideStart: "2026-01-01T00:00:00Z",
  actualRideEnd: "2026-01-08T00:00:00Z",
};
assert.equal(completedPaidRideDays([ride]), 7);
assert.equal(completedPaidRideDays([ride, ride]), 7);
assert.equal(completedPaidRideDays([{ ...ride, rideStatus: "In Ride" }, { ...ride, paymentStatus: "Pending" }, { ...ride, pendingAmount: 1 }]), 0);
assert.equal(completedPaidRideDays([{ ...ride, rentalMode: "Rent To Own" }]), 0);

const onboarded = { phoneVerified: true, kycStatus: "Approved", approvalStatus: "Approved", bookingEnabled: true, status: "Active" };
assert.equal(referralOnboardingComplete(onboarded), true);
assert.equal(referralOnboardingComplete({ ...onboarded, kycStatus: "Pending" }), false);
assert.equal(referralOnboardingComplete({ ...onboarded, bookingEnabled: false }), false);

console.log("referral-policy-selftest: ok");
