import mongoose from "mongoose";
import { NextResponse } from "next/server";

import {
  requireAdminDashboards,
} from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { findBookingRider, syncBookingRiderId } from "@/lib/findBookingRider";
import { connectDB } from "@/lib/mongodb";
import {
  hubForbiddenResponse,
  staffCanAccessBooking,
} from "@/lib/staffHubScope";
import { isOtpExpired, otpMatches } from "@/lib/otp";
import {
  hasPickupPaymentMinimum,
  pickupPaymentThreshold,
} from "@/lib/pickupPaymentRule";
import { isRentToOwnBooking } from "@/lib/rtoInstallmentCycle";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import Vehicle from "@/models/Vehicle";

function clean(value: unknown) {
  return String(value || "").trim();
}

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
    const gate = await requireAdminDashboards(...API_DASHBOARDS.yardRide);
    if (gate.error) return gate.error;

    await connectDB();

    const { bookingId, pickupOTP, identityConfirmed, handoverBatteryPercentage } = await req.json();
    const normalizedBookingId = clean(bookingId).toUpperCase();
    const normalizedPickupOTP = clean(pickupOTP);
    const observedBatteryPercentage = Number(handoverBatteryPercentage);

    if (identityConfirmed !== true) {
      return NextResponse.json(
        {
          success: false,
          message: "Before handover, confirm the person present matches the rider's approved KYC photo and registered name.",
        },
        { status: 400 }
      );
    }

    if (!normalizedBookingId) {
      return NextResponse.json(
        {
          success: false,
          message: "Booking ID required.",
        },
        { status: 400 }
      );
    }

    if (!normalizedPickupOTP) {
      return NextResponse.json(
        {
          success: false,
          message: "Pickup OTP is required.",
        },
        { status: 400 }
      );
    }

    if (
      handoverBatteryPercentage === undefined ||
      handoverBatteryPercentage === null ||
      String(handoverBatteryPercentage).trim() === "" ||
      !Number.isFinite(observedBatteryPercentage) ||
      observedBatteryPercentage < 0 ||
      observedBatteryPercentage > 100
    ) {
      return NextResponse.json(
        { success: false, message: "Record the scooter's displayed battery percentage at handover (0–100)." },
        { status: 400 }
      );
    }

    session = await mongoose.startSession();
    session.startTransaction();

    const booking = await Booking.findOne({
      bookingId: normalizedBookingId,
      $or: [
        { isDeleted: false },
        { isDeleted: { $exists: false } },
      ],
    }).session(session);

    if (!booking) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          message: "Booking not found.",
        },
        { status: 404 }
      );
    }

    if (!staffCanAccessBooking(gate.session, booking)) {
      await rollback(session);
      session = null;
      return hubForbiddenResponse();
    }

    const paymentRider = await findBookingRider(booking, session);
    const pickupPaymentBooking = {
      ...booking.toObject(),
      userPhone: booking.userPhone || paymentRider?.phone,
    };
    const pickupThreshold = pickupPaymentThreshold(pickupPaymentBooking);
    if (!hasPickupPaymentMinimum(pickupPaymentBooking)) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          message: isRentToOwnBooking(booking)
            ? `Pay today's full amount (₹${pickupThreshold.toFixed(2)}) before pickup.`
            : `Pay at least ₹${pickupThreshold.toFixed(2)} before pickup.`,
        },
        { status: 400 }
      );
    }

    if (booking.pickupOTPVerified) {
      await rollback(session);
      session = null;

      return NextResponse.json({
        success: true,
        alreadyVerified: true,
        message:
          booking.rideStatus === "In Ride"
            ? "Pickup already confirmed. Ride is in progress."
            : "Pickup OTP already confirmed. Waiting for the rider to swipe Ride started.",
        pendingAmount: Number(booking.pendingAmount || 0),
        data: booking,
      });
    }

    if (!otpMatches(booking.pickupOTP, normalizedPickupOTP)) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          message: "Invalid Pickup OTP.",
        },
        { status: 400 }
      );
    }

    if (isOtpExpired(booking.pickupOTPExpiry)) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          message: "Pickup OTP has expired. Generate a new OTP.",
        },
        { status: 400 }
      );
    }

    if (booking.rideStatus !== "Ready For Pickup") {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          message: "Booking is not ready for pickup.",
        },
        { status: 400 }
      );
    }

    const vehicle = await Vehicle.findOne({
      vehicleId: booking.vehicleId,
    }).session(session);

    if (!vehicle) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          message: "Vehicle not found.",
        },
        { status: 404 }
      );
    }

    if (
      !["Ready For Pickup", "Booked"].includes(
        String(vehicle.vehicleStatus || "")
      )
    ) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          message: "Vehicle is not ready for pickup.",
        },
        { status: 400 }
      );
    }

    if (
      String(vehicle.currentBookingId || "").trim().toUpperCase() !==
      String(booking.bookingId || "").trim().toUpperCase()
    ) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          message: "Vehicle booking mismatch.",
        },
        { status: 400 }
      );
    }

    const rider = await findBookingRider(booking, session);
    const riderId = String(rider?.riderId || booking.riderId || "").trim();

    if (rider) {
      const riderBookingId = String(rider.currentBookingId || "").trim();
      if (riderBookingId && riderBookingId !== booking.bookingId) {
        await rollback(session);
        session = null;

        return NextResponse.json(
          {
            success: false,
            message: rider.activeRide
              ? "Rider already has an active ride."
              : "Rider booking mismatch.",
          },
          { status: 400 }
        );
      }

      syncBookingRiderId(booking, rider);
    }

    const pending = Number(booking.pendingAmount || 0);
    const handoverAt = new Date();
    const handoverBatterySnapshot = {
      percentage: Math.round(observedBatteryPercentage * 10) / 10,
      batteryId: String(vehicle.currentBatteryId || "").trim().toUpperCase(),
      source: "STAFF_INSPECTION" as const,
      recordedBy: String(gate.session?.displayName || gate.session?.username || "Authorized yard staff").slice(0, 100),
      observedAt: handoverAt,
      capturedAt: handoverAt,
      fresh: true,
    };

    booking.pickupOTPVerified = true;
    booking.pickupOTPVerifiedAt = handoverAt;
    booking.handoverIdentityVerifiedAt = handoverAt;
    booking.handoverIdentityVerifiedBy =
      gate.session?.displayName ||
      gate.session?.username ||
      "Authorized yard staff";
    booking.batteryStartSnapshot = handoverBatterySnapshot;
    booking.pickupOTP = "";
    booking.pickupOTPExpiry = null;
    booking.rideStatus = "Ready For Pickup";

    const vehicleHandoverUpdate: Record<string, unknown> = {
      vehicleStatus: "Ready For Pickup",
      assignedRider: riderId,
      currentBookingId: booking.bookingId,
      currentRiderId: riderId,
      batteryPercentage: observedBatteryPercentage,
      batteryReadingAt: handoverAt,
      batteryReadingSource: "STAFF_INSPECTION",
    };
    // Do not mark a Nexular-controlled scooter unlocked until the device confirms it.
    if (!vehicle.nexularDeviceId) vehicleHandoverUpdate.lockStatus = "Unlocked";
    await Vehicle.updateOne(
      {
        vehicleId: booking.vehicleId,
      },
      {
        $set: vehicleHandoverUpdate,
      },
      {
        session,
      }
    );

    if (rider) {
      await Rider.updateOne(
        {
          _id: rider._id,
        },
        {
          $set: {
            currentBookingId: booking.bookingId,
          },
        },
        {
          session,
        }
      );
    }

    await booking.save({
      session,
    });

    await session.commitTransaction();
    await session.endSession();
    session = null;

    return NextResponse.json({
      success: true,
      message:
        vehicle.nexularDeviceId
          ? "Pickup OTP confirmed. Remotely unlock the Nexular scooter and wait for a live UNLOCKED confirmation before the rider starts the ride."
          : "Pickup OTP confirmed. Handover marked ready. The yard must physically unlock the scooter before the rider starts the ride.",
      pendingAmount: pending,
      batteryStartSnapshot: handoverBatterySnapshot,
      nexularDeviceLinked: Boolean(vehicle.nexularDeviceId),
      data: booking,
    });
  } catch (error) {
    console.error("START RIDE ERROR:", error);

    if (session) {
      await rollback(session);
      session = null;
    }

    return NextResponse.json(
      {
        success: false,
        message: "Unable to start ride.",
      },
      { status: 500 }
    );
  }
}
