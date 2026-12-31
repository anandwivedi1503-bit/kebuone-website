import { money } from "@/lib/gst";

export type RentalSegment = {
  mode: string;
  units: number;
  amount: number;
  start: number;
  end: number;
  schedule: string;
  freeDays: number;
  closedAt?: number;
};

type SegmentSource = {
  rentalBaseAmount?: unknown; rentalBaseEndDate?: Date | string | null;
  rentalBaseMode?: unknown; rentalBaseUnits?: unknown; rentalBasePaymentMode?: unknown;
  rentalBaseClosedAt?: Date | string | null;
  rentalMode?: unknown; rentalUnits?: unknown; rentalPaymentMode?: unknown;
  actualRideStart?: Date | string | null; firstRideFree?: unknown;
  rentalExtensions?: unknown;
};

const DAY = 86400000;
export const rentalDayCount = (mode: unknown) => mode === "Weekly" ? 7 : mode === "Monthly" ? 30 : 1;
const timestamp = (value: unknown) => value ? new Date(value as string).getTime() : NaN;

/** Preserve the original contract and each separately priced extension. */
export function rentalSegments(booking: SegmentSource): RentalSegment[] | null {
  if (booking.rentalBaseAmount == null || !booking.rentalBaseEndDate) return null;
  const start = timestamp(booking.actualRideStart);
  const end = timestamp(booking.rentalBaseEndDate);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const base: RentalSegment = { mode: String(booking.rentalBaseMode || booking.rentalMode), units: Math.max(1, Number(booking.rentalBaseUnits || booking.rentalUnits) || 1),
    amount: money(booking.rentalBaseAmount), start, end, schedule: String(booking.rentalBasePaymentMode || booking.rentalPaymentMode || "UPFRONT"),
    freeDays: booking.firstRideFree === true ? 1 : 0,
    closedAt: booking.rentalBaseClosedAt ? timestamp(booking.rentalBaseClosedAt) : undefined };
  const extensions = Array.isArray(booking.rentalExtensions) ? booking.rentalExtensions : [];
  const segments = [base];
  for (const ext of extensions) {
    const from = timestamp(ext.startsAt), to = timestamp(ext.endsAt);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue;
    segments.push({ mode: String(ext.mode), units: Math.max(1, Number(ext.units) || 1), amount: money(ext.rentalAmount),
      start: from, end: to, schedule: String(ext.paymentSchedule || "UPFRONT"), freeDays: 0,
      closedAt: ext.closedAt ? timestamp(ext.closedAt) : undefined });
  }
  return segments;
}

export function segmentAccrual(segments: RentalSegment[], now: number, confirmedThrough?: Date | string | null) {
  let accrued = 0;
  let nextDue = Infinity;
  let continuationRequired = false;
  let continueThrough = Infinity;
  const confirmed = timestamp(confirmedThrough);
  for (const s of segments) {
    if (s.closedAt != null && now >= s.closedAt) { accrued += s.amount; continue; }
    const days = rentalDayCount(s.mode) * s.units;
    const interval = s.schedule === "DAILY" ? 1 : s.schedule === "PERIOD_END" ? rentalDayCount(s.mode) : days;
    if (s.schedule === "UPFRONT") { accrued += s.amount; continue; }
    const elapsed = Math.max(0, Math.floor((now - s.start) / DAY));
    const completed = Math.min(days, Math.floor(elapsed / interval) * interval);
    const paidDays = Math.max(0, days - s.freeDays);
    accrued += paidDays ? money(s.amount * Math.max(0, completed - s.freeDays) / paidDays) : 0;
    const boundary = Math.min(s.end, s.start + (Math.floor(elapsed / interval) + 1) * interval * DAY);
    if (now < s.end && s.amount > 0 && boundary > now) nextDue = Math.min(nextDue, boundary);
    if ((s.schedule === "DAILY" || s.schedule === "PERIOD_END") && now >= s.start && now < s.end) {
      const firstBoundary = Math.min(s.end, s.start + interval * DAY);
      if (now >= firstBoundary && (!Number.isFinite(confirmed) || confirmed < firstBoundary || now >= confirmed)) {
        continuationRequired = true;
        continueThrough = Math.min(continueThrough, boundary);
      }
    }
  }
  return { accrued: money(accrued), nextDueAt: Number.isFinite(nextDue) ? new Date(nextDue).toISOString() : null,
    continuationRequired, continueThrough: Number.isFinite(continueThrough) ? new Date(continueThrough).toISOString() : null };
}

export function segmentEarnedOnReturn(segments: RentalSegment[], returnedAt: number) {
  return money(segments.reduce((sum, s) => {
    if (s.closedAt != null && returnedAt >= s.closedAt) return sum + s.amount;
    if (returnedAt <= s.start) return sum;
    if (s.schedule !== "DAILY" && s.schedule !== "PERIOD_END") return sum + s.amount;
    const days = rentalDayCount(s.mode) * s.units;
    const interval = s.schedule === "DAILY" ? 1 : rentalDayCount(s.mode);
    const used = Math.min(days, Math.ceil(Math.max(1, Math.ceil((returnedAt - s.start) / DAY)) / interval) * interval);
    const paidDays = Math.max(0, days - s.freeDays);
    return sum + (paidDays ? money(s.amount * Math.max(0, used - s.freeDays) / paidDays) : 0);
  }, 0));
}
