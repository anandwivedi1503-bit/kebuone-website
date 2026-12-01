import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import {
  fetchNexularCurrent,
  NexularRequestError,
  parseNexularDate,
  parseNexularNumber,
} from "@/lib/nexular";
import { applyHubScope, resolveHubScope } from "@/lib/staffHubScope";
import Vehicle from "@/models/Vehicle";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function responseError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

function isNewer(candidate: Date | null, current: unknown) {
  if (!candidate) return false;
  if (!current) return true;
  const currentTime = new Date(current as string | Date).getTime();
  return !Number.isFinite(currentTime) || candidate.getTime() >= currentTime;
}

function validCoordinate(value: unknown, min: number, max: number) {
  const number = parseNexularNumber(value);
  return number !== null && number >= min && number <= max ? number : null;
}

export async function POST(req: Request) {
  try {
    const gate = await requireAdminDashboards(
      ...API_DASHBOARDS.vehiclesWrite,
      ...API_DASHBOARDS.iot
    );
    if (gate.error) return gate.error;

    if (!process.env.NEXULAR_API_KEY) {
      return responseError(
        "Nexular is not configured on the EVUDDY server. Add the API key server-side, then verify and link this tracker.",
        503
      );
    }

    const body = await req.json();
    const vehicleRecordId = String(body.vehicleRecordId || "").trim();
    const deviceId = String(body.deviceId || "").trim();
    if (!/^[a-f\d]{24}$/i.test(vehicleRecordId)) {
      return responseError("Select a valid EVUDDY scooter.", 400);
    }
    if (!deviceId || deviceId.length > 160 || !/^[a-z\d._-]+$/i.test(deviceId)) {
      return responseError("Enter the exact Nexular device ID.", 400);
    }

    await connectDB();
    const hubs = await resolveHubScope(gate.session);
    const vehicle = await Vehicle.findOne(
      applyHubScope(
        { _id: vehicleRecordId, isDeleted: { $ne: true } },
        hubs,
        ["currentHub"]
      )
    );
    if (!vehicle) return responseError("Scooter not found in your assigned hubs.", 404);
    if (
      String(vehicle.currentBookingId || "").trim() ||
      ["Booked", "Ready For Pickup", "In Ride"].includes(String(vehicle.vehicleStatus || ""))
    ) {
      return responseError("Link or replace a tracker only while the scooter has no active booking.", 409);
    }
    const existingDeviceId = String(vehicle.nexularDeviceId || "");

    const alreadyLinked = await Vehicle.findOne({
      _id: { $ne: vehicle._id },
      nexularDeviceId: deviceId,
      isDeleted: { $ne: true },
    }).select("vehicleId").lean();
    if (alreadyLinked) {
      return responseError("That Nexular device is already linked to another scooter.", 409);
    }

    // Verify the exact ID with Nexular before saving it. The API key stays on the server.
    const characteristics = await fetchNexularCurrent(deviceId);
    const device = characteristics.deviceCharacteristics;
    const vendorVehicle = characteristics.vehicleCharacteristics;
    const telemetryFound = Boolean(
      device?.status || device?.geolocation?.current || device?.power?.current ||
      vendorVehicle?.status || vendorVehicle?.lock?.current
    );
    if (!telemetryFound) {
      return responseError(
        "Nexular returned no status or readings for this ID. The scooter link was not changed.",
        422
      );
    }
    const now = new Date();
    const update: Record<string, unknown> = {
      nexularDeviceId: deviceId,
      nexularLastAttemptAt: now,
      nexularLastSyncAt: now,
    };

    const deviceStatus = String(device?.status?.status || "").trim().toUpperCase();
    const deviceStatusAt = parseNexularDate(device?.status?.timestamp);
    if (
      ["ONLINE", "OFFLINE", "SLEEPING"].includes(deviceStatus) &&
      isNewer(deviceStatusAt, vehicle.nexularDeviceStatusAt)
    ) {
      update.nexularDeviceStatus = deviceStatus;
      update.nexularDeviceStatusAt = deviceStatusAt;
      if (isNewer(deviceStatusAt, vehicle.lastPingTime)) {
        update.lastPingTime = deviceStatusAt;
        update.gpsStatus = deviceStatus === "ONLINE" ? "ONLINE" : "OFFLINE";
      }
    }

    const vehicleStatus = String(vendorVehicle?.status?.status || "").trim().toUpperCase();
    const vehicleStatusAt = parseNexularDate(vendorVehicle?.status?.timestamp);
    if (
      ["ACTIVE", "SLEEPING", "NO_CONNECTION", "NO_DEVICE_ASSIGNED"].includes(vehicleStatus) &&
      isNewer(vehicleStatusAt, vehicle.nexularVehicleStatusAt)
    ) {
      update.nexularVehicleStatus = vehicleStatus;
      update.nexularVehicleStatusAt = vehicleStatusAt;
    }

    const location = device?.geolocation?.current;
    const locationAt = parseNexularDate(location?.timestamp);
    const latitude = validCoordinate(location?.latitude, -90, 90);
    const longitude = validCoordinate(location?.longitude, -180, 180);
    if (
      location && latitude !== null && longitude !== null &&
      isNewer(locationAt, vehicle.nexularGeolocationAt)
    ) {
      update.currentLatitude = latitude;
      update.currentLongitude = longitude;
      update.nexularGeolocationAt = locationAt;
      update.nexularAltitudeMeters = parseNexularNumber(location.altitude);
      const speed = parseNexularNumber(location.velocity);
      const direction = parseNexularNumber(location.directionDegrees);
      const hdop = parseNexularNumber(location.hdop);
      const satellites = parseNexularNumber(location.satellitesUsed);
      const fixAge = parseNexularNumber(location.fixAgeSeconds);
      if (speed !== null && speed >= 0) update.nexularSpeedKmh = speed;
      if (direction !== null && direction >= 0 && direction <= 360) {
        update.nexularDirectionDegrees = direction;
      }
      if (hdop !== null && hdop >= 0) update.nexularHdop = hdop;
      if (satellites !== null && satellites >= 0) {
        update.nexularSatellitesUsed = Math.floor(satellites);
      }
      update.nexularPositionHeld = location.positionHeld ?? null;
      if (fixAge !== null && fixAge >= 0) update.nexularFixAgeSeconds = fixAge;
    }

    const power = device?.power?.current;
    const powerAt = parseNexularDate(power?.timestamp);
    if (power && isNewer(powerAt, vehicle.nexularPowerUpdatedAt)) {
      const internalVoltage = parseNexularNumber(power.internalBattery?.voltage);
      const externalVoltage = parseNexularNumber(power.externalBattery?.voltage);
      if (internalVoltage !== null) update.nexularInternalBatteryVoltage = internalVoltage;
      if (externalVoltage !== null) update.nexularExternalBatteryVoltage = externalVoltage;
      update.nexularPowerUpdatedAt = powerAt;
    }

    const lock = vendorVehicle?.lock?.current;
    const lockAt = parseNexularDate(lock?.timestamp);
    const lockState = String(lock?.state || "").trim().toUpperCase();
    if (
      lock && isNewer(lockAt, vehicle.nexularLockUpdatedAt) &&
      (lockState === "LOCKED" || lockState === "UNLOCKED")
    ) {
      update.nexularLockUpdatedAt = lockAt;
      update.lockStatus = lockState === "LOCKED" ? "Locked" : "Unlocked";
    }

    try {
      const linkWasNotChanged = existingDeviceId
        ? { nexularDeviceId: existingDeviceId }
        : { $or: [{ nexularDeviceId: { $exists: false } }, { nexularDeviceId: "" }] };
      const saved = await Vehicle.updateOne(
        { _id: vehicle._id, isDeleted: { $ne: true }, ...linkWasNotChanged },
        { $set: update },
        { runValidators: true }
      );
      if (!saved.matchedCount) {
        return responseError("This scooter’s tracker link changed while Nexular was being checked. Refresh the fleet list and try again.", 409);
      }
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === 11000) {
        return responseError("That Nexular device is already linked to another scooter.", 409);
      }
      throw error;
    }

    const locationFixHeld = location?.positionHeld === true ||
      (parseNexularNumber(location?.fixAgeSeconds) ?? 0) > 0;
    return NextResponse.json({
      success: true,
      message: "Nexular verified. The tracker is linked and its latest readings are saved. Scheduled sync will keep it updated.",
      data: {
        vehicleId: vehicle.vehicleId,
        deviceId,
        deviceStatus: deviceStatus || null,
        vehicleStatus: vehicleStatus || null,
        vehicleStatusAt,
        lockState: lockState === "LOCKED" || lockState === "UNLOCKED" ? lockState : null,
        latitude,
        longitude,
        locationAt,
        locationFixHeld,
        speedKmh: parseNexularNumber(location?.velocity),
        internalBatteryVoltage: parseNexularNumber(power?.internalBattery?.voltage),
        externalBatteryVoltage: parseNexularNumber(power?.externalBattery?.voltage),
        powerAt,
        syncedAt: now,
      },
    });
  } catch (error) {
    if (error instanceof NexularRequestError) {
      return responseError(error.message, error.status === 401 || error.status === 403 ? 502 : error.status);
    }
    if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) {
      return responseError("Nexular did not respond in time. The device link was not changed; try again shortly.", 504);
    }
    console.error("NEXULAR DEVICE LINK ERROR:", error);
    return responseError("Unable to verify this device with Nexular.", 500);
  }
}
