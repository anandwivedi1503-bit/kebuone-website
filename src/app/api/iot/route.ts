import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import iot from "@/models/IoT";
import Vehicle from "@/models/Vehicle";
import Booking from "@/models/Booking";
import BatteryTelemetry from "@/models/BatteryTelemetry";
import { applyHubScope, resolveHubScope } from "@/lib/staffHubScope";
import { providedSecretMatches } from "@/lib/timingSafe";
import { effectiveGpsStatus, hasRecentVehiclePing } from "@/lib/vehicleTelemetry";
import { readJobHeartbeat } from "@/lib/jobHeartbeat";
import { writeAudit } from "@/lib/writeAudit";
import mongoose from "mongoose";
import { applyCreatedCursor, decodeCreatedCursor, encodeCreatedCursor, parseListQuery } from "@/lib/listQuery";

const lockStatuses = ["Locked", "Unlocked"];
const gpsStatuses = ["ONLINE", "OFFLINE"];
const vehicleStatuses = [
  "Available",
  "Booked",
  "Ready For Pickup",
  "In Ride",
  "Maintenance",
  "Low Battery",
];

function clean(value: unknown) {
  return String(value || "").trim();
}

function numberInRange(value: unknown, min: number, max: number) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) && numberValue >= min && numberValue <= max;
}

function isFreshReading(value: Date | string | null | undefined, maxAgeMs: number) {
  if (!value) return false;
  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime();
  const ageMs = Date.now() - timestamp;
  return Number.isFinite(timestamp) && ageMs >= -60_000 && ageMs <= maxAgeMs;
}

function isDeviceAuthenticated(req: Request) {
  return providedSecretMatches(
    process.env.IOT_DEVICE_SECRET || "",
    req.headers.get("x-iot-secret") || ""
  );
}

function applyUpdatedCursor(filter: Record<string, unknown>, rawCursor: string) {
  const cursor = decodeCreatedCursor(rawCursor);
  if (!cursor) return;
  const id = mongoose.Types.ObjectId.isValid(cursor.id)
    ? new mongoose.Types.ObjectId(cursor.id)
    : cursor.id;
  const clause = {
    $or: [
      { updatedAt: { $lt: cursor.createdAt } },
      { updatedAt: cursor.createdAt, _id: { $lt: id } },
    ],
  };
  filter.$and = [...((filter.$and as unknown[]) || []), clause];
}

