import { rentalEndAtStart, renewalUnitLimit } from "./rentalSchedule";

function validDate(value: unknown): Date | null {
  if (!value || (typeof value !== "string" && !(value instanceof Date))) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

/** Prefer recorded dates, especially after extensions. Never invent an actual start. */
export function rideTiming(booking: {
  actualRideStart?: unknown; rentalEndDate?: unknown; expectedReturnDate?: unknown;
  rentalMode?: unknown; rentalHours?: unknown; rentalUnits?: unknown; rentToOwnMonths?: unknown;
}) {
  const start = validDate(booking.actualRideStart);
  const savedEnd = validDate(booking.rentalEndDate) || validDate(booking.expectedReturnDate);
  if (savedEnd) return { start, end: savedEnd, estimated: false };
  const mode = String(booking.rentalMode || "");
  const end = start ? rentalEndAtStart(start, mode, Number(booking.rentalHours || 1),
    Number(booking.rentToOwnMonths || 20), Number(booking.rentalUnits || booking.rentalHours || 1),
    renewalUnitLimit(mode) || undefined) : null;
  return { start, end: end && Number.isFinite(end.getTime()) ? end : null, estimated: Boolean(end) };
}
