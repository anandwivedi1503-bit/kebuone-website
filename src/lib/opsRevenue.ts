import { MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";

export const REVENUE_TRANSACTION_TYPES = [
  "Booking Payment",
  "Ride Payment",
  "Extension Payment",
] as const;

export function isRevenueTransaction(row: {
  status?: unknown;
  transactionType?: unknown;
}) {
  const status = String(row.status || "");
  const type = String(row.transactionType || "");
  return status === "Success" && REVENUE_TRANSACTION_TYPES.includes(type as (typeof REVENUE_TRANSACTION_TYPES)[number]);
}

export function revenueAmount(row: { amount?: unknown }) {
  return Math.max(0, Number(row.amount || 0));
}

export function revenueGst(row: { gstAmount?: unknown }) {
  return Math.max(0, Number(row.gstAmount || 0));
}

type BookingMoney = {
  receivedAmount?: unknown;
  securityDeposit?: unknown;
  securityDepositHeld?: unknown;
  securityDepositRequired?: unknown;
  securityDepositCarried?: unknown;
  securityDepositCollected?: unknown;
  securityDepositAccepted?: unknown;
  securityDepositShortfall?: unknown;
  gstAmount?: unknown;
  rateApplied?: unknown;
  totalAmount?: unknown;
  paymentDue?: unknown;
  rentalPaymentMode?: unknown;
  rideStatus?: unknown;
};

/** Allocate receipts in the same order as the booking payment rules. */
export function bookingPaymentBreakdown(booking: BookingMoney) {
  const amount = (value: unknown) => {
    const n = Number(value || 0);
    return Number.isFinite(n) ? Math.max(0, Math.round(n * 100) / 100) : 0;
  };
  const received = amount(booking.receivedAmount);
  const depositRequired = Math.max(
    MINIMUM_SECURITY_DEPOSIT,
    amount(booking.securityDepositRequired ?? booking.securityDeposit)
  );
  const explicitRent = (amount(booking.rateApplied) || amount(booking.totalAmount)) + amount(booking.gstAmount);
  const rentTotal = amount(explicitRent || Math.max(0, amount(booking.paymentDue) - depositRequired));
  const deferred = ["DAILY", "PERIOD_END", "TERM_END"].includes(String(booking.rentalPaymentMode || "UPFRONT").toUpperCase());
  const recordedHeld = amount(booking.securityDepositHeld);
  const carried = amount(booking.securityDepositCarried);
  const hasExplicitHeld = booking.securityDepositHeld !== undefined && booking.securityDepositHeld !== null;
  const depositPaid = carried > 0
    ? Math.min(depositRequired, Math.max(carried, recordedHeld))
    : hasExplicitHeld
      ? Math.min(depositRequired, recordedHeld)
      : amount(Math.min(depositRequired, received, deferred ? received : Math.max(recordedHeld, received - rentTotal)));
  const carriedTopUpPaid = carried > 0 ? amount(Math.max(0, depositPaid - carried)) : depositPaid;
  const rentPaid = amount(Math.min(rentTotal, Math.max(0, received - carriedTopUpPaid)));
  const depositAccepted = carried > 0.009
    ? depositPaid + 0.009 >= depositRequired
    : booking.securityDepositAccepted === true || depositPaid + 0.009 >= Math.min(depositRequired, MINIMUM_SECURITY_DEPOSIT);
  const depositPaymentTarget = carried > 0.009 ? depositRequired : Math.min(depositRequired, MINIMUM_SECURITY_DEPOSIT);
  return { rentTotal, rentPaid, rentPending: amount(rentTotal - rentPaid), depositRequired,
    depositPaid, depositPending: depositAccepted ? 0 : amount(depositPaymentTarget - depositPaid),
    depositTargetGap: amount(depositRequired - depositPaid), depositAccepted };
}

/** Rent + GST already collected. Security deposit is held, not revenue. */
export function bookingRentalCollected(booking: BookingMoney) {
  if (String(booking.rideStatus || "") === "Cancelled") return 0;
  return bookingPaymentBreakdown(booking).rentPaid;
}
