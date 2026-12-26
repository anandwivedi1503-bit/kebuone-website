import { RENTAL_PLAN_TIERS, rentalPlanById } from "@/lib/rentalPlans";

export type BatterySwapPlanRecord = {
  rentalPlanId?: unknown;
  rentalPlanName?: unknown;
  batterySwapsIncluded?: unknown;
  batterySwapsUsed?: unknown;
  batterySwapsUnlimited?: unknown;
  batterySwapUsageDay?: unknown;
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
  dayKey: string;
};

export function batterySwapDayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function batterySwapDayRange(date = new Date()) {
  const dayKey = batterySwapDayKey(date);
  const [year, month, day] = dayKey.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, day) - 330 * 60_000);
  return { dayKey, start, end: new Date(start.getTime() + 24 * 60 * 60_000) };
}

export function batterySwapDayRecordFilter(bookingId: string, date = new Date()) {
  const { start, end } = batterySwapDayRange(date);
  return {
    bookingId: bookingId.trim().toUpperCase(),
    status: { $nin: ["CANCELLED", "FAILED"] },
    $or: [
      { batteryReadingsObservedAt: { $gte: start, $lt: end } },
      { batteryReadingsObservedAt: null, createdAt: { $gte: start, $lt: end } },
    ],
  };
}

export function batterySwapEntitlement(
  booking: BatterySwapPlanRecord,
  usedOverride?: number,
  dayKey = batterySwapDayKey(),
): BatterySwapEntitlement {
  const rawPlanId = String(booking.rentalPlanId || "").trim().toLowerCase();
  const rawPlanName = String(booking.rentalPlanName || "").trim();
  const plan = rentalPlanById(rawPlanId) || RENTAL_PLAN_TIERS.find(
    (tier) => tier.name.toLowerCase() === rawPlanName.toLowerCase()
  );
  const planId = plan?.id || rawPlanId;
  const normalizedName = rawPlanName || plan?.name || "";
  const storedIncluded = Math.floor(Number(booking.batterySwapsIncluded || 0) || 0);
  const included = Math.max(
    0,
    Math.floor(Number(plan?.includedBatterySwaps ?? storedIncluded) || 0)
  );
  const used = Math.max(
    0,
    Math.floor(Number(usedOverride ?? booking.batterySwapsUsed ?? 0) || 0)
  );
  const payPerUse = planId === "prime";
  const unlimited = false;
  const allowed = payPerUse || used < included;

  return {
    planId,
    planName: normalizedName,
    used,
    included,
    unlimited,
    payPerUse,
    allowed,
    remaining: payPerUse ? null : Math.max(0, included - used),
    dayKey,
  };
}

export function batterySwapUsageCount(
  booking: BatterySwapPlanRecord,
  recordedSwapCount: number,
  dayKey = batterySwapDayKey(),
) {
  const storedDay = String(booking.batterySwapUsageDay || "");
  const storedToday = storedDay === dayKey
    ? Math.floor(Number(booking.batterySwapsUsed || 0) || 0)
    : 0;
  return Math.max(
    storedToday,
    Math.floor(Number(recordedSwapCount || 0) || 0)
  );
}
