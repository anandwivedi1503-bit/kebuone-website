import mongoose from "mongoose";
import { NextResponse } from "next/server";

import {
  requireAdminDashboards,
} from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { findBookingRider, syncBookingRiderId } from "@/lib/findBookingRider";
import { connectDB } from "@/lib/mongodb";
import { isOtpExpired, otpMatches } from "@/lib/otp";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import Vehicle from "@/models/Vehicle";
import BatteryEvidence from "@/models/BatteryEvidence";
import BatteryTelemetry from "@/models/BatteryTelemetry";
import { queueDepositRefundIfEligible } from "@/lib/queueDepositRefund";
import { releaseSecurityDepositHoldOnce } from "@/lib/securityDepositHold";
import { isRentToOwnBooking } from "@/lib/rtoInstallmentCycle";
import { isPeriodicRental, periodicRentalReturnPatch } from "@/lib/rentalPaymentSchedule";
import { effectiveRideReturnAt, rideReturnTiming } from "@/lib/rideReturnTiming";
import {
  hubForbiddenResponse,
  staffCanAccessBooking,
} from "@/lib/staffHubScope";

async function rollback(session: mongoose.ClientSession | null) {
  if (!session) return;
  try {
    await session.abortTransaction();
  } catch {}
  await session.endSession();
}

