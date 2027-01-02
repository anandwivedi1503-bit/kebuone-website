import { randomUUID } from "node:crypto";
import type mongoose from "mongoose";

import { recordJobHeartbeat } from "@/lib/jobHeartbeat";
import {
  CASH_AT_YARD_RESERVE_TTL_MS,
  UNPAID_RESERVE_TTL_MS,
} from "@/lib/bookingReserveTimeout";
import {
  abortOptionalTransaction,
  commitOptionalTransaction,
  isMongoTransactionUnsupported,
  sessionOpts,
  startOptionalTransaction,
} from "@/lib/mongoTransaction";
import { openDueRtoInstallment } from "@/lib/rtoInstallmentCycle";
import { queueCancellationRefundIfPaid } from "@/lib/queueCancellationRefund";
import { restoreReferralReservation } from "@/lib/referrals";
import { NOT_DELETED_FILTER } from "@/lib/notDeleted";
import Booking from "@/models/Booking";
import JobLock from "@/models/JobLock";
import Rider from "@/models/Rider";
import Vehicle from "@/models/Vehicle";

const ABANDONED_PARTIAL_TTL_MS = 24 * 60 * 60 * 1000;
const STALLED_PICKUP_TTL_MS = 2 * 60 * 60 * 1000;
const HELD_PRE_RIDE = ["Booked", "Reserved", "Payment Pending", "Ready For Pickup"];

type ReleaseOutcome = "released" | "missing" | "requires_transaction";

type HeldBookingSnapshot = {
  bookingId: string;
  riderId?: unknown;
  vehicleId: string;
  receivedAmount?: unknown;
  pickupOTPVerified?: boolean;
};

async function releaseHeldBooking(
  bookingId: string,
  stalledCutoff: Date,
  unpaidCutoff: Date,
  cashAtYardCutoff: Date,
  session: mongoose.ClientSession | null
): Promise<ReleaseOutcome> {
  const heldFilter = {
    bookingId,
    rideStatus: { $in: HELD_PRE_RIDE },
    ...NOT_DELETED_FILTER,
    $or: [
      { pickupOTPVerified: { $ne: true } },
      {
        pickupOTPVerified: true,
        rideStatus: "Ready For Pickup",
        pickupOTPVerifiedAt: { $lte: stalledCutoff },
      },
    ],
  };
  const rawBooking = await Booking.collection.findOne<HeldBookingSnapshot>(
    heldFilter,
    session ? { session } : undefined
  );

  if (!rawBooking) return "missing";

  const hadPayment = Number(rawBooking.receivedAmount || 0) > 0.009;
  // A refund must stay atomic with the cancellation. Never fall back to
  // sequential writes for a paid/part-paid booking on standalone MongoDB.
  if (hadPayment && !session) return "requires_transaction";

  const vehicleQuery = Vehicle.findOne({ vehicleId: rawBooking.vehicleId });
  const vehicle = session ? await vehicleQuery.session(session) : await vehicleQuery;

  if (hadPayment) {
    // Keep the validated Mongoose save and its transaction for any booking
    // that needs a refund.
    const bookingQuery = Booking.findOne(heldFilter);
    const booking = session ? await bookingQuery.session(session) : await bookingQuery;
    if (!booking) return "missing";

    booking.rideStatus = "Cancelled";
    booking.cancelledBy = "System";
    booking.cancellationReason = booking.pickupOTPVerified
      ? "Pickup confirmed but the ride was not started"
      : "Abandoned partial payment expired";
    booking.pickupOTP = "";
    booking.pickupOTPExpiry = null;
    booking.updatedBy = "System";
    await booking.save(sessionOpts(session));
    await restoreReferralReservation(booking, session);
    await queueCancellationRefundIfPaid(booking, session);
  } else {
    // Old unpaid reservations can predate required schema fields or contain
    // legacy values that no longer cast (for example an invalid userId). Use
    // a guarded collection update so those records can be cancelled without
    // hydrating/saving unrelated malformed fields. Paid bookings never use
    // this path, and the record is retained for the audit trail.
    const now = new Date();
    const updateResult = await Booking.collection.updateOne(
      {
        ...heldFilter,
        paymentStatus: "Pending",
        $and: [
          { $or: [{ receivedAmount: { $lte: 0 } }, { receivedAmount: { $exists: false } }] },
          {
            $or: [
              {
                createdAt: { $lte: unpaidCutoff },
                pickupOTPVerified: { $ne: true },
                $or: [
                  { cashAtYardRequestedAt: { $exists: false } },
                  { cashAtYardRequestedAt: null },
                ],
              },
              {
                cashAtYardRequestedAt: { $lte: cashAtYardCutoff },
                pickupOTPVerified: { $ne: true },
              },
              {
                rideStatus: "Ready For Pickup",
                pickupOTPVerified: true,
                pickupOTPVerifiedAt: { $lte: stalledCutoff },
              },
            ],
          },
        ],
      },
      {
        $set: {
          rideStatus: "Cancelled",
          cancelledBy: "System",
          cancellationReason: rawBooking.pickupOTPVerified
            ? "Pickup confirmed but the ride was not started"
            : "Unpaid reservation expired",
          pickupOTP: "",
          pickupOTPExpiry: null,
          updatedBy: "System",
          updatedAt: now,
        },
        $inc: { __v: 1 },
      },
      session ? { session } : undefined
    );

    if (updateResult.modifiedCount !== 1) return "missing";
  }

  // The booking is cancelled first on standalone MongoDB. This can leave a
  // scooter temporarily unavailable if cleanup fails, but cannot expose it
  // for a second reservation while an active booking still exists.
  if (vehicle && vehicle.currentBookingId === rawBooking.bookingId) {
    await Vehicle.updateOne(
      { vehicleId: rawBooking.vehicleId, currentBookingId: rawBooking.bookingId },
      {
        $set: {
          // The vehicle was available before this unpaid reservation. Missing
          // telemetry must not strand it in Low Battery after release.
          vehicleStatus: "Available",
          assignedRider: "",
          currentBookingId: "",
          currentRiderId: "",
          lockStatus: "Locked",
        },
      },
      sessionOpts(session)
    );
  }

  if (typeof rawBooking.riderId === "string" && rawBooking.riderId.trim()) {
    await Rider.updateOne(
      {
        riderId: rawBooking.riderId,
        currentBookingId: rawBooking.bookingId,
      },
      {
        $set: {
          activeRide: false,
          currentBookingId: "",
          currentTripId: "",
          updatedBy: "System",
        },
      },
      sessionOpts(session)
    );
  }

  return "released";
}

