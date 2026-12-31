import { rentalSegments, segmentAccrual, segmentEarnedOnReturn } from "@/lib/rentalSegments";
import { gstBreakdownInclusive, gstShareForPayment, money } from "@/lib/gst";
import { COMPANY_SECURITY_DEPOSIT, MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";

export const RENTAL_PAYMENT_MODES = ["UPFRONT", "DAILY", "PERIOD_END", "TERM_END"] as const;
export type RentalPaymentMode = (typeof RENTAL_PAYMENT_MODES)[number];

export function rentalPaymentMode(value: unknown): RentalPaymentMode {
  const mode = String(value || "").toUpperCase();
  return RENTAL_PAYMENT_MODES.find((item) => item === mode) || "UPFRONT";
}

type ScheduleBooking = {
  rentalBaseAmount?: unknown;
  rentalBaseEndDate?: Date | string | null;
  rentalBaseMode?: unknown;
  rentalBaseUnits?: unknown;
  rentalBasePaymentMode?: unknown;
  rentalExtensions?: unknown;
  rentalPaymentMode?: unknown;
  rentalMode?: unknown;
  rentalUnits?: unknown;
  firstRideFree?: unknown;
  actualRideStart?: Date | string | null;
  rideStatus?: unknown;
  rentalConfirmedThrough?: Date | string | null;
  paymentDue?: unknown;
  securityDeposit?: unknown;
  securityDepositRequired?: unknown;
  securityDepositHeld?: unknown;
  securityDepositCollected?: unknown;
  securityDepositCarried?: unknown;
  securityDepositShortfall?: unknown;
  securityDepositAccepted?: unknown;
  receivedAmount?: unknown;
  rateApplied?: unknown;
  totalAmount?: unknown;
  gstAmount?: unknown;
};

export function isLegacyPartialRentalDeposit(booking: ScheduleBooking) {
  const required = money(booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT);
  const held = money(booking.securityDepositHeld ?? booking.securityDepositCollected ?? booking.securityDeposit);
  const minimum = Math.min(required, MINIMUM_SECURITY_DEPOSIT);
  return booking.securityDepositAccepted === true || held + 0.009 >= minimum && held + 0.009 < required;
}

export function scheduledRentalDeposit(booking: ScheduleBooking, totalValue: unknown = booking.paymentDue) {
  const total = money(totalValue);
  if (money(booking.securityDepositCarried) > 0) {
    const requiredDeposit = Math.max(MINIMUM_SECURITY_DEPOSIT, money(booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT));
    const carried = money(booking.securityDepositCarried);
    return Math.min(total, money(Math.max(0, requiredDeposit - carried)));
  }
  const required = Math.min(total, Math.max(MINIMUM_SECURITY_DEPOSIT, money(booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT)));
  const held = money(booking.securityDepositHeld ?? booking.securityDepositCollected ?? booking.securityDeposit);
  return held + 0.009 >= Math.min(required, MINIMUM_SECURITY_DEPOSIT)
    ? Math.min(required, held)
    : Math.min(required, MINIMUM_SECURITY_DEPOSIT);
}

export function isDeferredRental(booking: ScheduleBooking) {
  const segments = rentalSegments(booking);
  if (segments) return segments.some(s => rentalPaymentMode(s.schedule) !== "UPFRONT");
  return ["Daily", "Weekly", "Monthly"].includes(String(booking.rentalMode || "")) &&
    rentalPaymentMode(booking.rentalPaymentMode) !== "UPFRONT";
}

// The agreed price remains fixed. Scheduled charges use the actual ride start,
// with the free first day removed and rounding reconciled to the contract total.
export function rentalPaymentSnapshot(booking: ScheduleBooking, now = Date.now()) {
  const mode = rentalPaymentMode(booking.rentalPaymentMode);
  const total = money(booking.paymentDue);
  const received = money(booking.receivedAmount);
  const deposit = scheduledRentalDeposit(booking, total);
  const remaining = money(Math.max(0, total - received));
  const segments = rentalSegments(booking);
  if (segments) {
    const schedule = segmentAccrual(segments, now, booking.rentalConfirmedThrough);
    const active = [...segments].reverse().find(s => now >= s.start && now < s.end && (s.closedAt == null || now < s.closedAt));
    const activeMode = rentalPaymentMode(active?.schedule || mode);
    const carried = money(booking.securityDepositCarried);
    const held = money(booking.securityDepositHeld ?? booking.securityDepositCollected ?? booking.securityDeposit);
    const depositPaid = money(Math.max(0, held - carried));
    const depositDue = money(Math.max(0, deposit - depositPaid));
    const rentPaid = money(Math.max(0, received - depositPaid));
    const dueNow = booking.rideStatus === "Completed" ? remaining : Math.min(remaining, money(depositDue + Math.max(0, schedule.accrued - rentPaid)));
    return { mode: activeMode, dueNow, remaining, nextDueAt: booking.rideStatus === "Completed" ? null : schedule.nextDueAt,
      continuationRequired: booking.rideStatus === "In Ride" && schedule.continuationRequired,
      continueThrough: schedule.continueThrough, hasDeferred: isDeferredRental(booking),
      hasPeriodic: segments.some(s => ["DAILY", "PERIOD_END"].includes(s.schedule)) };
  }
  if (!isDeferredRental(booking)) {
    return { mode, dueNow: remaining, nextDueAt: null as string | null, remaining, continuationRequired: false, continueThrough: null as string | null };
  }
  if (booking.rideStatus === "Completed") return { mode, dueNow: remaining, nextDueAt: null as string | null, remaining, continuationRequired: false, continueThrough: null as string | null };
  const unitDays = booking.rentalMode === "Weekly" ? 7 : booking.rentalMode === "Monthly" ? 30 : 1;
  const units = Math.max(1, Math.round(Number(booking.rentalUnits) || 1));
  const days = unitDays * units;
  const freeDays = booking.firstRideFree === true ? 1 : 0;
  const paidDays = Math.max(0, days - freeDays);
  const start = booking.actualRideStart ? new Date(booking.actualRideStart).getTime() : NaN;
  const elapsed = Number.isFinite(start) ? Math.max(0, Math.floor((now - start) / 86400000)) : 0;
  const interval = mode === "DAILY" ? 1 : mode === "PERIOD_END" ? unitDays : days;
  const completedDays = Math.min(days, Math.floor(elapsed / interval) * interval);
  const chargedDays = Math.max(0, completedDays - freeDays);
  const explicitRent = money(booking.rateApplied ?? booking.totalAmount) + money(booking.gstAmount);
  const rent = money(Math.max(0, explicitRent || total - deposit));
  const accrued = paidDays ? money(rent * chargedDays / paidDays) : 0;
  const carried = money(booking.securityDepositCarried);
  const held = money(booking.securityDepositHeld ?? booking.securityDepositCollected ?? booking.securityDeposit);
  const depositPaidThisBooking = money(Math.max(0, held - carried));
  const depositDue = money(Math.max(0, deposit - depositPaidThisBooking));
  const rentPaid = money(Math.max(0, received - depositPaidThisBooking));
  const rentDueNow = money(Math.max(0, accrued - rentPaid));
  const dueNow = Math.min(remaining, money(depositDue + rentDueNow));
  const nextDay = Math.min(days, (Math.floor(elapsed / interval) + 1) * interval);
  const nextDueAt = Number.isFinite(start) && elapsed < days && rent > accrued
    ? new Date(start + nextDay * 86400000).toISOString() : null;
  const confirmed = booking.rentalConfirmedThrough ? new Date(booking.rentalConfirmedThrough).getTime() : start + interval * 86400000;
  const continuationRequired = booking.rideStatus === "In Ride" && (mode === "DAILY" || mode === "PERIOD_END") &&
    Number.isFinite(start) && elapsed < days && now >= confirmed;
  const continueThrough = continuationRequired ? new Date(start + nextDay * 86400000).toISOString() : null;
  return { mode, dueNow, nextDueAt, remaining, continuationRequired, continueThrough };
}

// Periodic plans charge each started day/week/month on an early return.
// Any prepaid excess is recorded for a credit review; no refund is issued here.
export function periodicRentalReturnPatch(booking: ScheduleBooking, returnedAt: Date) {
  const segments = rentalSegments(booking);
  if (segments && segments.some(s => ["DAILY", "PERIOD_END"].includes(s.schedule))) {
    const deposit = scheduledRentalDeposit(booking);
    const earned = segmentEarnedOnReturn(segments, returnedAt.getTime());
    const original = money(deposit + segments.reduce((sum, s) => sum + s.amount, 0));
    const finalDue = money(deposit + earned);
    const received = money(booking.receivedAmount);
    const pending = money(Math.max(0, finalDue - received));
    const tax = gstBreakdownInclusive(earned);
    return { rentalContractTotal: original, rentalReturnCredit: money(Math.max(0, received - finalDue)),
      paymentDue: finalDue, pendingAmount: pending, paymentStatus: pending <= 0 ? "Paid" : "Partial",
      rateApplied: tax.taxableAmount, totalAmount: tax.taxableAmount, gstAmount: tax.gstAmount,
      cgstAmount: tax.cgstAmount, sgstAmount: tax.sgstAmount };
  }
  const mode = rentalPaymentMode(booking.rentalPaymentMode);
  if (!isDeferredRental(booking) || (mode !== "DAILY" && mode !== "PERIOD_END")) return {};
  const start = booking.actualRideStart ? new Date(booking.actualRideStart).getTime() : NaN;
  if (!Number.isFinite(start)) return {};
  const unitDays = booking.rentalMode === "Weekly" ? 7 : booking.rentalMode === "Monthly" ? 30 : 1;
  const days = unitDays * Math.max(1, Math.round(Number(booking.rentalUnits) || 1));
  const interval = mode === "DAILY" ? 1 : unitDays;
  const elapsedDays = Math.max(1, Math.ceil((returnedAt.getTime() - start) / 86400000));
  const usedDays = Math.min(days, Math.ceil(elapsedDays / interval) * interval);
  const freeDays = booking.firstRideFree === true ? 1 : 0;
  const paidDays = Math.max(0, days - freeDays);
  const recordedDue = money(booking.paymentDue);
  const deposit = scheduledRentalDeposit(booking, recordedDue);
  const explicitRent = money(booking.rateApplied ?? booking.totalAmount) + money(booking.gstAmount);
  const rent = money(Math.max(0, explicitRent || recordedDue - deposit));
  const original = money(deposit + rent);
  const earned = paidDays ? money(rent * Math.max(0, usedDays - freeDays) / paidDays) : 0;
  const finalDue = money(deposit + earned);
  const received = money(booking.receivedAmount);
  const pending = money(Math.max(0, finalDue - received));
  const tax = gstBreakdownInclusive(earned);
  return { rentalContractTotal: original, rentalReturnCredit: money(Math.max(0, received - finalDue)),
    paymentDue: finalDue, pendingAmount: pending, paymentStatus: pending <= 0 ? "Paid" : "Partial",
    rateApplied: tax.taxableAmount, totalAmount: tax.taxableAmount, gstAmount: tax.gstAmount,
    cgstAmount: tax.cgstAmount, sgstAmount: tax.sgstAmount };
}

export function isPeriodicRental(booking: ScheduleBooking) {
  const segments = rentalSegments(booking);
  if (segments) return segments.some(s => ["DAILY", "PERIOD_END"].includes(s.schedule));
  return isDeferredRental(booking) && ["DAILY", "PERIOD_END"].includes(rentalPaymentMode(booking.rentalPaymentMode));
}

// For deferred rentals the deposit is collected first and is not taxable rent.
export function gstForRentalPayment(booking: ScheduleBooking, previousReceived: unknown, paidNow: unknown,
  paymentAllocation: "AUTO" | "DEPOSIT" | "RENT" = "AUTO") {
  if (!isDeferredRental(booking)) {
    return gstShareForPayment({ rentalAmount: booking.rateApplied || booking.totalAmount,
      gstAmount: booking.gstAmount, previousReceived, paidNow });
  }
  const requiredDeposit = money(booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT);
  const carried = money(booking.securityDepositCarried);
  const held = money(booking.securityDepositHeld ?? booking.securityDeposit);
  const depositAccepted = booking.securityDepositAccepted === true ||
    Math.max(carried, held) + 0.009 >= Math.min(requiredDeposit, MINIMUM_SECURITY_DEPOSIT);
  const depositGap = paymentAllocation === "DEPOSIT" || !depositAccepted
    ? money(Math.max(0, requiredDeposit - Math.max(carried, held)))
    : 0;
  const depositPaidNow = paymentAllocation === "RENT" ? 0 : Math.min(depositGap, money(paidNow));
  const previous = money(previousReceived);
  const paid = money(paidNow);
  const depositPaidBefore = money(Math.max(0, held - carried));
  const previousRent = money(Math.max(0, previous - depositPaidBefore));
  const paidRent = money(Math.max(0, paid - depositPaidNow));
  return gstShareForPayment({ rentalAmount: booking.rateApplied || booking.totalAmount,
    gstAmount: booking.gstAmount, previousReceived: previousRent, paidNow: paidRent });
}
