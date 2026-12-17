import { RENTAL_PLAN_TIERS, rentalPlanById } from "@/lib/rentalPlans";

export type BatterySwapPlanRecord = {
  rentalPlanId?: unknown;
  rentalPlanName?: unknown;
  batterySwapsIncluded?: unknown;
  batterySwapsUsed?: unknown;
  batterySwapsUnlimited?: unknown;
};

export type BatterySwapEntitlement = {
  planId: string;
  planName: string;
  used: number;
  included: number;
  unlimited: boolean;
  payPerUse: boolean;
  allowed: boolean;
  remaining: number | null;
};

export function batterySwapEntitlement(
  booking: BatterySwapPlanRecord,
  usedOverride?: number
): BatterySwapEntitlement {
  const rawPlanId = String(booking.rentalPlanId || "").trim().toLowerCase();
  const rawPlanName = String(booking.rentalPlanName || "").trim();
  const plan = rentalPlanById(rawPlanId) || RENTAL_PLAN_TIERS.find(
    (tier) => tier.name.toLowerCase() === rawPlanName.toLowerCase()
  );
  const planId = plan?.id || rawPlanId;
  const normalizedName = rawPlanName || plan?.name || "";
  const storedIncluded = Math.floor(Number(booking.batterySwapsIncluded || 0) || 0);
  const included = Math.max(0, storedIncluded > 0 ? storedIncluded : Number(plan?.includedBatterySwaps || 0));
  const used = Math.max(
    0,
    Math.floor(Number(usedOverride ?? booking.batterySwapsUsed ?? 0) || 0)
  );
  const unlimited = booking.batterySwapsUnlimited === true || plan?.unlimitedBatterySwaps === true;
  const payPerUse = planId === "prime";
  const allowed = unlimited || payPerUse || used < included;

  return {
    planId,
    planName: normalizedName,
    used,
    included,
    unlimited,
    payPerUse,
    allowed,
    remaining: unlimited || payPerUse ? null : Math.max(0, included - used),
  };
}

export function batterySwapUsageCount(
  booking: BatterySwapPlanRecord,
  recordedSwapCount: number
) {
  return Math.max(
    Math.floor(Number(booking.batterySwapsUsed || 0) || 0),
    Math.floor(Number(recordedSwapCount || 0) || 0)
  );
}
