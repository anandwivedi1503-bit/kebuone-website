import assert from "node:assert/strict";
import { effectiveRideReturnAt, rideReturnTiming } from "../src/lib/rideReturnTiming";
import { rentalEndAtStart } from "../src/lib/rentalSchedule";
import { renewalUnitLimit } from "../src/lib/rentalSchedule";
import { periodicRentalReturnPatch, rentalPaymentSnapshot } from "../src/lib/rentalPaymentSchedule";
import { bookingPaymentBreakdown, bookingRentalCollected } from "../src/lib/opsRevenue";

import {
  bookingPaymentApplyFilter,
  isBookingStillPayable,
  nextPaymentProgress,
} from "../src/lib/bookingPaymentProgress";
import {
  rtoCycleAfterInstallment,
  rtoDailyPayable,
} from "../src/lib/rtoInstallmentCycle";
import { totpCode, totpMatches } from "../src/lib/totp";
import { redactOpsText } from "../src/lib/redactOpsPii";
import { firebaseUserOwnsRider } from "../src/lib/riderOwnership";
import { sessionHubScope, staffCanAccessBooking } from "../src/lib/staffHubScope";
import { providedSecretMatches } from "../src/lib/timingSafe";
import { listResponse, listResponseFromPage, parseListQuery, encodeCreatedCursor, decodeCreatedCursor } from "../src/lib/listQuery";
import { existingDepositRefundFilter } from "../src/lib/queueDepositRefund";
import { existingCancellationRefundFilter } from "../src/lib/queueCancellationRefund";
import { clientIp } from "../src/lib/rateLimit";
import {
  bookingEligibleForReview,
  clampStars,
  defaultReviewStatus,
  riderPublicDisplayName,
  sanitizeReviewComment,
} from "../src/lib/reviews";
import { getBookingRemainingAmount, gstBreakdownInclusive } from "../src/lib/gst";
import { normalizePayAmountInr, paiseToInr, inrToPaise } from "../src/lib/razorpay/moneyAmount";
import {
  minRiderPaymentInr,
  validateRiderPaymentAmount,
  isUnpaidReserveTimedOut,
  UNPAID_RESERVE_TTL_MS,
} from "../src/lib/bookingReserveTimeout";
import { hasPickupPaymentMinimum, pickupPaymentThreshold, pickupPaymentTopUp } from "../src/lib/pickupPaymentRule";
import { settleSecurityDepositAfterPayment } from "../src/lib/securityDepositPolicy";
import { renewalDepositTerms, renewalUnavailableReason } from "../src/lib/rentalRenewal";
import {
  isRecentCompletedRide,
  isUnpaidGhostAfterCompleted,
} from "../src/lib/riderCompletion";
import { isRazorpayPaymentId } from "../src/lib/razorpay/bookingRazorpayCaptures";

const unpaid = nextPaymentProgress({ rideStatus: "Booked" }, 0, 2000);
assert.equal(unpaid.pickupOTP, undefined);
assert.notEqual(unpaid.rideStatus, "Ready For Pickup");

const partial = nextPaymentProgress({ rideStatus: "Booked" }, 500, 1500);
assert.equal(partial.paymentStatus, "Partial");
assert.equal(partial.rideStatus, "Booked");
assert.equal(partial.pickupOTP, undefined);
assert.equal(partial.vehicleStatus, "Booked");

