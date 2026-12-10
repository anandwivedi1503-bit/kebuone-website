import type mongoose from "mongoose";

import Booking from "@/models/Booking";

const NOT_DELETED = {
  isDeleted: { $ne: true },
};

/** Waive one day on a rider's first completed Daily, Weekly, or Monthly rental. */
export async function riderQualifiesForFirstRideFree(
  riderId: string,
  session?: mongoose.ClientSession | null
) {
  const id = String(riderId || "").trim();
  if (!id) return false;
  const query = Booking.countDocuments({
    riderId: id,
    rideStatus: "Completed",
    rentalMode: { $in: ["Daily", "Weekly", "Monthly"] },
    isLegacyDemo: { $ne: true },
    ...NOT_DELETED,
  });
  const completed = session ? await query.session(session) : await query;
  return completed === 0;
}
