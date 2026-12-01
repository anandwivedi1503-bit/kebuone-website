import { NextResponse } from "next/server";

import { API_DASHBOARDS } from "@/lib/adminCan";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { isOtpExpired, otpMatches } from "@/lib/otp";
import {
  fetchNexularCurrent,
  fetchNexularDeviceRequestStatus,
  NexularRequestError,
  parseNexularDate,
  requestNexularLock,
} from "@/lib/nexular";
import {
  applyHubScope,
  hubForbiddenResponse,
  resolveHubScope,
  staffCanAccessBooking,
} from "@/lib/staffHubScope";
import Booking from "@/models/Booking";
import Vehicle from "@/models/Vehicle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FAILED_REQUEST_STATUSES = new Set([
  "FAILED_DEVICE_REJECT",
  "FAILED_MAX_RETRIES_EXCEEDED",
  "FAILED_BAD_REQUEST",
  "FAILED_BAD_RESPONSE",
  "CANCELLED",
  "EXPIRED",
  "UNKNOWN",
]);

type ActiveBookingRecord = {
  bookingId?: string;
  vehicleId?: string;
  currentHub?: string;
  startHub?: string;
  rideStatus?: string;
  riderReturnedAt?: Date;
  pendingAmount?: number;
  rideEndOTP?: string;
  rideEndOTPExpiry?: Date;
  pickupOTPVerified?: boolean;
};

function responseError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

