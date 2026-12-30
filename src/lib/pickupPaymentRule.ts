import { getBookingPayableAmount, money } from "@/lib/gst";
import { isRentToOwnBooking } from "@/lib/rtoInstallmentCycle";
import { isDeferredRental } from "@/lib/rentalPaymentSchedule";
import { COMPANY_SECURITY_DEPOSIT, MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";

export type PickupPaymentSource = {
  rentalMode?: string;
  rentalPaymentMode?: string;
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
  firstRideFree?: unknown;
  userPhone?: unknown;
  pickupOtpTestMode?: boolean;
};

function normalizedPhone(value: unknown) {
  return String(value || "").replace(/\D/g, "").slice(-10);
}

export function isPickupOtpTestRider(booking: PickupPaymentSource) {
  const configured = typeof process !== "undefined"
    ? normalizedPhone(process.env.EVUDDY_PICKUP_OTP_TEST_PHONE)
    : "";
  const phone = normalizedPhone(booking.userPhone);
  // Treat the server allowlist as the source of truth. A booking may contain
  // an old test-mode snapshot, but clearing the server setting must restore
  // the normal pickup-payment threshold immediately.
  return configured.length === 10 && phone === configured;
}

export function pickupPaymentThreshold(booking: PickupPaymentSource) {
  const totalPayable = getBookingPayableAmount(booking);
  if (totalPayable <= 0.009) return 0;
  if (isRentToOwnBooking(booking)) return totalPayable;
  if (isPickupOtpTestRider(booking)) return 0;
  const requiredDeposit = Math.max(MINIMUM_SECURITY_DEPOSIT, money(
    booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT
  ));
  const actualHeld = booking.securityDepositHeld == null
    ? Math.max(money(booking.securityDepositCarried), money(booking.securityDepositCollected))
    : money(booking.securityDepositHeld);
  const carriedDeposit = money(booking.securityDepositCarried);
  // A new booking can be accepted with the approved minimum deposit. A
  // renewal carries the prior hold and collects only the gap to the standard
  // ₹2,500 target, as agreed for carried deposits such as Amit's ₹1,802.
  const depositTarget = carriedDeposit > 0.009
    ? requiredDeposit
    : Math.min(requiredDeposit, MINIMUM_SECURITY_DEPOSIT);
  // Deposit is the pickup gate. Rental charges can be paid in full, partially,
  // daily, or at the end of the selected plan period.
  return Math.min(totalPayable, money(Math.max(0, depositTarget - actualHeld)));
}

export function pickupPaymentTopUp(booking: PickupPaymentSource) {
  return pickupPaymentThreshold(booking);
}

export function hasPickupPaymentMinimum(
  booking: PickupPaymentSource,
  receivedAmount: unknown = booking.receivedAmount
) {
  const totalPayable = getBookingPayableAmount(booking);
  const hasDepositLedger = booking.securityDepositHeld != null ||
    money(booking.securityDepositCarried) > 0 || money(booking.securityDepositCollected) > 0;
  if (isPickupOtpTestRider(booking)) return true;
  // Older fully-paid bookings predate explicit deposit-ledger fields. Preserve
  // their already-settled state; new bookings must satisfy the deposit ledger.
  if (!hasDepositLedger && totalPayable > 0.009 && money(receivedAmount) + 0.009 >= totalPayable) return true;
  if (Number(booking.securityDepositCarried || 0) > 0) {
    const required = Math.max(MINIMUM_SECURITY_DEPOSIT, money(
      booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT
    ));
    const held = booking.securityDepositHeld == null
      ? Math.max(money(booking.securityDepositCarried), money(booking.securityDepositCollected))
      : money(booking.securityDepositHeld);
    if (held + 0.009 < required) return false;
    return isDeferredRental(booking) || money(receivedAmount) + 0.009 >= 1;
  }
  const held = booking.securityDepositHeld == null
    ? Math.max(money(booking.securityDepositCarried), money(booking.securityDepositCollected))
    : money(booking.securityDepositHeld);
  return held + 0.009 >= MINIMUM_SECURITY_DEPOSIT;
}
