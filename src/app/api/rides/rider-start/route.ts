import { NextResponse } from "next/server";

import { connectDB } from "@/lib/mongodb";
import { syncBookingRiderId } from "@/lib/findBookingRider";
import { getOwnedActiveBooking } from "@/lib/ownedActiveBooking";
import {
  hasPickupPaymentMinimum,
  pickupPaymentThreshold,
} from "@/lib/pickupPaymentRule";
import { isRentToOwnBooking } from "@/lib/rtoInstallmentCycle";
import { rentalEndAtStart } from "@/lib/rentalSchedule";
import { writeAudit } from "@/lib/writeAudit";
import Rider from "@/models/Rider";
import Vehicle from "@/models/Vehicle";
import BatteryTelemetry from "@/models/BatteryTelemetry";
import { captureBatteryRideSnapshot } from "@/lib/batteryRideSnapshot";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    await connectDB();
    const requestBody = await req.json().catch(() => ({}));
    if (requestBody?.riderCustodyConfirmed !== true) {
      return NextResponse.json(
        {
          success: false,
          message: "Confirm that you are the approved rider and will not hand the scooter to another person before starting.",
        },
        { status: 400 }
      );
    }
    const owned = await getOwnedActiveBooking(req);
    if (!owned.ok) {
      return NextResponse.json(
        { success: false, message: owned.message },
        { status: owned.status }
      );
    }

    const { booking, rider } = owned;
    syncBookingRiderId(booking, rider);

    if (booking.rideStatus === "In Ride" && booking.actualRideStart) {
      return NextResponse.json({
        success: true,
        alreadyStarted: true,
        message: "Ride is already in progress.",
        rideStatus: booking.rideStatus,
        data: booking,
      });
    }

    const pickupPaymentBooking = {
      ...booking.toObject(),
      userPhone: booking.userPhone || rider.phone,
    };
    const pickupThreshold = pickupPaymentThreshold(pickupPaymentBooking);
    if (!hasPickupPaymentMinimum(pickupPaymentBooking)) {
      return NextResponse.json(
        {
          success: false,
          message: isRentToOwnBooking(booking)
            ? `Pay today's full amount (₹${pickupThreshold.toFixed(2)}) before starting.`
            : `Pay at least ₹${pickupThreshold.toFixed(2)} before starting.`,
        },
        { status: 400 }
      );
    }

    if (!booking.pickupOTPVerified) {
      return NextResponse.json(
        {
          success: false,
          message: "The yard must enter your pickup OTP before you can start the ride.",
        },
        { status: 400 }
      );
    }

    if (!booking.handoverIdentityVerifiedAt) {
      return NextResponse.json(
        {
          success: false,
          message: "The yard must verify the present rider against the approved KYC before starting the ride.",
        },
        { status: 409 }
      );
    }

    const assignedVehicle = (await Vehicle.findOne({ vehicleId: booking.vehicleId })
      .select("vehicleId currentBookingId nexularDeviceId lockStatus nexularLockUpdatedAt batteryPercentage batteryReadingAt batteryReadingSource currentBatteryId")
      .lean()) as {
        currentBookingId?: string;
        nexularDeviceId?: string;
        lockStatus?: string;
        nexularLockUpdatedAt?: Date | string;
        batteryPercentage?: number | null;
        batteryReadingAt?: Date | string;
        batteryReadingSource?: string;
        currentBatteryId?: string;
      } | null;
    if (assignedVehicle?.nexularDeviceId) {
      if (String(assignedVehicle.currentBookingId || "") !== String(booking.bookingId || "")) {
        return NextResponse.json(
          { success: false, message: "The Nexular scooter is not assigned to this booking." },
          { status: 409 }
        );
      }
      const lockConfirmedAt = assignedVehicle.nexularLockUpdatedAt
        ? new Date(assignedVehicle.nexularLockUpdatedAt).getTime()
        : 0;
      const pickupVerifiedAt = booking.pickupOTPVerifiedAt
        ? new Date(booking.pickupOTPVerifiedAt).getTime()
        : Number.POSITIVE_INFINITY;
      if (
        String(assignedVehicle.lockStatus || "") !== "Unlocked" ||
        !Number.isFinite(lockConfirmedAt) ||
        lockConfirmedAt < pickupVerifiedAt
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "The yard must remotely unlock the Nexular scooter and wait for a live UNLOCKED confirmation before the ride starts.",
          },
          { status: 409 }
        );
      }
    }

    if (booking.rideStatus !== "Ready For Pickup") {
      return NextResponse.json(
        {
          success: false,
          message: "Booking is not ready for the rider to start.",
        },
        { status: 400 }
      );
    }

    const actualRideStart = booking.actualRideStart || new Date();
    const recordedHandover = booking.batteryStartSnapshot as {
      percentage?: number | null;
      batteryId?: string;
      source?: string;
      observedAt?: Date | string;
      capturedAt?: Date | string;
      fresh?: boolean;
    } | undefined;
    const handoverCapturedAt = recordedHandover?.capturedAt
      ? new Date(recordedHandover.capturedAt).getTime()
      : 0;
    const handoverAgeMs = actualRideStart.getTime() - handoverCapturedAt;
    const batteryStartSnapshot =
      recordedHandover?.fresh &&
      Number.isFinite(Number(recordedHandover.percentage)) &&
      handoverAgeMs >= 0 &&
      handoverAgeMs <= 5 * 60 * 1000
        ? recordedHandover
        : captureBatteryRideSnapshot(assignedVehicle, actualRideStart);
    const rentalEndDate = rentalEndAtStart(
      actualRideStart,
      String(booking.rentalMode || ""),
      Number(booking.rentalHours || 1),
      Number(booking.rentToOwnMonths || 20),
      Number(booking.rentalUnits || booking.rentalHours || 1)
    );
    if (!rentalEndDate) {
      return NextResponse.json(
        { success: false, message: "This booking has an unsupported rental plan." },
        { status: 400 }
      );
    }

    booking.rideStatus = "In Ride";
    booking.actualRideStart = actualRideStart;
    booking.riderCustodyConfirmedAt = actualRideStart;
    booking.riderCustodyConfirmedBy = String(rider.riderId || booking.riderId || "");
    booking.batteryStartSnapshot = batteryStartSnapshot;
    booking.rentalStartDate = actualRideStart;
    booking.rentalEndDate = rentalEndDate;
    booking.expectedReturnDate = rentalEndDate;
    await booking.save();

    if (
      batteryStartSnapshot.fresh &&
      batteryStartSnapshot.batteryId &&
      (batteryStartSnapshot.source === "IOT_DEVICE" || batteryStartSnapshot.source === "BATTERYSMART_API")
    ) {
      try {
        const ingestKey = `${String(booking.vehicleId).toUpperCase()}:${String(booking.bookingId).toUpperCase()}:${batteryStartSnapshot.batteryId}:${new Date(batteryStartSnapshot.observedAt!).getTime()}`;
        await BatteryTelemetry.updateOne(
          { ingestKey },
          {
            $setOnInsert: {
              ingestKey,
              vehicleId: String(booking.vehicleId).toUpperCase(),
              batteryId: batteryStartSnapshot.batteryId,
              bookingId: String(booking.bookingId).toUpperCase(),
              riderId: String(rider.riderId || booking.riderId || "").toUpperCase(),
              percentage: batteryStartSnapshot.percentage,
              source: batteryStartSnapshot.source,
              observedAt: batteryStartSnapshot.observedAt,
              receivedAt: actualRideStart,
              expiresAt: new Date(actualRideStart.getTime() + 30 * 24 * 60 * 60 * 1000),
            },
          },
          { upsert: true }
        );
      } catch (telemetryError) {
        console.error("BATTERY START SNAPSHOT HISTORY SKIPPED:", telemetryError);
      }
    }

    const vehicleStartUpdate: Record<string, unknown> = {
      vehicleStatus: "In Ride",
      assignedRider: booking.riderId,
      currentBookingId: booking.bookingId,
      currentRiderId: booking.riderId,
      rideStartedAt: actualRideStart,
    };
    if (!assignedVehicle?.nexularDeviceId) vehicleStartUpdate.lockStatus = "Unlocked";
    await Vehicle.updateOne(
      { vehicleId: booking.vehicleId },
      {
        $set: vehicleStartUpdate,
      }
    );

    await Rider.updateOne(
      { riderId: rider.riderId },
      {
        $set: {
          activeRide: true,
          currentBookingId: booking.bookingId,
        },
      }
    );

    void writeAudit({
      actor: "Rider",
      action: "RIDER_SWIPE_START",
      entity: "Booking",
      entityId: booking.bookingId,
      riderId: rider.riderId,
      bookingId: booking.bookingId,
      detail: "Rider swiped Ride started after yard pickup OTP.",
    });

    return NextResponse.json({
      success: true,
      message: "Ride started. You confirmed you are the authorized rider. Pay any remaining amount before you return.",
      rideStatus: booking.rideStatus,
      actualRideStart: booking.actualRideStart,
      batteryStartSnapshot: booking.batteryStartSnapshot,
      data: booking,
    });
  } catch (error) {
    console.error("RIDER START RIDE ERROR:", error);
    return NextResponse.json(
      { success: false, message: "Unable to start the ride." },
      { status: 500 }
    );
  }
}
