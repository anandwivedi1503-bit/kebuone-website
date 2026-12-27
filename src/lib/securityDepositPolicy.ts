import { money } from "@/lib/gst";
import { COMPANY_SECURITY_DEPOSIT, MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";
import { isDeferredRental, isLegacyPartialRentalDeposit } from "@/lib/rentalPaymentSchedule";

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

/**
 * For a new deferred rental, the full refundable deposit must be received
 * before pickup. Preserve the partial-deposit agreement only for already-live
 * legacy bookings that were accepted under the previous ₹1,500 threshold.
 */
export function settleSecurityDepositAfterPayment(
  booking: DepositBooking,
  receivedAmount: unknown,
  options: {
    allowAdminPartialDeposit?: boolean;
    allowRiderPartialDeposit?: boolean;
    /** Kept for older internal callers during rollout. */
    allowRiderFirstRidePartialDeposit?: boolean;
  } = {}
) {
  const received = money(receivedAmount);
  const required = getRequiredSecurityDeposit(booking);
  const oldDue = money(booking.paymentDue);
  if (money(booking.securityDepositCarried) > 0) {
    const carried = Math.min(required, money(booking.securityDepositCarried));
    const shortfall = money(Math.max(0, required - carried));
    // Renewal payments are applied to any remaining deposit gap first. The
    // booking's paymentDue includes that gap plus the scheduled rental total.
    const depositCollected = Math.min(shortfall, received);
    const held = money(carried + depositCollected);
    return {
      paymentDue: oldDue,
      pendingAmount: money(Math.max(0, oldDue - received)),
      securityDepositHeld: held,
      securityDepositCollected: held,
      securityDepositShortfall: money(Math.max(0, required - held)),
      acceptedPartialDeposit: false,
    };
  }
  if (isDeferredRental(booking)) {
    const existingHeld = getHeldSecurityDeposit(booking);
    if (isLegacyPartialRentalDeposit(booking)) {
      return {
        paymentDue: oldDue,
        pendingAmount: money(Math.max(0, oldDue - received)),
        securityDepositHeld: existingHeld,
        securityDepositCollected: existingHeld,
        securityDepositShortfall: money(Math.max(0, required - existingHeld)),
        acceptedPartialDeposit: true,
      };
    }
    const held = existingHeld + 0.009 >= required || received + 0.009 >= required
      ? required
      : existingHeld;
    return {
      paymentDue: oldDue,
      pendingAmount: money(Math.max(0, oldDue - received)),
      securityDepositHeld: held,
      securityDepositCollected: held,
      securityDepositShortfall: money(Math.max(0, required - held)),
      acceptedPartialDeposit: false,
    };
  }
  const rentalDue = getRentalChargeDue(booking);
  const candidate = money(Math.min(required, Math.max(0, received - rentalDue)));

  if (String(booking.rentalMode || "") === "Rent To Own") {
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

  const isRentToOwn = String(booking.rentalMode || "").toLowerCase() === "rent to own";
  const allowPartialDeposit = !isRentToOwn && (
    options.allowAdminPartialDeposit === true ||
    options.allowRiderPartialDeposit === true ||
    (options.allowRiderFirstRidePartialDeposit === true && booking.firstRideFree === true)
  );
  if (
    candidate < required &&
    (!allowPartialDeposit || candidate < Math.min(required, MINIMUM_SECURITY_DEPOSIT))
  ) {
    return {
      paymentDue: oldDue,
      pendingAmount: money(Math.max(0, oldDue - received)),
      securityDepositHeld: getHeldSecurityDeposit(booking),
      securityDepositCollected: getHeldSecurityDeposit(booking),
      securityDepositShortfall: getHeldSecurityDeposit(booking) > 0
        ? money(Math.max(0, required - getHeldSecurityDeposit(booking)))
        : 0,
      acceptedPartialDeposit: false,
    };
  }

  const effectiveDue = money(rentalDue + candidate);
  return {
    paymentDue: effectiveDue,
    pendingAmount: money(Math.max(0, effectiveDue - received)),
    securityDepositHeld: candidate,
    securityDepositCollected: candidate,
    securityDepositShortfall: money(Math.max(0, required - candidate)),
    acceptedPartialDeposit: candidate + 0.009 < required,
  };
}