const firstRideFreeBooking = {
  paymentDue: 2500,
  pendingAmount: 2500,
  receivedAmount: 0,
  securityDeposit: 2500,
  securityDepositHeld: 0,
  rateApplied: 0,
  totalAmount: 0,
  gstAmount: 0,
  firstRideFree: true,
  rentalMode: "Daily",
};
assert.equal(pickupPaymentThreshold(firstRideFreeBooking), 1500);
assert.equal(minRiderPaymentInr(firstRideFreeBooking).min, 1500);
assert.equal(
  validateRiderPaymentAmount(firstRideFreeBooking, 1499).ok,
  false,
  "A half-deposit payment must not unlock a free first ride"
);
assert.equal(
  validateRiderPaymentAmount(firstRideFreeBooking, 1500).ok,
  true,
  "The minimum first-ride deposit should unlock a free first ride"
);
assert.equal(validateRiderPaymentAmount(firstRideFreeBooking, 2500).ok, true);
assert.equal(hasPickupPaymentMinimum(firstRideFreeBooking, 1499), false);
assert.equal(hasPickupPaymentMinimum({ ...firstRideFreeBooking, securityDepositHeld: 1500 }, 1500), true);
const firstWeeklyDayFreeBooking = {
  paymentDue: 3694,
  pendingAmount: 3694,
  receivedAmount: 0,
  securityDeposit: 2500,
  securityDepositRequired: 2500,
  securityDepositHeld: 0,
  rateApplied: 1137.14,
  totalAmount: 1137.14,
  gstAmount: 56.86,
  firstRideFree: true,
  rentalMode: "Weekly",
};
assert.equal(pickupPaymentThreshold(firstWeeklyDayFreeBooking), 1500);
assert.equal(minRiderPaymentInr(firstWeeklyDayFreeBooking).min, 1500);
const settledFirstWeeklyDayFree = settleSecurityDepositAfterPayment(
  firstWeeklyDayFreeBooking,
  2694,
  { allowRiderFirstRidePartialDeposit: true }
);
assert.equal(settledFirstWeeklyDayFree.paymentDue, 3694);
assert.equal(settledFirstWeeklyDayFree.pendingAmount, 1000);
assert.equal(settledFirstWeeklyDayFree.securityDepositHeld, 2500);
assert.equal(
  minRiderPaymentInr(firstRideFreeBooking, { allowAdminPartialDeposit: true }).min,
  1500,
  "Helpdesk may record the approved minimum actual deposit"
);
assert.equal(
  validateRiderPaymentAmount(firstRideFreeBooking, 1499).ok,
  false,
  "Rider checkout must reject a deposit below ₹1,500"
);
assert.equal(
  validateRiderPaymentAmount(firstRideFreeBooking, 1500, { allowAdminPartialDeposit: true }).ok,
  true,
  "Helpdesk can record a ₹1,500 collection"
);
const partialFirstRide = settleSecurityDepositAfterPayment(firstRideFreeBooking, 1500, {
  allowRiderFirstRidePartialDeposit: true,
});
assert.equal(partialFirstRide.paymentDue, 1500);
assert.equal(partialFirstRide.pendingAmount, 0);
assert.equal(partialFirstRide.securityDepositHeld, 1500);
assert.equal(partialFirstRide.securityDepositShortfall, 1000);
const partialFirstRideProgress = nextPaymentProgress(
  { ...firstRideFreeBooking, ...partialFirstRide },
  1500,
  partialFirstRide.pendingAmount
);
assert.equal(partialFirstRideProgress.rideStatus, "Ready For Pickup");
assert.ok(partialFirstRideProgress.pickupOTP);
const belowMinimumFirstRide = settleSecurityDepositAfterPayment(firstRideFreeBooking, 1499, {
  allowRiderFirstRidePartialDeposit: true,
});
assert.equal(belowMinimumFirstRide.securityDepositHeld, 1499);
const belowMinimumProgress = nextPaymentProgress(firstRideFreeBooking, 1499, 1001);
assert.equal(belowMinimumProgress.pickupOTP, undefined);

