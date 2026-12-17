/**
 * Business reporting excludes deleted/legacy demo bookings and cancelled
 * attempts with no recorded receipt. Paid cancellations remain part of the
 * financial and operational history.
 */
export const REAL_OPS_BOOKING_FILTER = {
  isLegacyDemo: { $ne: true },
  $and: [
    {
      $or: [
        { rideStatus: { $ne: "Cancelled" } },
        { receivedAmount: { $gt: 0 } },
      ],
    },
  ],
};