export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;

  try {
    await connectDB();
    const gate = await requireAdminDashboards(...API_DASHBOARDS.yardRide);
    if (gate.error) return gate.error;

    const body = await req.json();
    const { bookingId, endHub, rideEndOTP, batteryPercentageAtReturn } = body;
    const staffClose = body.staffClose === true;
    const staffCloseReason = String(body.staffCloseReason || "").trim().slice(0, 400);
    const riderConfirmed = body.riderConfirmed === true;
    const returnVehicleStatus = String(body.returnVehicleStatus || "Available").trim();
    const returnVehicleStatusNote = String(body.returnVehicleStatusNote || "").trim().slice(0, 400);
    const observedReturnBattery = Number(batteryPercentageAtReturn);
    if (!endHub?.trim()) {
      return NextResponse.json(
        { success: false, message: "End Hub is required." },
        { status: 400 }
      );
    }

    if (!bookingId) {
      return NextResponse.json(
        { success: false, message: "Booking ID required." },
        { status: 400 }
      );
    }

    if (!staffClose && !rideEndOTP) {
      return NextResponse.json(
        { success: false, message: "Ride End OTP is required." },
        { status: 400 }
      );
    }
    if (staffClose && (!riderConfirmed || staffCloseReason.length < 5)) {
      return NextResponse.json(
        { success: false, message: "Confirm that the rider agreed to the return and enter a short close reason." },
        { status: 400 }
      );
    }
    if (!["Available", "Maintenance", "Damaged"].includes(returnVehicleStatus)) {
      return NextResponse.json({ success: false, message: "Choose Available, Maintenance, or Damaged for the scooter's yard status." }, { status: 400 });
    }
    if (returnVehicleStatus !== "Available" && returnVehicleStatusNote.length < 5) {
      return NextResponse.json({ success: false, message: "Add a short maintenance or damage note before closing this ride." }, { status: 400 });
    }

    if (
      batteryPercentageAtReturn === undefined ||
      batteryPercentageAtReturn === null ||
      String(batteryPercentageAtReturn).trim() === "" ||
      !Number.isFinite(observedReturnBattery) ||
      observedReturnBattery < 0 ||
      observedReturnBattery > 100
    ) {
      return NextResponse.json(
        { success: false, message: "Record the returned scooter's displayed battery percentage (0–100)." },
        { status: 400 }
      );
    }

    session = await mongoose.startSession();
    session.startTransaction();

    const booking = await Booking.findOne({ bookingId }).session(session);

    if (!booking) {
      await rollback(session);
      return NextResponse.json(
        { success: false, message: "Booking not found." },
        { status: 404 }
      );
    }

    if (!staffCanAccessBooking(gate.session, booking)) {
      await rollback(session);
      return hubForbiddenResponse();
    }

    if (isRentToOwnBooking(booking) && !booking.ownershipTransferred) {
      await rollback(session);
      return NextResponse.json(
        {
          success: false,
          message:
            "Rent to Own scooters stay with the rider. Do not take this bike back unless the contract is cancelled by admin.",
        },
        { status: 400 }
      );
    }

    if (isRentToOwnBooking(booking) && booking.ownershipTransferred) {
      await rollback(session);
      return NextResponse.json(
        {
          success: false,
          message:
            "Ownership has transferred. This scooter belongs to the rider — do not take it into the yard as a rental return.",
        },
        { status: 400 }
      );
    }

    if (Number(booking.pendingAmount || 0) > 0.009 && !isPeriodicRental(booking)) {
      await rollback(session);
      return NextResponse.json(
        {
          success: false,
          message: `Pay remaining ₹${Number(booking.pendingAmount).toFixed(2)} before ride end OTP can be used.`,
        },
        { status: 400 }
      );
    }

    if (!staffClose && !booking.rideEndOTP) {
      await rollback(session);
      return NextResponse.json(
        {
          success: false,
          message: "Ride end OTP is issued only after the rider swipes Ride end on Book EV.",
        },
        { status: 400 }
      );
    }

    if (!staffClose && isOtpExpired(booking.rideEndOTPExpiry)) {
      await rollback(session);
      return NextResponse.json(
        {
          success: false,
          message: "Ride end OTP has expired. Ask the rider to swipe Ride end again on Book EV.",
        },
        { status: 400 }
      );
    }

    if (!staffClose && booking.rideEndOTPVerified) {
      await rollback(session);
      return NextResponse.json(
        { success: false, message: "Ride End OTP already used." },
        { status: 400 }
      );
    }

    if (!staffClose && !otpMatches(booking.rideEndOTP, rideEndOTP)) {
      await rollback(session);
      return NextResponse.json(
        { success: false, message: "Invalid Ride End OTP." },
        { status: 400 }
      );
    }

    if (booking.rideStatus !== "In Ride") {
      await rollback(session);
      return NextResponse.json(
        { success: false, message: "Ride has not started." },
        { status: 400 }
      );
    }

    if (booking.actualRideEnd || booking.completedAt) {
      await rollback(session);
      return NextResponse.json(
        { success: false, message: "Ride has already been completed." },
        { status: 400 }
      );
    }

    const vehicle = await Vehicle.findOne({
      vehicleId: booking.vehicleId,
    }).session(session);

    if (!vehicle) {
      await rollback(session);
      return NextResponse.json(
        { success: false, message: "Vehicle not found." },
        { status: 404 }
      );
    }

    if (vehicle.vehicleStatus !== "In Ride") {
      await rollback(session);
      return NextResponse.json(
        { success: false, message: "Vehicle is not currently in ride." },
        { status: 400 }
      );
    }

    if (
      String(vehicle.currentBookingId || "").trim().toUpperCase() !==
      String(booking.bookingId || "").trim().toUpperCase()
    ) {
      await rollback(session);
      return NextResponse.json(
        { success: false, message: "Vehicle booking mismatch." },
        { status: 400 }
      );
    }

    if (vehicle.nexularDeviceId) {
      const lockConfirmedAt = vehicle.nexularLockUpdatedAt
        ? new Date(vehicle.nexularLockUpdatedAt).getTime()
        : 0;
      const lockAgeMs = Date.now() - lockConfirmedAt;
      const returnDeclaredAt = booking.riderReturnedAt
        ? new Date(booking.riderReturnedAt).getTime()
        : Number.POSITIVE_INFINITY;
      const lockReady = staffClose
        ? String(vehicle.lockStatus || "") === "Locked" && Number.isFinite(lockConfirmedAt) && lockAgeMs >= 0 && lockAgeMs <= 5 * 60 * 1000
        : String(vehicle.lockStatus || "") === "Locked" && Number.isFinite(lockConfirmedAt) && lockConfirmedAt >= returnDeclaredAt;
      if (!lockReady) {
        await rollback(session);
        session = null;
        return NextResponse.json(
          {
            success: false,
            message: staffClose
              ? "Remote-lock the Nexular scooter and wait for a fresh LOCKED confirmation (within five minutes) before staff closes its return."
              : "Remote-lock the Nexular scooter and wait for a live LOCKED confirmation before completing its return.",
          },
          { status: 409 }
        );
      }
    }

    const rider = await findBookingRider(booking, session);

    if (rider) {
      syncBookingRiderId(booking, rider);
      if (
        rider.currentBookingId &&
        rider.currentBookingId !== booking.bookingId
      ) {
        await rollback(session);
        return NextResponse.json(
          { success: false, message: "Rider booking mismatch." },
          { status: 400 }
        );
      }
    }

    const photoReturnEvidence = await BatteryEvidence.findOne({
      bookingId: String(booking.bookingId || "").toUpperCase(),
      stage: "YARD_RETURN",
      isDeleted: { $ne: true },
    }).sort({ capturedAt: -1 }).lean<{
      batteryPercentage?: number;
      batteryId?: string;
      recordedBy?: string;
    } | null>();
    const actualRideEnd = new Date();
    const returnPercentage = photoReturnEvidence
      ? Number(photoReturnEvidence.batteryPercentage)
      : observedReturnBattery;
    const batteryEndSnapshot = {
      percentage: Math.round(returnPercentage * 10) / 10,
      batteryId: String(photoReturnEvidence?.batteryId || vehicle.currentBatteryId || "").trim().toUpperCase(),
      source: photoReturnEvidence ? "RIDER_PHOTO" as const : "STAFF_INSPECTION" as const,
      recordedBy: String(photoReturnEvidence?.recordedBy || gate.session?.displayName || gate.session?.username || "Authorized yard staff").slice(0, 100),
      observedAt: actualRideEnd,
      capturedAt: actualRideEnd,
      fresh: true,
    };
    booking.batteryEndSnapshot = batteryEndSnapshot;
    const batteryStartSnapshot = booking.batteryStartSnapshot;
    if (
      batteryStartSnapshot?.fresh &&
      batteryEndSnapshot.fresh &&
      batteryStartSnapshot.batteryId &&
      batteryStartSnapshot.batteryId === batteryEndSnapshot.batteryId &&
      batteryStartSnapshot.percentage !== null &&
      batteryEndSnapshot.percentage !== null
    ) {
      booking.batteryDropPercentagePoints = Math.max(
        0,
        Math.round((batteryStartSnapshot.percentage - batteryEndSnapshot.percentage) * 10) / 10
      );
      const rideMinutes = booking.actualRideStart
        ? (actualRideEnd.getTime() - new Date(booking.actualRideStart).getTime()) / 60_000
        : Infinity;
      if (
        booking.batteryDropPercentagePoints >= 30 &&
        rideMinutes <= 15 &&
        !booking.batteryRapidDropAlerts?.some((alert: { batteryId?: string; observedAt?: Date | string }) =>
          String(alert.batteryId || "").toUpperCase() === batteryEndSnapshot.batteryId &&
          alert.observedAt &&
          Math.abs(new Date(alert.observedAt).getTime() - actualRideEnd.getTime()) <= 60_000
        )
      ) {
        booking.batteryRapidDropAlerts.push({
          batteryId: batteryEndSnapshot.batteryId,
          fromPercentage: batteryStartSnapshot.percentage,
          toPercentage: batteryEndSnapshot.percentage,
          dropPercentagePoints: booking.batteryDropPercentagePoints,
          windowMinutes: Math.round(rideMinutes * 10) / 10,
          observedAt: actualRideEnd,
          source: batteryEndSnapshot.source,
          packLinked: true,
          reviewStatus: "OPEN",
        } as never);
      }
    } else {
      booking.batteryDropPercentagePoints = null;
    }

    booking.actualRideEnd = actualRideEnd;
    const returnedAt = effectiveRideReturnAt(booking, actualRideEnd);
    Object.assign(booking, periodicRentalReturnPatch(booking, returnedAt));
    const returnTiming = rideReturnTiming(booking, returnedAt);
    booking.lateReturnMinutes = returnTiming.lateReturnMinutes;
    booking.lateReturnReviewRequired = returnTiming.lateReturnReviewRequired;
    booking.completedAt = actualRideEnd;
    if (booking.actualRideStart) {
      booking.totalRideMinutes = Math.round(
        (returnedAt.getTime() - new Date(booking.actualRideStart).getTime()) /
          60000
      );
    }
    booking.rideStatus = "Completed";
    booking.endHub = endHub || booking.startHub;
    booking.currentHub = endHub || booking.startHub;
    booking.rideEndOTPVerified = !staffClose;
    booking.rideEndOTPVerifiedAt = staffClose ? undefined : new Date();
    booking.rideEndCloseMethod = staffClose ? "STAFF_CONFIRMED" : "RIDER_OTP";
    booking.rideEndClosedBy = staffClose ? String(gate.session?.username || "yard staff").slice(0, 80) : "";
    booking.rideEndCloseReason = staffClose ? staffCloseReason : "";
    booking.rideEndRiderConfirmedAt = staffClose ? new Date() : undefined;
    booking.rideEndStaffClosedAt = staffClose ? new Date() : undefined;
    booking.rideEndVehicleStatus = returnVehicleStatus;
    booking.rideEndVehicleStatusNote = returnVehicleStatusNote;
    booking.rideEndOTP = "";
    booking.rideEndOTPExpiry = null;

    if (
      batteryEndSnapshot.fresh &&
      batteryEndSnapshot.batteryId &&
      ["IOT_DEVICE", "BATTERYSMART_API"].includes(batteryEndSnapshot.source)
    ) {
      try {
        const ingestKey = `${String(booking.vehicleId).toUpperCase()}:${String(booking.bookingId).toUpperCase()}:${batteryEndSnapshot.batteryId}:${new Date(batteryEndSnapshot.observedAt!).getTime()}`;
        await BatteryTelemetry.updateOne(
          { ingestKey },
          {
            $setOnInsert: {
              ingestKey,
              vehicleId: String(booking.vehicleId).toUpperCase(),
              batteryId: batteryEndSnapshot.batteryId,
              bookingId: String(booking.bookingId).toUpperCase(),
              riderId: String(booking.riderId || "").toUpperCase(),
              percentage: batteryEndSnapshot.percentage,
              source: batteryEndSnapshot.source,
              observedAt: batteryEndSnapshot.observedAt,
              receivedAt: actualRideEnd,
              expiresAt: new Date(actualRideEnd.getTime() + 30 * 24 * 60 * 60 * 1000),
            },
          },
          { upsert: true, session }
        );
      } catch (telemetryError) {
        console.error("BATTERY RETURN SNAPSHOT HISTORY SKIPPED:", telemetryError);
      }
    }

    await Vehicle.findOneAndUpdate(
      { vehicleId: booking.vehicleId },
      {
        // Ride-end handover releases the scooter back to the yard inventory.
        // Yard staff can explicitly hold it as Damaged or Maintenance after
        // inspection; battery percentage alone must not strand it as Low Battery.
        vehicleStatus: returnVehicleStatus,
        currentHub: endHub || booking.startHub,
        currentBookingId: "",
        currentRiderId: "",
        assignedRider: "",
        lockStatus: "Locked",
        batteryPercentage: observedReturnBattery,
        batteryReadingAt: actualRideEnd,
        batteryReadingSource: "STAFF_INSPECTION",
        rideEndedAt: new Date(),
      },
      { session }
    );

    if (rider) {
      await Rider.findOneAndUpdate(
        { _id: rider._id },
        {
          activeRide: false,
          currentBookingId: "",
          currentTripId: "",
          lastRideCompletedAt: new Date(),
        },
        { session }
      );
    }

    if (Number(booking.pendingAmount || 0) <= 0.009) {
      await releaseSecurityDepositHoldOnce(booking, session, "Ride completed");
    }

    await queueDepositRefundIfEligible(booking, session);

    await booking.save({ session });
    await session.commitTransaction();
    session.endSession();

    const pending = Number(booking.pendingAmount || 0);
    return NextResponse.json({
      success: true,
      rideCompleted: true,
      message: staffClose
        ? `Staff-confirmed scooter return recorded. The ride is closed; the scooter is marked ${returnVehicleStatus}.`
        : `Scooter received. The ride is closed; the scooter is marked ${returnVehicleStatus}. Thank you for riding with EVUDDY — we hope to see you again soon.`,
      pendingAmount: pending,
      paymentStatus: booking.paymentStatus,
      expectedReturnAt: returnTiming.expectedReturnAt,
      lateReturnMinutes: returnTiming.lateReturnMinutes,
      lateReturnReviewRequired: returnTiming.lateReturnReviewRequired,
      lateReturnMessage: returnTiming.lateReturnReviewRequired
        ? "Return was after the expected time and is queued for staff review. No late fee was automatically added."
        : "Return was within the recorded plan duration.",
      data: booking,
    });
  } catch (error) {
    console.error(error);
    await rollback(session);
    return NextResponse.json(
      { success: false, message: "Unable to complete ride." },
      { status: 500 }
    );
  }
}