export async function releaseUnpaidBookings(limit = 50) {
  const unpaidCutoff = new Date(Date.now() - UNPAID_RESERVE_TTL_MS);
  const cashAtYardCutoff = new Date(Date.now() - CASH_AT_YARD_RESERVE_TTL_MS);
  const partialCutoff = new Date(Date.now() - ABANDONED_PARTIAL_TTL_MS);

  const stalledCutoff = new Date(Date.now() - STALLED_PICKUP_TTL_MS);
  const stalledPickup = await Booking.find({
    $and: [
      NOT_DELETED_FILTER,
      {
        rideStatus: "Ready For Pickup",
        pickupOTPVerified: true,
        pickupOTPVerifiedAt: { $lte: stalledCutoff },
        $or: [{ actualRideStart: null }, { actualRideStart: { $exists: false } }],
      },
    ],
  })
    .sort({ pickupOTPVerifiedAt: 1 })
    .limit(limit)
    .select("bookingId riderId vehicleId")
    .lean();

  const stale = await Booking.find({
    ...NOT_DELETED_FILTER,
    rideStatus: { $in: HELD_PRE_RIDE },
    pickupOTPVerified: { $ne: true },
    $or: [
      {
        paymentStatus: "Pending",
        createdAt: { $lte: unpaidCutoff },
        $and: [
          {
            $or: [
              { receivedAmount: { $lte: 0 } },
              { receivedAmount: { $exists: false } },
            ],
          },
          {
            $or: [
              { cashAtYardRequestedAt: { $exists: false } },
              { cashAtYardRequestedAt: null },
            ],
          },
        ],
      },
      {
        paymentStatus: "Pending",
        cashAtYardRequestedAt: { $lte: cashAtYardCutoff },
        $or: [
          { receivedAmount: { $lte: 0 } },
          { receivedAmount: { $exists: false } },
        ],
      },
      {
        receivedAmount: { $gt: 0 },
        pendingAmount: { $gt: 0.009 },
        createdAt: { $lte: partialCutoff },
      },
    ],
  })
    .sort({ createdAt: 1 })
    .limit(limit)
    .select("bookingId riderId vehicleId")
    .lean();

  let released = 0;
  let failed = 0;

  for (const row of [...stalledPickup, ...stale]) {
    const session = await startOptionalTransaction();

    try {
      const outcome = await releaseHeldBooking(
        row.bookingId,
        stalledCutoff,
        unpaidCutoff,
        cashAtYardCutoff,
        session
      );
      if (outcome === "missing") {
        await abortOptionalTransaction(session);
        continue;
      }
      if (outcome === "requires_transaction") {
        await abortOptionalTransaction(session);
        failed += 1;
        console.error(
          "RELEASE PAID BOOKING REQUIRES REPLICA SET TRANSACTION:",
          row.bookingId
        );
        continue;
      }

      await commitOptionalTransaction(session);
      released += 1;
    } catch (error) {
      await abortOptionalTransaction(session);
      if (isMongoTransactionUnsupported(error)) {
        console.error("RELEASE UNPAID BOOKING STANDALONE FALLBACK:", row.bookingId);
        try {
          const outcome = await releaseHeldBooking(row.bookingId, stalledCutoff, unpaidCutoff, cashAtYardCutoff, null);
          if (outcome === "released") released += 1;
          if (outcome === "requires_transaction") {
            failed += 1;
            console.error(
              "RELEASE PAID BOOKING REQUIRES REPLICA SET TRANSACTION:",
              row.bookingId
            );
          }
          continue;
        } catch (fallbackError) {
          failed += 1;
          console.error("RELEASE UNPAID BOOKING FALLBACK ERROR:", row.bookingId, fallbackError);
          continue;
        }
      }
      failed += 1;
      console.error("RELEASE UNPAID BOOKING ERROR:", row.bookingId, error);
    }
  }

  return { scanned: stale.length + stalledPickup.length, released, failed };
}