export async function POST(req: Request) {
  try {
    const gate = await requireAdminDashboards(
      ...API_DASHBOARDS.iot,
      ...API_DASHBOARDS.yardRide
    );
    if (gate.error) return gate.error;
    await connectDB();

    const body = await req.json();
    const vehicleId = String(body.vehicleId || "").trim().toUpperCase().slice(0, 80);
    const bookingId = String(body.bookingId || "").trim().toUpperCase().slice(0, 80);
    const rideEndOTP = String(body.rideEndOTP || "").trim();
    const requestId = String(body.requestId || "").trim().slice(0, 160);
    const hasDesiredState = typeof body.locked === "boolean";
    if (!vehicleId) return responseError("Vehicle ID is required.", 400);
    if (!requestId && !hasDesiredState) {
      return responseError("Choose whether to lock or unlock the scooter.", 400);
    }

    const hubs = await resolveHubScope(gate.session);
    const vehicle = await Vehicle.findOne(
      applyHubScope(
        {
          vehicleId,
          isDeleted: { $ne: true },
        },
        hubs,
        ["currentHub"]
      )
    );
    if (!vehicle) return responseError("Vehicle not found at an assigned hub.", 404);
    const deviceId = String(vehicle.nexularDeviceId || "").trim();
    if (!deviceId) return responseError("This vehicle has no Nexular device linked.", 409);
    const shouldLock = requestId
      ? String(vehicle.nexularLockCommandDesired || "").toUpperCase() === "LOCKED"
      : body.locked === true;

    const currentBookingId = String(vehicle.currentBookingId || "").trim().toUpperCase();
    let activeBooking: ActiveBookingRecord | null = null;
    if (currentBookingId) {
      if (!bookingId || bookingId !== currentBookingId) {
        return responseError("The vehicle's active booking must be supplied for this lock action.", 409);
      }
      activeBooking = (await Booking.findOne({
        bookingId: currentBookingId,
        vehicleId,
        isDeleted: { $ne: true },
      }).lean()) as ActiveBookingRecord | null;
      if (!activeBooking) return responseError("Active booking was not found for this scooter.", 409);
      if (!staffCanAccessBooking(gate.session, activeBooking)) return hubForbiddenResponse();
      if (String(activeBooking.rideStatus || "") === "In Ride") {
        if (
          !shouldLock ||
          !activeBooking.riderReturnedAt ||
          Number(activeBooking.pendingAmount || 0) > 0.009 ||
          (!requestId && (
            !activeBooking.rideEndOTP ||
            isOtpExpired(activeBooking.rideEndOTPExpiry) ||
            !otpMatches(activeBooking.rideEndOTP, rideEndOTP)
          ))
        ) {
          return responseError(
            "For an active ride, remote locking is allowed only after the rider returns, the balance is paid, and the ride-end OTP is verified.",
            400
          );
        }
      } else if (
        !shouldLock &&
        (String(activeBooking.rideStatus || "") !== "Ready For Pickup" || !activeBooking.pickupOTPVerified)
      ) {
        return responseError("Verify the pickup OTP before remotely unlocking this scooter.", 400);
      }
    } else {
      if (bookingId) return responseError("This vehicle has no active booking.", 409);
      if (!shouldLock) return responseError("A scooter can be remotely unlocked only for a verified pickup.", 409);
    }

    let activeRequestId = requestId;
    const desired = shouldLock ? "LOCKED" : "UNLOCKED";

    if (requestId && requestId !== vehicle.nexularLockCommandRequestId) {
      return responseError("Lock request does not belong to this vehicle.", 404);
    }

    if (!requestId) {
      if (String(vehicle.vehicleStatus || "") === "Maintenance") {
        return responseError("Remote lock controls are disabled while a scooter is in maintenance.", 409);
      }
      const previousStatus = String(vehicle.nexularLockCommandStatus || "").toUpperCase();
      const previousDesired = String(vehicle.nexularLockCommandDesired || "").toUpperCase();
      const previousId = String(vehicle.nexularLockCommandRequestId || "");
      const previousStartedAt = vehicle.nexularLockCommandStartedAt
        ? new Date(vehicle.nexularLockCommandStartedAt).getTime()
        : 0;
      const currentLockAt = vehicle.nexularLockUpdatedAt
        ? new Date(vehicle.nexularLockUpdatedAt).getTime()
        : 0;
      const completedStateMatches =
        previousStatus === "COMPLETED" &&
        currentLockAt >= previousStartedAt &&
        String(vehicle.lockStatus || "").toUpperCase() === desired;
      if (
        previousId &&
        previousDesired === desired &&
        (previousStatus === "PENDING" || completedStateMatches ||
          (previousStatus === "COMPLETED" && currentLockAt < previousStartedAt))
      ) {
        activeRequestId = previousId;
      } else {
        if (previousStatus === "REQUESTING") {
          return responseError("A lock command is already being sent for this scooter.", 409);
        }
        if (previousId && previousStatus === "PENDING") {
          return responseError("A lock command is already waiting for this scooter.", 409);
        }
        const requestedAt = new Date();
        vehicle.nexularLockCommandRequestId = "";
        vehicle.nexularLockCommandDesired = desired;
        vehicle.nexularLockCommandStatus = "REQUESTING";
        vehicle.nexularLockCommandStartedAt = requestedAt;
        vehicle.nexularLockCommandUpdatedAt = requestedAt;
        await vehicle.save();
        try {
          activeRequestId = await requestNexularLock(deviceId, desired === "LOCKED");
        } catch (error) {
          vehicle.nexularLockCommandStatus = "FAILED_TO_QUEUE";
          vehicle.nexularLockCommandUpdatedAt = new Date();
          await vehicle.save();
          throw error;
        }
        vehicle.nexularLockCommandRequestId = activeRequestId;
        vehicle.nexularLockCommandDesired = desired;
        vehicle.nexularLockCommandStatus = "PENDING";
        vehicle.nexularLockCommandUpdatedAt = requestedAt;
        await vehicle.save();
      }
    }

    if (!activeRequestId || !["LOCKED", "UNLOCKED"].includes(desired)) {
      return responseError("Lock command state is incomplete; try again from the dashboard.", 409);
    }

    const commandStatus = await fetchNexularDeviceRequestStatus(activeRequestId);
    const updatedAt = new Date();
    vehicle.nexularLockCommandStatus = commandStatus;
    vehicle.nexularLockCommandUpdatedAt = updatedAt;

    if (commandStatus === "PENDING") {
      await vehicle.save();
      return NextResponse.json({
        success: true,
        pending: true,
        requestId: activeRequestId,
        commandStatus,
        desired,
        message: "Nexular queued the command. Waiting for the scooter to report the result.",
      }, { status: 202 });
    }

    if (FAILED_REQUEST_STATUSES.has(commandStatus)) {
      await vehicle.save();
      return NextResponse.json({
        success: false,
        pending: false,
        requestId: activeRequestId,
        commandStatus,
        desired,
        message: `Nexular reported ${commandStatus}. The scooter state was not changed in EVUDDY records.`,
      }, { status: 409 });
    }

    if (commandStatus !== "COMPLETED") {
      await vehicle.save();
      return responseError("Nexular returned an unrecognized command status.", 502);
    }

    const current = await fetchNexularCurrent(deviceId);
    const lock = current.vehicleCharacteristics?.lock?.current;
    const lockAt = parseNexularDate(lock?.timestamp);
    const actual = String(lock?.state || "").trim().toUpperCase();
    const requestedAt = vehicle.nexularLockCommandStartedAt
      ? new Date(vehicle.nexularLockCommandStartedAt).getTime()
      : 0;
    const readingIsCurrent = Boolean(
      lockAt && Number.isFinite(lockAt.getTime()) && lockAt.getTime() >= requestedAt
    );

    if (!readingIsCurrent || actual !== desired) {
      await vehicle.save();
      return NextResponse.json({
        success: true,
        pending: true,
        requestId: activeRequestId,
        commandStatus,
        desired,
        message: "Nexular completed the command; waiting for a fresh lock-state reading from the scooter.",
      }, { status: 202 });
    }

    vehicle.lockStatus = actual === "LOCKED" ? "Locked" : "Unlocked";
    vehicle.nexularLockUpdatedAt = lockAt;
    await vehicle.save();

    return NextResponse.json({
      success: true,
      pending: false,
      requestId: activeRequestId,
      commandStatus,
      desired,
      lockStatus: vehicle.lockStatus,
      lockUpdatedAt: lockAt,
      message: `Nexular confirmed the scooter is ${actual.toLowerCase()}.`,
    });
  } catch (error) {
    if (error instanceof NexularRequestError) {
      return responseError(error.message, error.status >= 500 ? error.status : 502);
    }
    console.error("NEXULAR LOCK COMMAND ERROR:", error);
    return responseError("Unable to process the Nexular lock command.", 500);
  }
}
