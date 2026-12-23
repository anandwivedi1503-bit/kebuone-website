export type RideReturnTiming = {
  expectedReturnAt: Date | null;
  lateReturnMinutes: number;
  lateReturnReviewRequired: boolean;
};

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