const firstWeeklyBooking = {
  paymentDue: 3694,
  pendingAmount: 3694,
  receivedAmount: 0,
  securityDeposit: 2500,
  securityDepositRequired: 2500,
  securityDepositHeld: 0,
  rateApplied: 1137.14,
  totalAmount: 1137.14,
  gstAmount: 56.86,
  firstRideFree: true,
  rentalMode: "Weekly",
};
assert.equal(
  pickupPaymentThreshold(firstWeeklyBooking),
  1500,
  "A weekly first booking requires only the minimum refundable deposit to release the scooter"
);
assert.equal(minRiderPaymentInr(firstWeeklyBooking).min, 1500);
assert.equal(validateRiderPaymentAmount(firstWeeklyBooking, 2694).ok, true);
const weeklyPartialDeposit = settleSecurityDepositAfterPayment(
  firstWeeklyBooking,
  3194,
  { allowRiderPartialDeposit: true }
);
assert.equal(weeklyPartialDeposit.paymentDue, 3694);
assert.equal(weeklyPartialDeposit.pendingAmount, 500);
assert.equal(weeklyPartialDeposit.securityDepositHeld, 2500);
assert.equal(weeklyPartialDeposit.securityDepositShortfall, 0);
assert.equal(
  pickupPaymentThreshold({
    ...firstWeeklyBooking,
    ...weeklyPartialDeposit,
  }),
  0,
  "The collected deposit unlocks pickup while rent can remain due on its schedule"
);
assert.equal(hasPickupPaymentMinimum({ ...firstWeeklyBooking, ...weeklyPartialDeposit }, 3194), true);

const normalFullDepositBooking = {
  paymentDue: 4800,
  pendingAmount: 4800,
  receivedAmount: 0,
  securityDeposit: 2500,
  securityDepositRequired: 2500,
  securityDepositHeld: 0,
  rateApplied: 2000,
  totalAmount: 2000,
  gstAmount: 300,
  rentalMode: "Daily",
};
assert.equal(pickupPaymentThreshold(normalFullDepositBooking), 1500);
assert.equal(minRiderPaymentInr(normalFullDepositBooking).min, 1500);
assert.equal(validateRiderPaymentAmount(normalFullDepositBooking, 1499).ok, false);
assert.equal(validateRiderPaymentAmount(normalFullDepositBooking, 1500).ok, true);
assert.equal(validateRiderPaymentAmount(normalFullDepositBooking, 3800).ok, true);
assert.equal(
  minRiderPaymentInr(normalFullDepositBooking, { allowAdminPartialDeposit: true }).min,
  1500
);
const partialLaterRide = settleSecurityDepositAfterPayment(normalFullDepositBooking, 3800, {
  allowRiderPartialDeposit: true,
});
assert.equal(partialLaterRide.paymentDue, 4800);
assert.equal(partialLaterRide.pendingAmount, 1000);
assert.equal(partialLaterRide.securityDepositHeld, 2500);
assert.equal(partialLaterRide.securityDepositShortfall, 0);
const partialLaterRideProgress = nextPaymentProgress(
  { ...normalFullDepositBooking, ...partialLaterRide },
  3800,
  0
);
assert.equal(partialLaterRideProgress.rideStatus, "Ready For Pickup");
assert.ok(partialLaterRideProgress.pickupOTP);