export async function GET(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.iot);
    if (gate.error) return gate.error;

    await connectDB();

    const vehicleFilter = applyHubScope(
      {
        $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
      },
      await resolveHubScope(gate.session),
      ["currentHub"]
    );
    const list = parseListQuery(req);
    const limit = Math.min(500, list.limit);
    const searchParams = new URL(req.url).searchParams;
    const sinceRaw = String(searchParams.get("since") || "").trim();
    const throughRaw = String(searchParams.get("through") || "").trim();
    const since = sinceRaw ? new Date(sinceRaw) : null;
    const through = throughRaw ? new Date(throughRaw) : new Date(Date.now() - 2_000);
    if (sinceRaw && (!since || Number.isNaN(since.getTime()))) {
      return NextResponse.json({ success: false, message: "Invalid IoT update cursor." }, { status: 400 });
    }
    if (Number.isNaN(through.getTime()) || through.getTime() > Date.now()) {
      return NextResponse.json({ success: false, message: "Invalid IoT snapshot time." }, { status: 400 });
    }
    const incremental = Boolean(since);
    if (since) {
      vehicleFilter.updatedAt = { $gte: since, $lte: through };
      applyUpdatedCursor(vehicleFilter, list.cursor);
    } else {
      applyCreatedCursor(vehicleFilter, list.cursor);
    }
    const vehicleRows = await Vehicle.find(vehicleFilter)
      .select(
        "vehicleId batteryPercentage batteryReadingAt batteryReadingSource currentLatitude currentLongitude lockStatus gpsStatus vehicleStatus lastPingTime createdAt updatedAt currentHub currentBatteryId currentBookingId nexularDeviceId nexularLockCommandRequestId nexularDeviceStatus nexularDeviceStatusAt nexularVehicleStatus nexularVehicleStatusAt nexularInternalBatteryVoltage nexularExternalBatteryVoltage nexularSpeedKmh nexularDirectionDegrees nexularAltitudeMeters nexularHdop nexularSatellitesUsed nexularPositionHeld nexularFixAgeSeconds nexularGeolocationAt nexularPowerUpdatedAt nexularLastSyncAt nexularLockUpdatedAt nexularLockCommandDesired nexularLockCommandStatus nexularLockCommandUpdatedAt"
      )
      .sort(incremental ? { updatedAt: -1, _id: -1 } : { createdAt: -1, _id: -1 })
      .skip(list.cursor ? 0 : list.skip)
      .limit(limit + 1)
      .lean();
    const telemetrySync = list.cursor
      ? undefined
      : await readJobHeartbeat("nexularTelemetry").catch(() => null);

    const hasMore = vehicleRows.length > limit;
    const vehicles = hasMore ? vehicleRows.slice(0, limit) : vehicleRows;

    const vehicleIds = vehicles.map((vehicle) => vehicle.vehicleId);
    const latestAlerts = vehicleIds.length
      ? await iot
          .find({ vehicleId: { $in: vehicleIds } })
          .select("vehicleId alertType updatedAt")
          .sort({ updatedAt: -1 })
          .lean()
      : [];

    const alertByVehicle = new Map<string, string>();
    for (const item of latestAlerts) {
      const id = String(item.vehicleId || "");
      const alertIsFresh = hasRecentVehiclePing(item.updatedAt);
      if (id && alertIsFresh && !alertByVehicle.has(id)) {
        alertByVehicle.set(id, item.alertType || "");
      }
    }

    const iotData = vehicles.map((vehicle) => {
      const nexularDeviceLinked = Boolean(vehicle.nexularDeviceId);
      const telemetryFresh = hasRecentVehiclePing(
        nexularDeviceLinked ? vehicle.nexularDeviceStatusAt : vehicle.lastPingTime
      );
      const batteryReadingFresh = hasRecentVehiclePing(vehicle.batteryReadingAt);
      const locationReadingFresh = hasRecentVehiclePing(vehicle.nexularGeolocationAt);
      // Nexular reports power hourly, so a 15-minute heartbeat would hide a healthy value.
      const powerReadingFresh = isFreshReading(vehicle.nexularPowerUpdatedAt, 3 * 60 * 60 * 1000);
      const locationFresh = nexularDeviceLinked
        ? Boolean(
            locationReadingFresh &&
            vehicle.nexularGeolocationAt &&
              vehicle.nexularPositionHeld !== true &&
              Number(vehicle.nexularFixAgeSeconds ?? 0) <= 15 * 60
          )
        : telemetryFresh;
      const lockStateFresh = !nexularDeviceLinked || Boolean(
        vehicle.nexularLockUpdatedAt &&
          hasRecentVehiclePing(vehicle.nexularLockUpdatedAt)
      );
      const storedLatitude = Number(vehicle.currentLatitude);
      const storedLongitude = Number(vehicle.currentLongitude);
      const hasStoredCoordinates =
        numberInRange(storedLatitude, -90, 90) &&
        numberInRange(storedLongitude, -180, 180) &&
        (storedLatitude !== 0 || storedLongitude !== 0);
      const locationAt = nexularDeviceLinked
        ? vehicle.nexularGeolocationAt || null
        : vehicle.lastPingTime || null;
      return {
        _id: vehicle._id,
        vehicleId: vehicle.vehicleId,
        batteryPercentage: batteryReadingFresh ? vehicle.batteryPercentage : null,
        batteryReadingAt: vehicle.batteryReadingAt || null,
        batteryReadingSource: vehicle.batteryReadingSource || "",
        // Keep a valid last-known fix for the admin fleet map. The client marks
        // older fixes as stale instead of silently discarding their location.
        currentLat: hasStoredCoordinates && locationAt ? storedLatitude : null,
        currentLng: hasStoredCoordinates && locationAt ? storedLongitude : null,
        locationAt,
        lockStatus: lockStateFresh ? vehicle.lockStatus : null,
        gpsStatus: nexularDeviceLinked
          ? (telemetryFresh ? "ONLINE" : "OFFLINE")
          : effectiveGpsStatus(vehicle.gpsStatus, vehicle.lastPingTime),
        telemetryFresh,
        nexularDeviceLinked,
        nexularDeviceId: vehicle.nexularDeviceId || null,
        nexularLockCommandRequestId: vehicle.nexularLockCommandRequestId || "",
        nexularDeviceStatus: vehicle.nexularDeviceStatus || null,
        nexularVehicleStatus: vehicle.nexularVehicleStatus || null,
        nexularVehicleStatusAt: vehicle.nexularVehicleStatusAt || null,
        nexularDeviceStatusAt: vehicle.nexularDeviceStatusAt || null,
        nexularGeolocationAt: vehicle.nexularGeolocationAt || null,
        nexularPowerUpdatedAt: vehicle.nexularPowerUpdatedAt || null,
        nexularLockUpdatedAt: vehicle.nexularLockUpdatedAt || null,
        nexularLockCommandDesired: vehicle.nexularLockCommandDesired || null,
        nexularLockCommandStatus: vehicle.nexularLockCommandStatus || null,
        nexularLockCommandUpdatedAt: vehicle.nexularLockCommandUpdatedAt || null,
        nexularPositionHeld: vehicle.nexularPositionHeld ?? null,
        nexularFixAgeSeconds: vehicle.nexularFixAgeSeconds ?? null,
        nexularInternalBatteryVoltage: nexularDeviceLinked
          ? powerReadingFresh
            ? vehicle.nexularInternalBatteryVoltage
            : null
          : telemetryFresh
          ? vehicle.nexularInternalBatteryVoltage
          : null,
        nexularExternalBatteryVoltage: nexularDeviceLinked
          ? powerReadingFresh
            ? vehicle.nexularExternalBatteryVoltage
            : null
          : telemetryFresh
          ? vehicle.nexularExternalBatteryVoltage
          : null,
        speedKmh: locationFresh ? vehicle.nexularSpeedKmh : null,
        directionDegrees: locationFresh ? vehicle.nexularDirectionDegrees : null,
        altitudeMeters: locationFresh ? vehicle.nexularAltitudeMeters : null,
        hdop: locationFresh ? vehicle.nexularHdop : null,
        satellitesUsed: locationFresh ? vehicle.nexularSatellitesUsed : null,
        locationFresh: nexularDeviceLinked ? locationFresh : telemetryFresh,
        nexularLastSyncAt: vehicle.nexularLastSyncAt || null,
        vehicleStatus: vehicle.vehicleStatus,
        currentHub: vehicle.currentHub || "",
        currentBatteryId: vehicle.currentBatteryId || "",
        currentBookingId: vehicle.currentBookingId || "",
        updatedAt: nexularDeviceLinked
          ? vehicle.nexularDeviceStatusAt || null
          : vehicle.lastPingTime || null,
        alertType:
          !nexularDeviceLinked && telemetryFresh
            ? alertByVehicle.get(vehicle.vehicleId) || ""
            : "",
      };
    });

    const last = vehicles[vehicles.length - 1];
    const nextCursor = hasMore && last
      ? encodeCreatedCursor(incremental ? last.updatedAt : last.createdAt, last._id)
      : "";
    const syncDetail = (telemetrySync?.detail || {}) as Record<string, unknown>;
    const failedVehicleIds = Array.isArray(syncDetail.failedVehicleIds)
      ? syncDetail.failedVehicleIds.slice(0, 20).map(String)
      : [];
    const failureReasons = syncDetail.failureReasons &&
      typeof syncDetail.failureReasons === "object" &&
      !Array.isArray(syncDetail.failureReasons)
        ? syncDetail.failureReasons as Record<string, number>
        : {};
    return NextResponse.json({
      success: true,
      data: iotData,
      pagination: { limit, hasMore, nextCursor, snapshotAt: through.toISOString() },
      integrations: {
        nexular: {
          configured: Boolean(process.env.NEXULAR_API_KEY),
          ...(telemetrySync !== undefined
            ? {
                syncJob: telemetrySync
                  ? {
                      lastRunAt: telemetrySync.lastRunAt,
                      ageMs: telemetrySync.ageMs,
                      ok: telemetrySync.ok,
                      synced: Number(syncDetail.synced || 0),
                      failed: Number(syncDetail.failed || 0),
                      considered: Number(syncDetail.considered || 0),
                      batchLimit: Number(syncDetail.batchLimit || 0),
                      remainingMayNeedNextRun: Boolean(syncDetail.remainingMayNeedNextRun),
                      failedVehicleIds,
                      failureReasons,
                      message: String(syncDetail.message || ""),
                    }
                  : null,
              }
            : {}),
        },
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Failed to fetch IoT data." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    if (!isDeviceAuthenticated(req)) {
      return NextResponse.json(
        { success: false, message: "Unauthorized IoT request." },
        { status: 401 }
      );
    }

    await connectDB();

    const body = await req.json();
    const vehicleId = clean(body.vehicleId).toUpperCase().slice(0, 80);
    const lockStatus = clean(body.lockStatus);
    const gpsStatus = clean(body.gpsStatus).toUpperCase();
    const vehicleStatus = clean(body.vehicleStatus);
    const alertType = clean(body.alertType).slice(0, 80);
    const deviceTimestamp = body.deviceTimestamp
      ? new Date(body.deviceTimestamp)
      : null;

    const errors: string[] = [];

    if (!vehicleId) errors.push("Vehicle ID is required.");
    if (!numberInRange(body.batteryPercentage, 0, 100)) errors.push("Battery percentage must be 0 to 100.");
    if (!numberInRange(body.currentLat, -90, 90)) errors.push("Latitude is invalid.");
    if (!numberInRange(body.currentLng, -180, 180)) errors.push("Longitude is invalid.");
    if (!lockStatuses.includes(lockStatus)) errors.push("Invalid lock status.");
    if (!gpsStatuses.includes(gpsStatus)) errors.push("Invalid GPS status.");
    if (!vehicleStatuses.includes(vehicleStatus)) errors.push("Invalid vehicle status.");
    if (deviceTimestamp && !Number.isFinite(deviceTimestamp.getTime())) {
      errors.push("Device timestamp is invalid.");
    }

    const now = new Date();
    if (deviceTimestamp && deviceTimestamp.getTime() > now.getTime() + 2 * 60 * 1000) {
      errors.push("Device timestamp is too far in the future.");
    }
    if (deviceTimestamp && now.getTime() - deviceTimestamp.getTime() > 15 * 60 * 1000) {
      return NextResponse.json(
        { success: true, ignored: true, message: "Stale device reading ignored." },
        { status: 202 }
      );
    }

    if (errors.length > 0) {
      return NextResponse.json({ success: false, errors }, { status: 400 });
    }

    const vehicle = await Vehicle.findOne({
      vehicleId,
      isDeleted: { $ne: true },
    });
    if (!vehicle) {
      return NextResponse.json(
        {
          success: false,
          message: "No active scooter matches this vehicle ID. Register and link the scooter before sending telemetry.",
        },
        { status: 404 }
      );
    }
    const priorReading = (await iot
      .findOne({ vehicleId })
      .select("deviceTimestamp")
      .lean()) as unknown as { deviceTimestamp?: Date | string } | null;
    if (
      deviceTimestamp &&
      priorReading?.deviceTimestamp &&
      new Date(priorReading.deviceTimestamp).getTime() > deviceTimestamp.getTime()
    ) {
      return NextResponse.json(
        { success: true, ignored: true, message: "Out-of-order device reading ignored." },
        { status: 202 }
      );
    }
    const receivedAt = new Date();
    const batteryObservedAt = deviceTimestamp || receivedAt;
    const batteryPercentage = Number(body.batteryPercentage);
    const activeBookingId = String(vehicle.currentBookingId || "").trim().toUpperCase();
    const activeRide = activeBookingId && String(vehicle.vehicleStatus || "") === "In Ride";
    const batteryId = String(vehicle.currentBatteryId || "").trim().toUpperCase();
    let batteryRapidDropAlert: Record<string, unknown> | null = null;

    if (activeRide) {
      const rollingWindowStart = new Date(batteryObservedAt.getTime() - 15 * 60 * 1000);
      const firstRecentReading = await BatteryTelemetry.findOne({
        vehicleId,
        bookingId: activeBookingId,
        batteryId,
        observedAt: { $gte: rollingWindowStart, $lte: batteryObservedAt },
      })
        .sort({ observedAt: 1 })
        .select("percentage observedAt")
        .lean() as { percentage?: number; observedAt?: Date | string } | null;
      const bookingBatteryBaseline = await Booking.findOne({ bookingId: activeBookingId })
        .select("batteryStartSnapshot batteryRapidDropAlerts")
        .lean() as {
          batteryStartSnapshot?: {
            percentage?: number | null;
            batteryId?: string;
            capturedAt?: Date | string;
            fresh?: boolean;
          };
          batteryRapidDropAlerts?: Array<{
            batteryId?: string;
            observedAt?: Date | string;
            reviewStatus?: string;
          }>;
        } | null;
      const handoverBaseline = bookingBatteryBaseline?.batteryStartSnapshot;
      const telemetryObservedAt = firstRecentReading?.observedAt
        ? new Date(firstRecentReading.observedAt).getTime()
        : NaN;
      const handoverObservedAt = handoverBaseline?.capturedAt
        ? new Date(handoverBaseline.capturedAt).getTime()
        : NaN;
      const useHandoverBaseline = Boolean(
        !firstRecentReading &&
        handoverBaseline?.fresh &&
        handoverBaseline.batteryId &&
        String(handoverBaseline.batteryId).toUpperCase() === batteryId &&
        Number.isFinite(Number(handoverBaseline.percentage)) &&
        Number.isFinite(handoverObservedAt) &&
        handoverObservedAt >= rollingWindowStart.getTime() &&
        handoverObservedAt <= batteryObservedAt.getTime()
      );
      const fromPercentage = Number(
        firstRecentReading?.percentage ??
          (useHandoverBaseline ? handoverBaseline?.percentage : NaN)
      );
      const firstObservedAt = Number.isFinite(telemetryObservedAt)
        ? telemetryObservedAt
        : useHandoverBaseline
          ? handoverObservedAt
          : NaN;
      const windowMinutes = Number.isFinite(firstObservedAt)
        ? Math.max(0, (batteryObservedAt.getTime() - firstObservedAt) / 60_000)
        : Infinity;
      const dropPercentagePoints = fromPercentage - batteryPercentage;
      if (
        Number.isFinite(fromPercentage) &&
        dropPercentagePoints >= 30 &&
        windowMinutes <= 15
      ) {
        batteryRapidDropAlert = {
          batteryId,
          fromPercentage,
          toPercentage: batteryPercentage,
          dropPercentagePoints,
          windowMinutes: Math.round(windowMinutes * 10) / 10,
          observedAt: batteryObservedAt,
          source: "IOT_DEVICE",
          packLinked: Boolean(batteryId),
          reviewStatus: "OPEN",
        };
      }
      const duplicateOpenAlert = bookingBatteryBaseline?.batteryRapidDropAlerts?.some((alert) => {
        const alertAt = alert.observedAt ? new Date(alert.observedAt).getTime() : 0;
        return (
          String(alert.reviewStatus || "OPEN") === "OPEN" &&
          String(alert.batteryId || "").trim().toUpperCase() === batteryId &&
          alertAt >= batteryObservedAt.getTime() - 15 * 60 * 1000
        );
      });
      if (duplicateOpenAlert) batteryRapidDropAlert = null;

      const latestSavedReading = await BatteryTelemetry.findOne({
        vehicleId,
        bookingId: activeBookingId,
        batteryId,
      })
        .sort({ observedAt: -1 })
        .select("percentage observedAt")
        .lean() as { percentage?: number; observedAt?: Date | string } | null;
      const previousSavedAt = latestSavedReading?.observedAt
        ? new Date(latestSavedReading.observedAt).getTime()
        : 0;
      const shouldKeepRideSample =
        !latestSavedReading ||
        Math.abs(Number(latestSavedReading.percentage) - batteryPercentage) >= 3 ||
        batteryObservedAt.getTime() - previousSavedAt >= 5 * 60 * 1000;

      if (shouldKeepRideSample) {
        const ingestKey = `${vehicleId}:${activeBookingId}:${batteryId || "UNLINKED"}:${batteryObservedAt.getTime()}`;
        await BatteryTelemetry.updateOne(
          { ingestKey },
          {
            $setOnInsert: {
              ingestKey,
              vehicleId,
              batteryId,
              bookingId: activeBookingId,
              riderId: String(vehicle.currentRiderId || vehicle.assignedRider || ""),
              percentage: batteryPercentage,
              source: "IOT_DEVICE",
              observedAt: batteryObservedAt,
              receivedAt,
              expiresAt: new Date(receivedAt.getTime() + 30 * 24 * 60 * 60 * 1000),
            },
          },
          { upsert: true }
        );
      }
    }

    const currentVehicleStatus = String(vehicle?.vehicleStatus || "");
    const yardHold = currentVehicleStatus === "Maintenance" || currentVehicleStatus === "Damaged";
    const assignedRide = Boolean(vehicle?.currentBookingId);
    const nextStatus = yardHold
      ? currentVehicleStatus
      : assignedRide && (vehicleStatus === "Available" || vehicleStatus === "Low Battery")
        ? currentVehicleStatus
        : vehicleStatus === "Low Battery"
          ? "Available"
          : vehicleStatus;

    await Vehicle.findOneAndUpdate(
  { vehicleId },
  {
    batteryPercentage,
    batteryReadingAt: batteryObservedAt,
    batteryReadingSource: "IOT_DEVICE",

    gpsStatus,

    lockStatus:
      vehicle?.currentBookingId && lockStatus === "Unlocked" && vehicleStatus === "Available"
        ? vehicle.lockStatus
        : lockStatus,

    vehicleStatus: nextStatus,

    currentLatitude: Number(body.currentLat),

    currentLongitude: Number(body.currentLng),

    lastPingTime: receivedAt,
  }
);

    if (vehicle?.currentBookingId) {
      const bookingUpdate: Record<string, unknown> = {
        $set: {
          lastLatitude: Number(body.currentLat),
          lastLongitude: Number(body.currentLng),
          lastGpsAt: receivedAt,
          batteryPercentage,
        },
      };
      if (batteryRapidDropAlert) {
        bookingUpdate.$push = {
          batteryRapidDropAlerts: {
            $each: [batteryRapidDropAlert],
            $slice: -20,
          },
        };
      }
      await Booking.updateOne(
        { bookingId: vehicle.currentBookingId },
        bookingUpdate
      );
      if (batteryRapidDropAlert) {
        void writeAudit({
          actor: "System",
          action: "BATTERY_RAPID_DROP_REVIEW",
          entity: "Booking",
          entityId: String(vehicle.currentBookingId),
          bookingId: String(vehicle.currentBookingId),
          riderId: String(vehicle.currentRiderId || vehicle.assignedRider || ""),
          detail: `${vehicleId} battery fell ${Number(batteryRapidDropAlert.dropPercentagePoints).toFixed(1)} points within ${Number(batteryRapidDropAlert.windowMinutes).toFixed(1)} minutes; verify BMS data and physical pack before action.`,
        });
      }
    }

const newIot = await iot.findOneAndUpdate(
  { vehicleId },
  {
    $set: {
      batteryPercentage,
      currentLat: Number(body.currentLat),
      currentLng: Number(body.currentLng),
      lockStatus,
      gpsStatus,
      vehicleStatus: nextStatus,
      alertType,
      ...(deviceTimestamp ? { deviceTimestamp } : {}),
    },
  },
  {
    upsert: true,
    new: true,
    setDefaultsOnInsert: true,
  }
);

return NextResponse.json({
  success: true,
  data: newIot,
});
  } catch {
    return NextResponse.json(
      { success: false, message: "Failed to save IoT data." },
      { status: 500 }
    );
  }
}
