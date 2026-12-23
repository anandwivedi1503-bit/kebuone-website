export type RideReturnTiming = {
  expectedReturnAt: Date | null;
  lateReturnMinutes: number;
  lateReturnReviewRequired: boolean;
};

/** Use the rider's recorded return declaration for billing and lateness. Yard
 * processing can happen later. Ignore invalid or out-of-order timestamps. */
export function effectiveRideReturnAt(
  booking: { actualRideStart?: Date | string | null; riderReturnedAt?: Date | string | null; rideEndRequestedAt?: Date | string | null },
  completedAt: Date,
) {
  const start = booking.actualRideStart ? new Date(booking.actualRideStart).getTime() : NaN;
  for (const value of [booking.riderReturnedAt, booking.rideEndRequestedAt]) {
    const at = value ? new Date(value).getTime() : NaN;
    if (Number.isFinite(start) && Number.isFinite(at) && at >= start && at <= completedAt.getTime()) {
      return new Date(at);
    }
  }
  return completedAt;
}

export function rideReturnTiming(
  booking: { expectedReturnDate?: Date | string | null; rentalEndDate?: Date | string | null },
  at: Date = new Date(),
): RideReturnTiming {
  const rawExpected = booking.expectedReturnDate || booking.rentalEndDate;
  const expectedMs = rawExpected ? new Date(rawExpected).getTime() : NaN;
  if (!Number.isFinite(expectedMs)) {
    return { expectedReturnAt: null, lateReturnMinutes: 0, lateReturnReviewRequired: false };
  }
  const lateMs = Math.max(0, at.getTime() - expectedMs);
  const lateReturnMinutes = lateMs > 0 ? Math.ceil(lateMs / 60_000) : 0;
  return {
    expectedReturnAt: new Date(expectedMs),
    lateReturnMinutes,
    lateReturnReviewRequired: lateReturnMinutes > 0,
  };
}
