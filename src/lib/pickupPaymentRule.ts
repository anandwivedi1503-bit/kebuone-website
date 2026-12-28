import { getBookingPayableAmount, money } from "@/lib/gst";
import { isRentToOwnBooking } from "@/lib/rtoInstallmentCycle";
import { getRequiredSecurityDeposit } from "@/lib/securityDepositPolicy";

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
  if (isRentToOwnBooking(booking)) return getBookingPayableAmount(booking);
  if (isPickupOtpTestRider(booking)) return 0;
  const requiredDeposit = getRequiredSecurityDeposit(booking);
  const actualHeld = booking.securityDepositHeld == null
    ? Math.max(money(booking.securityDepositCarried), money(booking.securityDepositCollected))
    : money(booking.securityDepositHeld);
  return money(Math.max(0, requiredDeposit - actualHeld));
}

export function pickupPaymentTopUp(booking: PickupPaymentSource) {
  return pickupPaymentThreshold(booking);
}

export function hasPickupPaymentMinimum(
  booking: PickupPaymentSource,
  receivedAmount: unknown = booking.receivedAmount
) {
  if (isRentToOwnBooking(booking)) {
    const threshold = getBookingPayableAmount(booking);
    return money(receivedAmount) + 0.009 >= threshold;
  }
  return pickupPaymentThreshold(booking) <= 0.009;
}