const carriedRenewal = {
  bookingId: "RENEWAL-TEST",
  paymentDue: 2091,
  pendingAmount: 2091,
  receivedAmount: 0,
  securityDepositRequired: 2500,
  securityDeposit: 2500,
  securityDepositHeld: 1802,
  securityDepositCollected: 1802,
  securityDepositCarried: 1802,
  securityDepositShortfall: 698,
  rateApplied: 1243.75,
  gstAmount: 149.25,
  rentalMode: "Weekly",
  rentalPaymentMode: "PERIOD_END",
};
const carriedDepositRenewal = renewalDepositTerms(1802, 2500, "CARRY");
assert.equal(carriedDepositRenewal.depositRequired, 1802, "An unrefunded accepted deposit carries at its original amount");
assert.equal(carriedDepositRenewal.depositShortfall, 0, "A carried deposit does not create a second collection");
assert.equal(carriedDepositRenewal.depositAccepted, true, "A carried deposit at or above policy minimum unlocks pickup");
const optionalDepositTopUp = renewalDepositTerms(1802, 2500, "TOP_UP");
assert.equal(optionalDepositTopUp.depositRequired, 2500);
assert.equal(optionalDepositTopUp.depositShortfall, 698, "An operator may still choose a top-up to the company target");
const freshDepositAfterRefund = renewalDepositTerms(0, 1800, "CARRY");
assert.equal(freshDepositAfterRefund.depositRequired, 1800, "A refunded deposit can be replaced with any accepted new deposit");
assert.equal(freshDepositAfterRefund.depositAccepted, false, "A new deposit is not accepted until a yard payment is recorded");
const topUpBelowMinimumDeposit = renewalDepositTerms(1200, 1800, "CARRY");
assert.equal(topUpBelowMinimumDeposit.depositRequired, 1800, "A previously held sub-minimum deposit is credited toward the renewal target");
assert.equal(topUpBelowMinimumDeposit.depositShortfall, 600, "Only the missing deposit amount is due");
assert.equal(topUpBelowMinimumDeposit.depositAccepted, false, "A carried amount below the policy floor cannot unlock pickup");
assert.equal(renewalUnitLimit("Daily"), 30);
assert.equal(renewalUnitLimit("Weekly"), 52);
assert.equal(renewalUnitLimit("Monthly"), 36);
assert.equal(rentalEndAtStart(new Date("2026-01-01T00:00:00Z"), "Weekly", undefined, undefined, 52, 52)?.toISOString(), "2026-12-31T00:00:00.000Z");
assert.equal(renewalUnavailableReason({ rideStatus: "Completed", rentalMode: "Weekly", pendingAmount: 0, securityDepositRefunded: true }), "", "A completed ride may renew after its old deposit was refunded");
assert.match(renewalUnavailableReason({ rideStatus: "Completed", rentalMode: "Weekly", pendingAmount: 0, depositTransferredToBookingId: "BK-000001" }), /latest booking/);
assert.equal(pickupPaymentThreshold(carriedRenewal), 698);
const renewalRentReceipt = settleSecurityDepositAfterPayment(carriedRenewal, 600, {
  paymentAmount: 600,
  paymentAllocation: "RENT",
});
assert.equal(renewalRentReceipt.securityDepositHeld, 1802);
assert.equal(renewalRentReceipt.pendingAmount, 1491);
const renewalAfterRent = { ...carriedRenewal, ...renewalRentReceipt, receivedAmount: 600 };
assert.equal(pickupPaymentThreshold(renewalAfterRent), 698);
assert.equal(pickupPaymentTopUp(renewalAfterRent), 698);
assert.equal(hasPickupPaymentMinimum(renewalAfterRent, 600), false);
const renewalDepositReceipt = settleSecurityDepositAfterPayment(renewalAfterRent, 1298, {
  paymentAmount: 698,
  paymentAllocation: "DEPOSIT",
});
assert.equal(renewalDepositReceipt.securityDepositHeld, 2500);
assert.equal(renewalDepositReceipt.pendingAmount, 793);
assert.equal(hasPickupPaymentMinimum({ ...renewalAfterRent, ...renewalDepositReceipt }, 1298), true);

const reuse = nextPaymentProgress(
  {
    rideStatus: "Ready For Pickup",
    pickupOTP: "654321",
    // Keep the test expiry safely in the future; using new Date() can age out
    // between constructing the fixture and checking whether it is expired.
    pickupOTPExpiry: new Date(Date.now() + 60_000),
  },
  2000,
  0
);
assert.equal(reuse.pickupOTP, "654321");

const paid = nextPaymentProgress({ rideStatus: "Ready For Pickup", pickupOTP: "111111" }, 2000, 0);
assert.equal(paid.paymentStatus, "Paid");
assert.ok(paid.pickupOTP);

const inRide = nextPaymentProgress(
  { rideStatus: "In Ride", pickupOTPVerified: true },
  500,
  1500
);
assert.equal(inRide.rideStatus, "In Ride");
assert.equal(inRide.pickupOTP, undefined);

const filter = bookingPaymentApplyFilter("abc", 500, 200) as {
  $and?: Array<{ receivedAmount?: number }>;
  rideStatus?: { $nin?: string[] };
};
assert.equal(filter.$and?.[0]?.receivedAmount, 500);
assert.ok(filter.rideStatus?.$nin?.includes("Cancelled"));
assert.ok(filter.rideStatus?.$nin?.includes("Completed"));
assert.equal(isBookingStillPayable({ rideStatus: "Cancelled", pendingAmount: 100 }), false);
assert.equal(isBookingStillPayable({ rideStatus: "Completed", pendingAmount: 100 }), false);
assert.equal(isBookingStillPayable({ rideStatus: "Booked", pendingAmount: 100 }), true);
assert.equal(
  getBookingRemainingAmount({ paymentDue: 2800, receivedAmount: 500, pendingAmount: 2300 }),
  2300
);
assert.equal(
  getBookingRemainingAmount({ paymentDue: 500, receivedAmount: 500, pendingAmount: 0 }),
  0
);

