import { money } from "@/lib/gst";
import { COMPANY_SECURITY_DEPOSIT, MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";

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
  securityDepositAccepted?: unknown;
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
    ? money(Math.max(configured, MINIMUM_SECURITY_DEPOSIT))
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
  const collected = money(booking.securityDepositCollected);
  if (collected > 0.009) return collected;
  return money(booking.securityDeposit);
}

export function getSecurityDepositPending(booking: DepositBooking) {
  const required = getRequiredSecurityDeposit(booking);
  const minimum = Math.min(required, MINIMUM_SECURITY_DEPOSIT);
  const held = Math.max(getHeldSecurityDeposit(booking), money(booking.securityDepositCarried));
  const target = money(booking.securityDepositCarried) > 0.009 ? required : minimum;
  return held + 0.009 >= target ? 0 : money(Math.max(0, target - held));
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
  const minimum = Math.min(required, MINIMUM_SECURITY_DEPOSIT);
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
      securityDepositAccepted: pendingAmount <= 0.009,
      depositPaymentAmount: 0,
      rentalPaymentAmount: paymentAmount,
      acceptedPartialDeposit: false,
    };
  }
  const existingHeld = money(Math.max(
    getHeldSecurityDeposit(booking),
    money(booking.securityDepositCarried),
    money(booking.securityDepositCollected)
  ));
  const carried = money(booking.securityDepositCarried);
  const gap = money(Math.max(0, required - existingHeld));
  const previouslyAccepted = booking.securityDepositAccepted === true;
  const acceptanceTarget = carried > 0.009 ? required : minimum;
  const wasAlreadyAtPickupMinimum = existingHeld + 0.009 >= acceptanceTarget;
  // AUTO fills the selected deposit target during the initial payment. Once
  // the company has accepted a deposit at/above the pickup minimum, later
  // AUTO receipts go to rent. Staff can still explicitly top up the deposit.
  const depositPayment = options.paymentAllocation === "RENT"
    ? 0
    : options.paymentAllocation === "DEPOSIT"
      ? Math.min(gap, paymentAmount)
      : wasAlreadyAtPickupMinimum
        ? 0
        : Math.min(gap, paymentAmount);
  const held = money(Math.min(required, existingHeld + depositPayment));
  const accepted = held + 0.009 >= acceptanceTarget;
  const targetGap = money(Math.max(0, required - held));
  const dueAfterAcceptance = accepted && !previouslyAccepted
    ? Math.max(0, oldDue - targetGap)
    : oldDue;
  const paymentDue = previouslyAccepted && options.paymentAllocation === "DEPOSIT"
    ? money(dueAfterAcceptance + depositPayment)
    : money(dueAfterAcceptance);
  const actualDepositPayment = options.paymentAllocation === "RENT" ? 0 : Math.min(paymentAmount, depositPayment);
  return {
    paymentDue,
    pendingAmount: money(Math.max(0, paymentDue - received)),
    securityDepositHeld: held,
    securityDepositCollected: Math.max(money(booking.securityDepositCollected), held),
    securityDepositShortfall: targetGap,
    securityDepositAccepted: accepted,
    depositPaymentAmount: actualDepositPayment,
    rentalPaymentAmount: money(Math.max(0, paymentAmount - actualDepositPayment)),
    acceptedPartialDeposit: accepted && targetGap > 0.009,
  };
}
