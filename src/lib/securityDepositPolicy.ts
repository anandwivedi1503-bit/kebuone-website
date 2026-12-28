import { money } from "@/lib/gst";
import { COMPANY_SECURITY_DEPOSIT } from "@/lib/rentalPlans";
import { isDeferredRental } from "@/lib/rentalPaymentSchedule";

type DepositBooking = {
  paymentDue?: unknown;
  receivedAmount?: unknown;
  pendingAmount?: unknown;
  rateApplied?: unknown;
  totalAmount?: unknown;
  gstAmount?: unknown;
  securityDeposit?: unknown;
  securityDepositRequired?: unknown;
  securityDepositHeld?: unknown;
  securityDepositCarried?: unknown;
  securityDepositCollected?: unknown;
  securityDepositShortfall?: unknown;
  securityDepositRefunded?: unknown;
  securityDepositHoldReleased?: unknown;
  depositTransferredToBookingId?: unknown;
  rentalMode?: unknown;
  rentalPaymentMode?: unknown;
  firstRideFree?: unknown;
};

export function getRequiredSecurityDeposit(booking: DepositBooking) {
  const configured = Number(booking.securityDepositRequired ?? booking.securityDeposit);
  if (Number.isFinite(configured) && configured > 0) return money(configured);
  const carried = money(booking.securityDepositCarried);
  return carried >= 1500 ? carried : COMPANY_SECURITY_DEPOSIT;
}

/** Kept as a compatibility shim for older call sites. A carried deposit is
 * credited against the renewal target; it must not silently lower the
 * configured deposit target or erase the outstanding top-up. */
export function carriedDepositNormalization(booking: DepositBooking) {
  void booking;
  return {};
}

/**
 * `securityDeposit` is the advertised/contract amount; `securityDepositHeld`
 * is the amount actually collected and eligible for refund. Legacy bookings
 * have no held field, so keep their historical amount as the fallback.
 */
export function getHeldSecurityDeposit(booking: DepositBooking) {
  if (booking.securityDepositHeld !== undefined && booking.securityDepositHeld !== null) {
    return money(booking.securityDepositHeld);
  }
  return money(booking.securityDeposit);
}

/** Deposit money that may be carried into a new rental booking.
 * A completed ride releases the wallet hold before any bank refund is sent,
 * so `securityDepositHeld` can be zero while the collected deposit remains
 * available for renewal. A completed refund or an existing transfer blocks it.
 */
export function getRenewableSecurityDeposit(booking: DepositBooking) {
  if (
    booking.securityDepositRefunded === true ||
    String(booking.depositTransferredToBookingId || "").trim()
  ) return 0;
  return money(Math.max(
    getHeldSecurityDeposit(booking),
    money(booking.securityDepositCarried),
    money(booking.securityDepositCollected)
  ));
}

export function getRentalChargeDue(booking: DepositBooking) {
  const taxable = money(booking.rateApplied ?? booking.totalAmount);
  const gst = money(booking.gstAmount);
  const explicit = money(taxable + gst);
  if (explicit > 0.009) return explicit;
  const held = getHeldSecurityDeposit(booking);
  return money(
    Math.max(
      0,
      money(booking.paymentDue) - (held || getRequiredSecurityDeposit(booking))
    )
  );
}

/**
 * Payments are applied to the refundable deposit first unless the caller
 * explicitly classifies a receipt as rent. Rent does not unlock pickup.
 */
export function settleSecurityDepositAfterPayment(
  booking: DepositBooking,
  receivedAmount: unknown,
  options: {
    allowAdminPartialDeposit?: boolean;
    allowRiderPartialDeposit?: boolean;
    paymentAmount?: unknown;
    paymentAllocation?: "AUTO" | "DEPOSIT" | "RENT";
    /** Kept for older internal callers during rollout. */
    allowRiderFirstRidePartialDeposit?: boolean;
  } = {}
) {
  const received = money(receivedAmount);
  const paymentAmount = money(options.paymentAmount ?? received);
  const required = getRequiredSecurityDeposit(booking);
  const oldDue = money(booking.paymentDue);
  if (String(booking.rentalMode || "").toLowerCase() === "rent to own") {
    const pendingAmount = money(Math.max(0, oldDue - received));
    const rtoHeld = pendingAmount <= 0.009 ? required : getHeldSecurityDeposit(booking);
    return {
      paymentDue: oldDue,
      pendingAmount,
      securityDepositHeld: rtoHeld,
      securityDepositCollected: rtoHeld,
      securityDepositShortfall: 0,
      acceptedPartialDeposit: false,
    };
  }
  const existingHeld = money(Math.max(
    getHeldSecurityDeposit(booking),
    money(booking.securityDepositCarried),
    money(booking.securityDepositCollected)
  ));
  const gap = money(Math.max(0, required - existingHeld));
  const depositPayment = options.paymentAllocation === "RENT"
    ? 0
    : Math.min(gap, paymentAmount);
  const held = money(Math.min(required, existingHeld + depositPayment));
  return {
    paymentDue: oldDue,
    pendingAmount: money(Math.max(0, oldDue - received)),
    securityDepositHeld: held,
    securityDepositCollected: Math.max(money(booking.securityDepositCollected), held),
    securityDepositShortfall: money(Math.max(0, required - held)),
    acceptedPartialDeposit: held + 0.009 < required,
  };
}
