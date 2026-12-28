import { money } from "@/lib/gst";
import { COMPANY_SECURITY_DEPOSIT } from "@/lib/rentalPlans";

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
  return Number.isFinite(configured) && configured > 0
    ? money(configured)
    : COMPANY_SECURITY_DEPOSIT;
}

/** A completed ride can release the wallet hold before a bank refund occurs.
 * Use its collected amount for a renewal unless it was actually refunded or
 * already transferred into another booking. */
export function getRenewableSecurityDeposit(booking: DepositBooking) {
  if (booking.securityDepositRefunded === true || String(booking.depositTransferredToBookingId || "").trim()) return 0;
  const evidence = Math.max(money(booking.securityDepositCarried), money(booking.securityDepositCollected));
  const held = booking.securityDepositHeld != null
    ? money(booking.securityDepositHeld)
    : evidence > 0 ? evidence : money(booking.securityDeposit);
  return money(Math.max(held, evidence));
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

/** Record each receipt against its selected ledger. AUTO and DEPOSIT fill the
 * refundable deposit gap first; RENT never counts toward that deposit. Pickup
 * readiness is checked separately against the minimum or carried-deposit gate.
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
    const held = pendingAmount <= 0.009 ? required : getHeldSecurityDeposit(booking);
    return {
      paymentDue: oldDue,
      pendingAmount,
      securityDepositHeld: held,
      securityDepositCollected: held,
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
  // Deposit is applied first by default so a partial upfront payment can
  // secure pickup. Staff may explicitly classify an amount as rent instead.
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
