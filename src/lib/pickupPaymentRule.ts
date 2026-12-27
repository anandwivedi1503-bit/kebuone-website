import { getBookingPayableAmount, money } from "@/lib/gst";
import { isRentToOwnBooking } from "@/lib/rtoInstallmentCycle";
import { isDeferredRental, scheduledRentalDeposit } from "@/lib/rentalPaymentSchedule";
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

  // A renewed rental already holds the original deposit. Any positive rental
  // payment can unlock pickup; any deposit top-up is required first.
  if (Number(booking.securityDepositCarried || 0) > 0) {
    const requiredDeposit = money(
      booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT
    );
    const actualHeld = booking.securityDepositHeld == null
      ? money(booking.securityDepositCarried) + money(booking.securityDepositCollected)
      : money(booking.securityDepositHeld);
    const depositGap = money(Math.max(0, requiredDeposit - actualHeld));
    if (depositGap > 0.009) return Math.min(totalPayable, depositGap);
    return isDeferredRental(booking) ? 0 : Math.min(totalPayable, 1);
  }

  if (isRentToOwnBooking(booking)) return totalPayable;
  if (isPickupOtpTestRider(booking)) return Math.min(totalPayable, 1);
  if (isDeferredRental(booking)) {
    return Math.min(totalPayable, scheduledRentalDeposit(booking, totalPayable));
  }
  const requiredDeposit = money(
    booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT
  );
  const hasRentalBreakdown =
    booking.rateApplied != null ||
    booking.totalAmount != null ||
    money(booking.gstAmount) > 0;
  const listedRentalCharge = money(
    money(booking.rateApplied ?? booking.totalAmount) + money(booking.gstAmount)
  );
  const rentalCharge = hasRentalBreakdown
    ? listedRentalCharge
    : booking.firstRideFree === true && booking.rentalMode === "Daily"
      ? 0
      : money(Math.max(0, totalPayable - requiredDeposit));
  const actualDeposit = money(booking.securityDepositHeld);
  // Every rental requires the full rental charge plus at least the minimum
  // deposit. If some deposit is already held, count it, but never below ₹1,500.
  const depositToSecure = actualDeposit > 0
    ? Math.min(requiredDeposit, Math.max(MINIMUM_SECURITY_DEPOSIT, actualDeposit))
    : MINIMUM_SECURITY_DEPOSIT;
  return Math.min(totalPayable, money(rentalCharge + depositToSecure));
}

export function pickupPaymentTopUp(booking: PickupPaymentSource) {
  return money(
    Math.max(0, pickupPaymentThreshold(booking) - money(booking.receivedAmount))
  );
}

export function hasPickupPaymentMinimum(
  booking: PickupPaymentSource,
  receivedAmount: unknown = booking.receivedAmount
) {
  const threshold = pickupPaymentThreshold(booking);
  if (
    threshold <= 0.009 &&
    Number(booking.securityDepositCarried || 0) > 0 &&
    isDeferredRental(booking)
  ) {
    const required = money(
      booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT
    );
    const held = booking.securityDepositHeld == null
      ? money(booking.securityDepositCarried) + money(booking.securityDepositCollected)
      : money(booking.securityDepositHeld);
    return held + 0.009 >= required;
  }
  return threshold > 0.009 && money(receivedAmount) + 0.009 >= threshold;
}
