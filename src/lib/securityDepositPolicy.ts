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
  rentalMode?: unknown;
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
 * Allocate received booking money to rental first, then to the refundable
 * deposit. At least ₹1,500 of deposit must be held before pickup on any rental.
 * If actual deposit is lower than ₹2,500, the accepted due is reduced to the
 * amount held and the shortfall is tracked separately.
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
  const rentalDue = getRentalChargeDue(booking);
  const candidate = money(Math.min(required, Math.max(0, received - rentalDue)));

  if (String(booking.rentalMode || "") === "Rent To Own") {
    const pendingAmount = money(Math.max(0, oldDue - received));
    const held = pendingAmount <= 0.009 ? required : getHeldSecurityDeposit(booking);
    return {
      paymentDue: oldDue,
      pendingAmount,
      securityDepositHeld: held,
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
    securityDepositShortfall: money(Math.max(0, required - candidate)),
    acceptedPartialDeposit: candidate + 0.009 < required,
  };
}
