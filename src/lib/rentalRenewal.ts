import { gstBreakdownInclusive, money } from "@/lib/gst";
import { resolveCatalogRate, resolveRentalPlans, type ManagedRentalCatalogValues } from "@/lib/managedRentalCatalog";
import { getRenewableSecurityDeposit } from "@/lib/securityDepositPolicy";
import { COMPANY_SECURITY_DEPOSIT, MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";

type PreviousRental = {
  rideStatus?: unknown; rentalMode?: unknown; pendingAmount?: unknown;
  securityDeposit?: unknown; securityDepositHeld?: unknown;
  securityDepositRefunded?: unknown; depositTransferredToBookingId?: unknown;
  securityDepositCollected?: unknown; securityDepositCarried?: unknown; securityDepositHoldReleased?: unknown;
};

export function renewalUnavailableReason(booking: PreviousRental) {
  if (booking.rideStatus !== "Completed" || !["Daily", "Weekly", "Monthly"].includes(String(booking.rentalMode)))
    return "Only completed standard rentals can be renewed.";
  if (money(booking.pendingAmount) > 0) return "Settle the previous rental balance first.";
  if (String(booking.depositTransferredToBookingId || "").trim())
    return "This booking's deposit was already transferred to another renewal. Renew from the latest booking instead.";
  // A paid refund does not block a fresh rental: the renewal form collects a
  // new accepted deposit before pickup. Pending refunds are checked by the
  // route so a held deposit cannot be both refunded and carried.
  return "";
}

export function renewalDepositTerms(carriedValue: unknown, requestedValue: unknown, mode: unknown = "CARRY") {
  const carriedDeposit = money(Math.max(0, Number(carriedValue) || 0));
  const requestedDeposit = money(Number(requestedValue));
  const needsDepositTopUp = carriedDeposit < MINIMUM_SECURITY_DEPOSIT;
  if (needsDepositTopUp && (!Number.isFinite(requestedDeposit) || requestedDeposit < MINIMUM_SECURITY_DEPOSIT || requestedDeposit > COMPANY_SECURITY_DEPOSIT)) {
    throw new Error(`Choose a new deposit between ₹${MINIMUM_SECURITY_DEPOSIT} and ₹${COMPANY_SECURITY_DEPOSIT}.`);
  }
  const topUp = String(mode || "").toUpperCase() === "TOP_UP" && carriedDeposit > 0;
  const depositRequired = needsDepositTopUp
    ? requestedDeposit
    : topUp ? COMPANY_SECURITY_DEPOSIT : carriedDeposit;
  return {
    carriedDeposit,
    depositRequired,
    depositShortfall: money(Math.max(0, depositRequired - carriedDeposit)),
    depositAccepted: !needsDepositTopUp,
  };
}

// One action may renew up to a year of weekly periods or three years of
// monthly periods; riders can renew again later if they want to continue.
export function renewalUnitLimit(mode: unknown) {
  switch (String(mode || "")) {
    case "Daily": return 30;
    case "Weekly": return 52;
    case "Monthly": return 36;
    default: return 0;
  }
}

export function renewalQuote(config: ManagedRentalCatalogValues, planId: unknown, mode: unknown, units: unknown) {
  const duration = String(mode || "");
  const count = Number(units);
  const plan = resolveRentalPlans(config).find(p => p.id === String(planId || "").toLowerCase());
  if (!plan || !["Daily", "Weekly", "Monthly"].includes(duration) || !Number.isInteger(count) || count < 1 || count > renewalUnitLimit(duration)) return null;
  const modeTyped = duration as "Daily" | "Weekly" | "Monthly";
  const listed = money(resolveCatalogRate(config, modeTyped, plan.id) * count);
  const tax = gstBreakdownInclusive(listed);
  return { plan, mode: modeTyped, units: count, rentalTotal: tax.totalWithGst, tax,
    days: count * (duration === "Daily" ? 1 : duration === "Weekly" ? 7 : 30) };
}
