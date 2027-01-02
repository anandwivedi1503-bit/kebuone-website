/** Keep genuine operational history, while hiding known seeded demo riders
 * and cancelled attempts that never recorded a payment. */
const KNOWN_DEMO_BOOKING_NAMES = [
  /^\s*arvind chaudhary\s*$/i,
  /^\s*akanxa maurya\s*$/i,
  /^\s*shayma khan\s*$/i,
  /^\s*nitin kumar dwivedi\s*$/i,
  /^\s*yashvardhan\s*$/i,
  /^\s*yashika\s*$/i,
];

export const REAL_OPS_BOOKING_FILTER = {
  isDeleted: { $ne: true },
  isLegacyDemo: { $ne: true },
  $and: [
    {
      $or: [
        { rideStatus: { $ne: "Cancelled" } },
        { receivedAmount: { $gt: 0 } },
      ],
    },
    ...KNOWN_DEMO_BOOKING_NAMES.map((name) => ({ userName: { $not: name } })),
  ],
};

/** Keep live pre-pickup bookings visible so yard staff can collect/verify
 * payment. Unpaid abandoned holds are cancelled by the reserve sweeper. */
export const BOOKING_DESK_FILTER = {
  ...REAL_OPS_BOOKING_FILTER,
  $and: [
    ...REAL_OPS_BOOKING_FILTER.$and,
    { rideStatus: { $ne: "Cancelled" } },
    {
      $or: [
        { receivedAmount: { $gt: 0 } },
        { rideStatus: { $in: ["Booked", "Reserved", "Payment Pending", "Ready For Pickup"] } },
        { rideStatus: "In Ride", securityDepositCarried: { $gte: 1500 } },
        { rideStatus: "Completed" },
      ],
    },
  ],
};