const rtoOpen = rtoCycleAfterInstallment(
  {
    rentalMode: "Rent To Own",
    remainingRentToOwnDays: 10,
    rtoInstallmentsPaid: 2,
    rentToOwnCompletedDays: 2,
  },
  0,
  rtoDailyPayable() * 3
);
assert.equal(rtoOpen.paymentStatus, "Partial");
assert.equal(rtoOpen.ownershipTransferred, undefined);

const rtoDone = rtoCycleAfterInstallment(
  {
    rentalMode: "Rent To Own",
    remainingRentToOwnDays: 1,
    rtoInstallmentsPaid: 547,
    rentToOwnCompletedDays: 547,
  },
  0,
  99999
);
assert.equal(rtoDone.ownershipTransferred, true);
assert.equal(rtoDone.paymentStatus, "Paid");
assert.equal(rtoDone.rideStatus, "Completed");

assert.equal(
  sessionHubScope({ role: "super", username: "superadmin", dashboards: [] }),
  null
);
assert.equal(
  sessionHubScope({ role: "staff", username: "yard", dashboards: ["bookings"] }),
  null
);
assert.equal(
  staffCanAccessBooking(
    { role: "staff", username: "yard", dashboards: ["bookings"] },
    { currentHub: "NOIDA-01" }
  ),
  true
);
assert.deepEqual(
  sessionHubScope({
    role: "staff",
    username: "yard",
    dashboards: ["bookings"],
    hubs: ["noida-01"],
  }),
  ["NOIDA-01"]
);
assert.equal(
  staffCanAccessBooking(
    { role: "staff", username: "yard", dashboards: ["bookings"], hubs: ["NOIDA-01"] },
    { currentHub: "NOIDA-01" }
  ),
  true
);
assert.equal(
  staffCanAccessBooking(
    { role: "staff", username: "yard", dashboards: ["bookings"], hubs: ["NOIDA-01"] },
    { currentHub: "DEL-02" }
  ),
  false
);
assert.equal(
  staffCanAccessBooking(
    { role: "super", username: "anand", dashboards: [] },
    { currentHub: "DEL-02" }
  ),
  true
);
assert.equal(
  staffCanAccessBooking(
    { role: "staff", username: "yard", dashboards: ["bookings"], hubs: ["NOIDA-01"] },
    { currentHub: "" }
  ),
  false
);

const secret = "JBSWY3DPEHPK3PXP";
assert.equal(totpMatches(secret, totpCode(secret)), true);
assert.equal(totpMatches(secret, "000000"), false);
assert.match(redactOpsText("Call 9876543210 or a@b.com"), /\*\*\*\*\*\*/);
assert.doesNotMatch(redactOpsText("Call 9876543210"), /9876543210/);

const unpaidFilter = bookingPaymentApplyFilter("x", 0, 100) as {
  $and?: Array<{ $or?: unknown }>;
};
assert.ok(unpaidFilter.$and?.[0]?.$or);

assert.equal(providedSecretMatches("cron-secret-value", "cron-secret-value"), true);
assert.equal(providedSecretMatches("cron-secret-value", "other"), false);
assert.equal(providedSecretMatches("", ""), false);

assert.equal(
  firebaseUserOwnsRider(
    { uid: "uid-a", phone: "9876543210" },
    { firebaseUid: "uid-a", phone: "9876543210" }
  ),
  true
);
assert.equal(
  firebaseUserOwnsRider(
    { uid: "uid-b", phone: "9876543210" },
    { firebaseUid: "uid-a", phone: "9876543210" }
  ),
  false
);
assert.equal(
  firebaseUserOwnsRider(
    { uid: "uid-b", phone: "9876543210" },
    { phone: "9876543210" }
  ),
  true
);

