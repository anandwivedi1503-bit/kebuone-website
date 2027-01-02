import { batterySwapDayRange, batterySwapDayRecordFilter, batterySwapEntitlement, batterySwapUsageCount, type BatterySwapPlanRecord } from "@/lib/batterySwapEntitlement";
import BatterySwap from "@/models/BatterySwap";
import RiderSwapReport from "@/models/RiderSwapReport";

export const PROVIDER_MAX_DAILY_SWAPS = 4;

// Reporting is separate from inventory changes and station authorizations.
export async function riderSwapReportSummary(booking: BatterySwapPlanRecord & { bookingId: string }, riderId: string, now = new Date()) {
  const { dayKey, start, end } = batterySwapDayRange(now);
  const [currentRecorded, otherRecorded, reports] = await Promise.all([
    BatterySwap.countDocuments(batterySwapDayRecordFilter(booking.bookingId, now)),
    BatterySwap.countDocuments({ riderId, bookingId: { $ne: booking.bookingId }, status: { $nin: ["CANCELLED", "FAILED"] },
      $or: [{ batteryReadingsObservedAt: { $gte: start, $lt: end } }, { batteryReadingsObservedAt: null, createdAt: { $gte: start, $lt: end } }] }),
    RiderSwapReport.countDocuments({ riderId, dayKey }),
  ]);
  const legacy = batterySwapUsageCount(booking, currentRecorded, dayKey) + otherRecorded;
  const used = legacy + reports;
  const entitlement = batterySwapEntitlement(booking, used, dayKey);
  const dailyLimit = entitlement.payPerUse
    ? PROVIDER_MAX_DAILY_SWAPS
    : Math.min(PROVIDER_MAX_DAILY_SWAPS, entitlement.included);
  return {
    ...entitlement,
    allowed: used < dailyLimit,
    remaining: Math.max(0, dailyLimit - used),
    dailyLimit,
    reported: reports,
  };
}

export function swapReportFlags(usedBefore: number, included: number, payPerUse: boolean, minutesSinceLast?: number) {
  const flags: string[] = [];
  if (!payPerUse && usedBefore >= included) flags.push("DAILY_ALLOWANCE_EXCEEDED");
  if (payPerUse) flags.push("PAY_PER_USE_REVIEW");
  if (usedBefore >= PROVIDER_MAX_DAILY_SWAPS) flags.push("BATTERYSMART_DAILY_CAP_EXCEEDED");
  if (minutesSinceLast !== undefined && minutesSinceLast >= 0 && minutesSinceLast < 15) flags.push("SHORT_INTERVAL");
  return flags;
}
