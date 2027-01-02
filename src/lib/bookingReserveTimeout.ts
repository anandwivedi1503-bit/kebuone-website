import { getBookingPayableAmount, getBookingRemainingAmount, money } from "@/lib/gst";
import { isRentToOwnBooking } from "@/lib/rtoInstallmentCycle";
import { isDeferredRental, rentalPaymentSnapshot } from "@/lib/rentalPaymentSchedule";
import { pickupPaymentThreshold } from "@/lib/pickupPaymentRule";
import { MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";
import { isUnpaidPrePaymentReserve, type UnpaidReserveBooking } from "@/lib/unpaidPrePaymentReserve";

// Keep ordinary unpaid checkout holds short; an explicit cash-at-yard request
// gets a separate window so staff can record the handover without losing the scooter.
export const UNPAID_RESERVE_TTL_MS = 4 * 60 * 1000;
/** Give a rider and yard manager time to complete an explicitly requested cash handover. */
export const CASH_AT_YARD_RESERVE_TTL_MS = 30 * 60 * 1000;

export type BookingPayTiming = {
  createdAt?: Date | string;
  updatedAt?: Date | string;
  receivedAmount?: unknown;
  paymentStatus?: unknown;
  rideStatus?: unknown;
  pickupOTPVerified?: unknown;
  cashAtYardRequestedAt?: Date | string | null;
  bookingId?: unknown;
  vehicleId?: unknown;
  _id?: unknown;
};

/** Rental + GST portion of paymentDue (excludes refundable security deposit). */
export function bookingRentalDueTotal(booking: {
  paymentDue?: unknown;
  securityDeposit?: unknown;
  receivedAmount?: unknown;
  pendingAmount?: unknown;
  rateApplied?: unknown;
  totalAmount?: unknown;
  gstAmount?: unknown;
}) {
  const payable = getBookingPayableAmount(booking);
  const deposit = money(booking.securityDeposit);
  return money(Math.max(0, payable - deposit));
}

export function isUnpaidReserveTimedOut(
  booking?: BookingPayTiming | UnpaidReserveBooking | null,
  now = Date.now()
) {
  if (!booking || !isUnpaidPrePaymentReserve(booking as UnpaidReserveBooking)) {
    return false;
  }
  const cashRequestedAt = booking.cashAtYardRequestedAt instanceof Date
    ? booking.cashAtYardRequestedAt.getTime()
    : new Date(String(booking.cashAtYardRequestedAt || "")).getTime();
  if (Number.isFinite(cashRequestedAt) && cashRequestedAt > 0) {
    return now - cashRequestedAt >= CASH_AT_YARD_RESERVE_TTL_MS;
  }
  const created = booking.createdAt instanceof Date
    ? booking.createdAt.getTime()
    : new Date(String(booking.createdAt || "")).getTime();
  if (!Number.isFinite(created) || created <= 0) return false;
  return now - created >= UNPAID_RESERVE_TTL_MS;
}

export function reserveExpiredMessage() {
  return "This booking timed out without payment. Start a fresh booking — your scooter hold was released.";
}

export function minRiderPaymentInr(
  booking: Record<string, unknown>,
  options?: { pickupOtpTestMode?: boolean; allowAdminPartialDeposit?: boolean }
) {
  const remaining = getBookingRemainingAmount(booking);
  if (remaining <= 0.009) {
    return { min: 0, max: 0, firstPayment: false as const };
  }

  if (isRentToOwnBooking(booking)) {
    return {
      min: remaining,
      max: remaining,
      firstPayment: money(booking.receivedAmount) <= 0.009,
    };
  }

  const depositGap = pickupPaymentThreshold(booking);
  // The selected deposit must be funded. Any positive rental payment above
  // that amount is allowed, including partial rent payments made later.
  return {
    min: Math.min(remaining, Math.max(1, depositGap)),
    max: remaining,
    firstPayment: depositGap > 0.009,
    pickupThreshold: depositGap,
  };
}

export function validateRiderPaymentAmount(
  booking: Record<string, unknown>,
  amountInr: number,
  options?: {
    pickupOtpTestMode?: boolean;
    allowLegacyCapturedPayment?: boolean;
    allowAdminPartialDeposit?: boolean;
    allowBelowDepositForRent?: boolean;
  }
): { ok: true } | { ok: false; message: string } {
  const { min: pickupMinimum, max, firstPayment, pickupThreshold } = minRiderPaymentInr(
    booking,
    options
  );
  // A payment captured against an order created by an older app build still
  // has to be recorded, but nextPaymentProgress never grants pickup below the
  // server's rider-specific threshold.
  const min = options?.allowLegacyCapturedPayment || options?.allowBelowDepositForRent
    ? Math.min(1, max)
    : pickupMinimum;
  const minimumIsMet = options?.allowLegacyCapturedPayment || firstPayment;
  const amount = money(amountInr);

  if (max <= 0.009) {
    return { ok: false, message: "This booking has already been fully paid." };
  }

  if (amount < min - 0.001 || amount > max + 0.001) {
    if (!isRentToOwnBooking(booking) && !options?.pickupOtpTestMode) {
      const alreadyReceived = money(booking.receivedAmount);
      return {
        ok: false,
        message: alreadyReceived > 0.009
          ? `Collect ₹${min.toFixed(2)} more to complete the selected refundable deposit before pickup.`
          : `Pay the selected refundable deposit of ₹${min.toFixed(2)} before pickup. Rental payments may be partial.`,
      };
    }
    if (minimumIsMet && pickupThreshold !== undefined && !options?.allowLegacyCapturedPayment) {
      const alreadyReceived = money(booking.receivedAmount);
      return {
        ok: false,
        message:
          alreadyReceived > 0.009
            ? `Pay ₹${min.toFixed(2)} more to complete the booking amount (₹${pickupThreshold.toFixed(2)}).`
            : `Pay the full booking amount (₹${pickupThreshold.toFixed(2)}) to unlock pickup.`,
      };
    }
    return {
      ok: false,
      message: `Enter a valid amount between ₹${min.toFixed(2)} and ₹${max.toFixed(2)}.`,
    };
  }

  return { ok: true };
}