const listPage = parseListQuery(
  new Request("https://www.evuddy.com/api/bookings?limit=80&page=1")
);
assert.equal(listPage.limit, 80);
assert.equal(listPage.page, 1);
assert.equal(listResponse(["a"], 200, 1, 80).pagination.hasMore, true);
assert.equal(listResponse(["a"], 80, 1, 80).pagination.hasMore, false);
assert.equal(listResponseFromPage(new Array(81).fill("x"), 1, 80).pagination.hasMore, true);
assert.equal(listResponseFromPage(new Array(81).fill("x"), 1, 80).data.length, 80);
assert.equal(listResponseFromPage(new Array(80).fill("x"), 1, 80).pagination.hasMore, false);

const cur = encodeCreatedCursor("2026-09-07T06:00:00.000Z", "abc123");
assert.equal(decodeCreatedCursor(cur)?.id, "abc123");
assert.equal(
  parseListQuery(
    new Request(`https://www.evuddy.com/api/bookings?limit=80&cursor=${cur}`)
  ).skip,
  0
);

const depositFilter = existingDepositRefundFilter("BK-1") as {
  bookingId: string;
  $or: Array<{ refundSource?: string }>;
};
assert.equal(depositFilter.bookingId, "BK-1");
assert.equal(depositFilter.$or[0]?.refundSource, "Security Deposit");

const cancelFilter = existingCancellationRefundFilter("BK-2") as {
  bookingId: string;
  refundSource: string;
};
assert.equal(cancelFilter.bookingId, "BK-2");
assert.equal(cancelFilter.refundSource, "Booking Cancellation");

assert.equal(
  clientIp(
    new Request("https://www.evuddy.com", {
      headers: { "x-forwarded-for": "1.1.1.1, 10.0.0.1" },
    })
  ),
  "10.0.0.1"
);
assert.equal(
  clientIp(
    new Request("https://www.evuddy.com", {
      headers: {
        "x-forwarded-for": "1.1.1.1, 10.0.0.1",
        "x-real-ip": "10.0.0.9",
      },
    })
  ),
  "10.0.0.9"
);

assert.equal(clampStars(7), 5);
assert.equal(clampStars(0), 0);
assert.equal(clampStars("3.2"), 3);
assert.equal(defaultReviewStatus(5), "Published");
assert.equal(defaultReviewStatus(3), "Pending");
assert.equal(riderPublicDisplayName("Anand Dhar Dwivedi"), "Anand D.");
assert.equal(sanitizeReviewComment("  nice ride http://spam.example  "), "nice ride");
assert.equal(bookingEligibleForReview({ rideStatus: "Completed" }), true);
assert.equal(bookingEligibleForReview({ rideStatus: "In Ride" }), false);

const gstIncluded = gstBreakdownInclusive(250);
assert.equal(gstIncluded.totalWithGst, 250);
assert.equal(
  Number((gstIncluded.taxableAmount + gstIncluded.gstAmount).toFixed(2)),
  250
);

assert.equal(
  bookingEligibleForReview({
    rideStatus: "In Ride",
    rentalMode: "Rent To Own",
    receivedAmount: 280,
  }),
  false
);
assert.equal(
  bookingEligibleForReview({
    rideStatus: "Completed",
    rentalMode: "Rent To Own",
    receivedAmount: 280,
  }),
  true
);

const finishedAt = new Date("2026-10-23T10:00:00.000Z");
const ghostCreated = new Date("2026-10-23T10:02:00.000Z");
assert.equal(
  isUnpaidGhostAfterCompleted(
    {
      createdAt: ghostCreated,
      receivedAmount: 0,
      pickupOTPVerified: false,
      rideStatus: "Booked",
      paymentStatus: "Pending",
    },
    { completedAt: finishedAt, rideStatus: "Completed" },
    ghostCreated.getTime() + 1000
  ),
  true
);
assert.equal(
  isUnpaidGhostAfterCompleted(
    {
      createdAt: ghostCreated,
      receivedAmount: 100,
      pickupOTPVerified: false,
      rideStatus: "Booked",
      paymentStatus: "Partial",
    },
    { completedAt: finishedAt, rideStatus: "Completed" },
    ghostCreated.getTime() + 1000
  ),
  false
);
assert.equal(
  isRecentCompletedRide({
    rideStatus: "Completed",
    completedAt: new Date(),
  }),
  true
);
assert.equal(isRazorpayPaymentId("pay_AbCd123"), true);
assert.equal(isRazorpayPaymentId("order_AbCd123"), false);
assert.equal(isRazorpayPaymentId(""), false);

