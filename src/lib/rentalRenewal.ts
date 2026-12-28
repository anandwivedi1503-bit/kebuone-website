import { gstBreakdownInclusive, money } from "@/lib/gst";
import { resolveCatalogRate, resolveRentalPlans, type ManagedRentalCatalogValues } from "@/lib/managedRentalCatalog";
import { rentalUnitLimit } from "@/lib/rentalSchedule";
import { getRenewableSecurityDeposit } from "@/lib/securityDepositPolicy";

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
  if (booking.securityDepositRefunded || booking.depositTransferredToBookingId || getRenewableSecurityDeposit(booking) <= 0)
    return "The previous deposit is no longer available to carry forward.";
  return "";
}

export function renewalQuote(config: ManagedRentalCatalogValues, planId: unknown, mode: unknown, units: unknown) {
  const duration = String(mode || "");
  const count = Number(units);
  const plan = resolveRentalPlans(config).find(p => p.id === String(planId || "").toLowerCase());
  if (!plan || !["Daily", "Weekly", "Monthly"].includes(duration) || !Number.isInteger(count) || count < 1 || count > rentalUnitLimit(duration)) return null;
  const modeTyped = duration as "Daily" | "Weekly" | "Monthly";
  const listed = money(resolveCatalogRate(config, modeTyped, plan.id) * count);
  const tax = gstBreakdownInclusive(listed);
  return { plan, mode: modeTyped, units: count, rentalTotal: tax.totalWithGst, tax,
    days: count * (duration === "Daily" ? 1 : duration === "Weekly" ? 7 : 30) };
}
