import crypto from "crypto";
import type mongoose from "mongoose";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import ReferralRewardLedger from "@/models/ReferralRewardLedger";
import { runMongoTransaction, sessionOpts } from "@/lib/mongoTransaction";

export const REFERRAL_TIERS = [
  { referrals: 1, totalDays: 2 },
  { referrals: 3, totalDays: 5 },
  { referrals: 5, totalDays: 9 },
  { referrals: 10, totalDays: 15 },
] as const;

export function tierDaysForReferralCount(count: number) {
  let days = 0;
  for (const tier of REFERRAL_TIERS) {
    if (count >= tier.referrals) days = tier.totalDays;
  }
  return days;
}

export function newReferralCode() {
  return crypto.randomBytes(8).toString("hex").toUpperCase();
}

export function completedPaidRideDays(bookings: Array<Record<string, unknown>>) {
  const intervals = bookings.flatMap((booking) => {
      if (
        booking.rideStatus !== "Completed" ||
        booking.paymentStatus !== "Paid" ||
        Number(booking.pendingAmount || 0) > 0.01 ||
        String(booking.rentalMode || "") === "Rent To Own"
      ) return [];
      const start = booking.actualRideStart ? new Date(String(booking.actualRideStart)).getTime() : 0;
      const end = booking.actualRideEnd ? new Date(String(booking.actualRideEnd)).getTime() : 0;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end <= start) return [];
      return [{ start, end }];
    }).sort((a, b) => a.start - b.start);
  let elapsedMs = 0;
  let intervalStart = 0;
  let intervalEnd = 0;
  for (const interval of intervals) {
    if (!intervalStart) {
      intervalStart = interval.start;
      intervalEnd = interval.end;
    } else if (interval.start <= intervalEnd) {
      intervalEnd = Math.max(intervalEnd, interval.end);
    } else {
      elapsedMs += intervalEnd - intervalStart;
      intervalStart = interval.start;
      intervalEnd = interval.end;
    }
  }
  if (intervalStart) elapsedMs += intervalEnd - intervalStart;
  return Number((elapsedMs / 86_400_000).toFixed(2));
}

export function referralOnboardingComplete(rider: Record<string, unknown>) {
  return rider.phoneVerified === true &&
    rider.kycStatus === "Approved" &&
    rider.approvalStatus === "Approved" &&
    rider.bookingEnabled === true &&
    rider.status === "Active" &&
    rider.blacklisted !== true &&
    rider.isDeleted !== true;
}

export async function refreshReferralQualification(rider: any) {
  if (!rider?.referredByRiderId || rider.referralStatus === "Approved" || rider.referralStatus === "Rejected") {
    return { days: Number(rider?.referralQualifiedDays || 0), status: String(rider?.referralStatus || "None") };
  }
  const bookings = await Booking.find({
    riderId: rider.riderId,
    rideStatus: "Completed",
    paymentStatus: "Paid",
    rentalMode: { $ne: "Rent To Own" },
    isDeleted: { $ne: true },
  })
    .select("rideStatus paymentStatus pendingAmount rentalMode actualRideStart actualRideEnd")
    .lean<Array<Record<string, unknown>>>();
  const days = completedPaidRideDays(bookings);
  const status = days >= 7 && referralOnboardingComplete(rider) ? "Eligible" : "In Progress";
  await Rider.updateOne(
    { _id: rider._id, referralStatus: { $nin: ["Approved", "Rejected"] } },
    { $set: { referralQualifiedDays: days, referralStatus: status } }
  );
  return { days, status };
}

export async function refreshReferralQualifications(riders: any[]) {
  const qualifications = new Map<string, { days: number; status: string }>();
  const pending = riders.filter((rider) =>
    rider?.referredByRiderId && !["Approved", "Rejected"].includes(String(rider.referralStatus))
  );
  if (pending.length) {
    const ids = pending.map((rider) => String(rider.riderId));
    const bookings = await Booking.find({
      riderId: { $in: ids },
      rideStatus: "Completed",
      paymentStatus: "Paid",
      rentalMode: { $ne: "Rent To Own" },
      isDeleted: { $ne: true },
    })
      .select("riderId rideStatus paymentStatus pendingAmount rentalMode actualRideStart actualRideEnd")
      .lean<Array<Record<string, unknown> & { riderId: string }>>();
    const byRider = new Map<string, Array<Record<string, unknown>>>();
    for (const booking of bookings) {
      const list = byRider.get(booking.riderId) || [];
      list.push(booking);
      byRider.set(booking.riderId, list);
    }
    const operations = pending.map((rider) => {
      const days = completedPaidRideDays(byRider.get(String(rider.riderId)) || []);
      const status = days >= 7 && referralOnboardingComplete(rider) ? "Eligible" : "In Progress";
      qualifications.set(String(rider._id), { days, status });
      return {
        updateOne: {
          filter: { _id: rider._id, referralStatus: { $nin: ["Approved", "Rejected"] } },
          update: { $set: { referralQualifiedDays: days, referralStatus: status } },
        },
      };
    });
    if (operations.length) await Rider.bulkWrite(operations);
  }
  return riders.map((rider) => {
    if (!rider?.referredByRiderId) return { rider, days: 0, status: "None" };
    if (["Approved", "Rejected"].includes(String(rider.referralStatus))) {
      return { rider, days: Number(rider.referralQualifiedDays || 0), status: String(rider.referralStatus) };
    }
    const qualification = qualifications.get(String(rider._id));
    return {
      rider,
      days: qualification?.days ?? Number(rider.referralQualifiedDays || 0),
      status: qualification?.status ?? String(rider.referralStatus || "In Progress"),
    };
  });
}

export async function restoreReferralReservation(
  booking: any,
  session?: mongoose.ClientSession | null
): Promise<boolean> {
  const days = Number(booking?.referralRewardDaysApplied || 0);
  if (days <= 0 || booking.referralRewardReturned === true) return false;
  if (!session) {
    return runMongoTransaction((transaction) =>
      restoreReferralReservation(booking, transaction)
    );
  }
  const opts = sessionOpts(session);
  const guarded = await Booking.updateOne(
    { _id: booking._id, referralRewardReturned: { $ne: true } },
    { $set: { referralRewardReturned: true } },
    opts
  );
  if (!guarded.modifiedCount) return false;
  const rider = await Rider.findOneAndUpdate(
    { riderId: booking.riderId },
    { $inc: { referralFreeDaysBalance: days, referralFreeDaysRedeemed: -days } },
    { ...opts, new: true }
  );
  if (!rider) throw new Error("Referral reward could not be restored to the rider.");
  await ReferralRewardLedger.create(
    [{
      idempotencyKey: `restore:${booking.bookingId}`,
      riderId: booking.riderId,
      bookingId: booking.bookingId,
      type: "restore",
      days,
      note: "Rental cancelled before completion; reserved reward days returned.",
      actor: String(booking.cancelledBy || "System"),
    }],
    session ? { session } : undefined
  );
  booking.referralRewardReturned = true;
  return true;
}