assert.equal(inrToPaise(2750.005), 275001);
assert.equal(paiseToInr(275001), 2750.01);
assert.equal(normalizePayAmountInr(99.999), 100);

const sampleBooking = {
  paymentDue: 2800,
  securityDeposit: 500,
  receivedAmount: 0,
  pendingAmount: 2800,
  rateApplied: 2000,
  totalAmount: 2000,
  gstAmount: 300,
};

const priorTestPhone = process.env.EVUDDY_PICKUP_OTP_TEST_PHONE;
process.env.EVUDDY_PICKUP_OTP_TEST_PHONE = "8726006519";
const testPhoneBooking = {
  rideStatus: "Booked",
  paymentDue: 2750,
  pendingAmount: 2750,
  userPhone: "8726006519",
};
const otherRiderBooking = {
  rideStatus: "Booked",
  paymentDue: 2750,
  pendingAmount: 2750,
  userPhone: "9876543210",
};
assert.ok(validateRiderPaymentAmount(testPhoneBooking, 1).ok);
assert.equal(validateRiderPaymentAmount(otherRiderBooking, 1).ok, false);
assert.equal(minRiderPaymentInr(testPhoneBooking).min, 1);
assert.equal(
  minRiderPaymentInr(otherRiderBooking).min,
  1500,
  "A normal rental can pay the deposit minimum while rental remains on schedule"
);
const testPhoneProgress = nextPaymentProgress(testPhoneBooking, 1, 2749);
assert.equal(testPhoneProgress.rideStatus, "Ready For Pickup");
assert.match(String(testPhoneProgress.pickupOTP || ""), /^\d{6}$/);
const otherRiderProgress = nextPaymentProgress(otherRiderBooking, 1, 2749);
assert.equal(otherRiderProgress.rideStatus, "Booked");
assert.equal(otherRiderProgress.pickupOTP, undefined);
if (priorTestPhone === undefined) {
  delete process.env.EVUDDY_PICKUP_OTP_TEST_PHONE;
} else {
  process.env.EVUDDY_PICKUP_OTP_TEST_PHONE = priorTestPhone;
}

const firstPay = minRiderPaymentInr(sampleBooking);
assert.ok(firstPay.pickupThreshold !== undefined);
assert.equal(firstPay.min, 1500);
assert.equal(firstPay.pickupThreshold, 1500);
assert.ok(validateRiderPaymentAmount(sampleBooking, 1).ok === false);
assert.ok(validateRiderPaymentAmount(sampleBooking, 1, { allowLegacyCapturedPayment: true }).ok);
assert.ok(validateRiderPaymentAmount(sampleBooking, 1150).ok === false);
assert.ok(validateRiderPaymentAmount(sampleBooking, 2800).ok);
assert.ok(
  !validateRiderPaymentAmount({ ...sampleBooking, receivedAmount: 1150, pendingAmount: 1650 }, 250).ok
);
assert.equal(UNPAID_RESERVE_TTL_MS, 4 * 60 * 1000);
const reserveNow = Date.now();
const unpaidReserve = {
  _id: "abc",
  createdAt: new Date(reserveNow - UNPAID_RESERVE_TTL_MS + 1000),
  receivedAmount: 0,
  paymentStatus: "Pending",
  rideStatus: "Booked",
  bookingId: "B1",
  vehicleId: "V1",
};
assert.equal(isUnpaidReserveTimedOut(unpaidReserve, reserveNow), false);
assert.equal(
  isUnpaidReserveTimedOut({
    _id: "abc",
    createdAt: new Date(reserveNow - UNPAID_RESERVE_TTL_MS - 1000),
    receivedAmount: 0,
    paymentStatus: "Pending",
    rideStatus: "Booked",
    bookingId: "B1",
    vehicleId: "V1",
  }, reserveNow),
  true
);
assert.equal(
  isUnpaidReserveTimedOut({
    ...unpaidReserve,
    receivedAmount: 100,
    paymentStatus: "Partial",
    rideStatus: "Payment Pending",
  }, reserveNow),
  false
);

