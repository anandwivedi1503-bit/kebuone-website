import { getBookingPayableAmount, getBookingRemainingAmount, money } from "@/lib/gst";
import { isRentToOwnBooking } from "@/lib/rtoInstallmentCycle";
import { isDeferredRental, rentalPaymentSnapshot } from "@/lib/rentalPaymentSchedule";
import { pickupPaymentThreshold } from "@/lib/pickupPaymentRule";
import { MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";
import { isUnpaidPrePaymentReserve, type UnpaidReserveBooking } from "@/lib/unpaidPrePaymentReserve";

// Keep a short, consistent hold on fleet inventory when checkout is unpaid.
// Keep an unpaid scooter hold for four minutes from reservation creation.
export const UNPAID_RESERVE_TTL_MS = 4 * 60 * 1000;

export type BookingPayTiming = {
  createdAt?: Date | string;
  updatedAt?: Date | string;
  receivedAmount?: unknown;
  paymentStatus?: unknown;
  rideStatus?: unknown;
  pickupOTPVerified?: unknown;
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

  const received = money(booking.receivedAmount);
  if (Number(booking.securityDepositCarried || 0) > 0) {
    const threshold = pickupPaymentThreshold(booking);
    const topUp = money(Math.max(0, threshold - received));
    return {
      min: topUp > 0.009 ? Math.min(remaining, topUp) : Math.min(1, remaining),
      max: remaining,
      firstPayment: received + 0.009 < threshold,
      pickupThreshold: threshold,
    };
  }
  if (isDeferredRental(booking)) {
    const dueNow = rentalPaymentSnapshot(booking).dueNow;
    return {
      min: Math.min(remaining, Math.max(1, dueNow)),
      max: remaining,
      firstPayment: received + 0.009 < pickupPaymentThreshold(booking),
    };
  }
  const rentalTotal = bookingRentalDueTotal(booking);
  const pickupMinimumTotal = options?.allowAdminPartialDeposit
    ? money(Math.min(getBookingPayableAmount(booking), rentalTotal + MINIMUM_SECURITY_DEPOSIT))
    : pickupPaymentThreshold({
        ...booking,
        pickupOtpTestMode:
          options?.pickupOtpTestMode ?? booking.pickupOtpTestMode === true,
      });
  const topUp = money(Math.max(0, pickupMinimumTotal - received));

  if (topUp <= 0.009) {
    return { min: 1, max: remaining, firstPayment: false as const };
  }

  const min = Math.min(remaining, topUp);

  return {
    min,
    max: remaining,
    firstPayment: true as const,
    pickupThreshold: pickupMinimumTotal,
    rentalTotal,
  };
}

export function validateRiderPaymentAmount(
  booking: Record<string, unknown>,
  amountInr: number,
  options?: {
    pickupOtpTestMode?: boolean;
    allowLegacyCapturedPayment?: boolean;
    allowAdminPartialDeposit?: boolean;
  }
): { ok: true } | { ok: false; message: string } {
  const { min: pickupMinimum, max, firstPayment, pickupThreshold } = minRiderPaymentInr(
    booking,
    options
  );
  // A payment captured against an order created by an older app build still
  // has to be recorded, but nextPaymentProgress never grants pickup below the
  // server's rider-specific threshold.
  const min = options?.allowLegacyCapturedPayment ? Math.min(1, max) : pickupMinimum;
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
          ? `Collect ₹${min.toFixed(2)} more to cover the full rental charge and minimum refundable deposit.`
          : `Pay at least ₹${min.toFixed(2)} for the full rental charge and minimum refundable deposit before pickup.`,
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