export async function openDueRtoDays(limit = 80) {
  const due = await Booking.find({
    ...NOT_DELETED_FILTER,
    rentalMode: "Rent To Own",
    ownershipTransferred: { $ne: true },
    remainingRentToOwnDays: { $gt: 0 },
    $or: [
      { pendingAmount: { $lte: 0.009 } },
      { pendingAmount: { $exists: false } },
    ],
  })
    .sort({ rtoNextInstallmentAt: 1 })
    .limit(limit);

  let opened = 0;
  for (const booking of due) {
    const before = Number(booking.pendingAmount || 0);
    await openDueRtoInstallment(booking);
    if (Number(booking.pendingAmount || 0) > before + 0.009) opened += 1;
  }
  return { scanned: due.length, opened };
}

const UNPAID_SWEEP_LOCK_ID = "unpaidSweep";
const UNPAID_SWEEP_LEASE_MS = 2 * 60 * 1000;
const UNPAID_SWEEP_RENEW_MS = 30 * 1000;
let lastSweepAttempt = 0;

async function acquireUnpaidSweepLease(ownerToken: string) {
  const now = new Date();
  try {
    const lease = await JobLock.findOneAndUpdate(
      {
        _id: UNPAID_SWEEP_LOCK_ID,
        $or: [
          { leaseUntil: { $lte: now } },
          { leaseUntil: { $exists: false } },
        ],
      },
      {
        $set: {
          ownerToken,
          leaseUntil: new Date(now.getTime() + UNPAID_SWEEP_LEASE_MS),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    const leaseOwner = Array.isArray(lease)
      ? undefined
      : (lease as unknown as { ownerToken?: string } | null)?.ownerToken;
    return leaseOwner === ownerToken;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      Number((error as { code?: number }).code) === 11000
    ) {
      return false;
    }
    throw error;
  }
}

export async function runUnpaidBookingSweep(source = "cron") {
  const ownerToken = randomUUID();
  if (!(await acquireUnpaidSweepLease(ownerToken))) {
    return { skipped: true as const, reason: "already_running" };
  }

  const renewLease = () => {
    void JobLock.updateOne(
      { _id: UNPAID_SWEEP_LOCK_ID, ownerToken },
      {
        $set: {
          leaseUntil: new Date(Date.now() + UNPAID_SWEEP_LEASE_MS),
        },
      }
    ).catch((error) => {
      console.error("UNPAID SWEEP LEASE RENEWAL ERROR:", error);
    });
  };
  const renewalTimer = setInterval(renewLease, UNPAID_SWEEP_RENEW_MS);
  renewalTimer.unref?.();

  try {
    const [unpaid, rto] = await Promise.all([
      releaseUnpaidBookings(100),
      openDueRtoDays(80),
    ]);
    await recordJobHeartbeat("unpaidSweep", { unpaid, rto, source }, unpaid.failed === 0);
    return { skipped: false as const, unpaid, rto };
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error);
    await recordJobHeartbeat("unpaidSweep", { error: message, source }, false);
    throw error;
  } finally {
    clearInterval(renewalTimer);
    await JobLock.deleteOne({ _id: UNPAID_SWEEP_LOCK_ID, ownerToken }).catch(
      (error) => console.error("UNPAID SWEEP LEASE RELEASE ERROR:", error)
    );
  }
}

export async function maybeSweepUnpaidBookings() {
  const now = Date.now();
  if (now - lastSweepAttempt < 15 * 1000) return null;
  lastSweepAttempt = now;
  try {
    return await runUnpaidBookingSweep("request");
  } catch (error) {
    console.error("UNPAID BOOKING SWEEP ERROR:", error);
    const message = String(error instanceof Error ? error.message : error);
    const { notifyOpsAlert } = await import("@/lib/notify/opsAlert");
    void notifyOpsAlert("Unpaid sweep failed", message);
    return null;
  }
}