// Yard processing after the rider declares return must not add another day.
const rideStart = new Date("2026-12-01T10:00:00Z");
const declaredReturn = new Date("2026-12-02T09:55:00Z");
const processedReturn = new Date("2026-12-02T10:15:00Z");
const returnAt = effectiveRideReturnAt({ actualRideStart: rideStart, riderReturnedAt: declaredReturn }, processedReturn);
assert.equal(returnAt.getTime(), declaredReturn.getTime());
assert.equal(rideReturnTiming({ expectedReturnDate: new Date("2026-12-02T10:00:00Z") }, returnAt).lateReturnMinutes, 0);
assert.equal(effectiveRideReturnAt({ actualRideStart: rideStart, riderReturnedAt: new Date("2026-12-03T10:00:00Z") }, processedReturn).getTime(), processedReturn.getTime());
assert.equal(rideReturnTiming({ expectedReturnDate: declaredReturn }, processedReturn).lateReturnMinutes, 20);
const dailyReturn = periodicRentalReturnPatch({ rentalMode: "Daily", rentalPaymentMode: "DAILY", rentalUnits: 3,
  actualRideStart: rideStart, paymentDue: 3100, securityDepositRequired: 2500, securityDepositHeld: 2500,
  receivedAmount: 2500 }, returnAt);
assert.equal(dailyReturn.paymentDue, 2700);

const weeklySchedule = { rentalMode: "Weekly", rentalUnits: 1, rideStatus: "In Ride",
  actualRideStart: rideStart, paymentDue: 3893, securityDepositRequired: 2500,
  securityDepositHeld: 2500, receivedAmount: 2500 };
const dayMs = 86_400_000;
assert.equal(rentalPaymentSnapshot({ ...weeklySchedule, rentalPaymentMode: "UPFRONT" }, rideStart.getTime()).dueNow, 1393);
assert.equal(rentalPaymentSnapshot({ ...weeklySchedule, rentalPaymentMode: "DAILY" }, rideStart.getTime() + dayMs).dueNow, 199);
assert.equal(rentalPaymentSnapshot({ ...weeklySchedule, rentalPaymentMode: "PERIOD_END" }, rideStart.getTime() + dayMs).dueNow, 0);
assert.equal(rentalPaymentSnapshot({ ...weeklySchedule, rentalPaymentMode: "TERM_END" }, rideStart.getTime() + 7 * dayMs).dueNow, 1393);
assert.equal(rentalPaymentSnapshot({ ...weeklySchedule, rentalPaymentMode: "DAILY", firstRideFree: true }, rideStart.getTime() + dayMs).dueNow, 0);
assert.deepEqual(bookingPaymentBreakdown({ ...weeklySchedule, rateApplied: 1393, rentalPaymentMode: "DAILY" }), {
  rentTotal: 1393, rentPaid: 0, rentPending: 1393, depositRequired: 2500, depositPaid: 2500, depositPending: 0,
  depositTargetGap: 0, depositAccepted: true,
});
assert.equal(bookingRentalCollected({ ...weeklySchedule, rateApplied: 1393, rentalPaymentMode: "DAILY" }), 0);
assert.equal(bookingPaymentBreakdown({ ...weeklySchedule, rateApplied: 1393, receivedAmount: 3000, rentalPaymentMode: "DAILY" }).rentPaid, 500);
assert.equal(bookingPaymentBreakdown({ paymentDue: 2800, rateApplied: 300, securityDepositRequired: 2500,
  receivedAmount: 1000, rentalPaymentMode: "UPFRONT" }).depositPaid, 700);

console.log("money-rules self-test ok");
