import { NextResponse } from "next/server";

import { connectDB } from "@/lib/mongodb";
import { parseNexularDate, parseNexularNumber, fetchNexularCurrent, NexularRequestError } from "@/lib/nexular";
import { providedSecretMatches } from "@/lib/timingSafe";
import { recordJobHeartbeat } from "@/lib/jobHeartbeat";
import Vehicle from "@/models/Vehicle";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_VEHICLES_PER_RUN = 1800;
const MAX_CONCURRENT_REQUESTS = 8;
const MIN_REQUEST_INTERVAL_MS = 125;

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  if (
    !providedSecretMatches(
      process.env.CRON_SECRET || "",
      req.headers.get("x-cron-secret") || ""
    )
  ) {
    return NextResponse.json({ success: false, message: "Unauthorized job request." }, { status: 401 });
  }

  if (!process.env.NEXULAR_API_KEY) {
    return NextResponse.json(
      { success: false, message: "Nexular server configuration is incomplete." },
      { status: 503 }
    );
  }

  try {
    await connectDB();

    const vehicles = await Vehicle.find({
      isDeleted: { $ne: true },
      nexularDeviceId: { $exists: true, $ne: "" },
    })
      .select(
        "vehicleId nexularDeviceId nexularDeviceStatusAt nexularVehicleStatusAt nexularGeolocationAt nexularPowerUpdatedAt nexularLockUpdatedAt nexularLastAttemptAt lastPingTime"
      )
      .sort({ nexularLastAttemptAt: 1, _id: 1 })
      .limit(MAX_VEHICLES_PER_RUN)
      .lean();

    let synced = 0;
    let failed = 0;
    let noReadings = 0;
    let fatalStatus: number | null = null;
    let nextRequestSlotAt = Date.now();
    let nextVehicleIndex = 0;
    const failedVehicleIds: string[] = [];

    const acquireRequestSlot = async () => {
      if (fatalStatus !== null) return false;
      const now = Date.now();
      const scheduledAt = Math.max(now, nextRequestSlotAt);
      nextRequestSlotAt = scheduledAt + MIN_REQUEST_INTERVAL_MS;
      if (scheduledAt > now) await delay(scheduledAt - now);
      return fatalStatus === null;
    };

    const syncVehicle = async (vehicle: (typeof vehicles)[number]) => {
      if (!(await acquireRequestSlot())) return;

      const deviceId = String(vehicle.nexularDeviceId || "");
      const attemptAt = new Date();
      try {
        const characteristics = await fetchNexularCurrent(deviceId);
        const device = characteristics.deviceCharacteristics;
        const vehicleData = characteristics.vehicleCharacteristics;
        const update: Record<string, unknown> = {
          nexularLastAttemptAt: attemptAt,
          nexularLastSyncAt: attemptAt,
        };

        const deviceStatus = String(device?.status?.status || "").trim().toUpperCase();
        const deviceStatusAt = parseNexularDate(device?.status?.timestamp);
        if (["ONLINE", "OFFLINE", "SLEEPING"].includes(deviceStatus) &&
          isNewer(deviceStatusAt, vehicle.nexularDeviceStatusAt)) {
          update.nexularDeviceStatus = deviceStatus;
          update.nexularDeviceStatusAt = deviceStatusAt;
          if (isNewer(deviceStatusAt, vehicle.lastPingTime)) {
            update.lastPingTime = deviceStatusAt;
            update.gpsStatus = deviceStatus === "ONLINE" ? "ONLINE" : "OFFLINE";
          }
        }

        const vendorVehicleStatus = String(vehicleData?.status?.status || "").trim().toUpperCase();
        const vendorVehicleStatusAt = parseNexularDate(vehicleData?.status?.timestamp);
        if (
          ["ACTIVE", "SLEEPING", "NO_CONNECTION", "NO_DEVICE_ASSIGNED"].includes(vendorVehicleStatus) &&
          isNewer(vendorVehicleStatusAt, vehicle.nexularVehicleStatusAt)
        ) {
          update.nexularVehicleStatus = vendorVehicleStatus;
          update.nexularVehicleStatusAt = vendorVehicleStatusAt;
        }

        const location = device?.geolocation?.current;
        const locationAt = parseNexularDate(location?.timestamp);
        const latitude = validCoordinate(location?.latitude, -90, 90);
        const longitude = validCoordinate(location?.longitude, -180, 180);
        if (
          location && latitude !== null && longitude !== null &&
          isNewer(locationAt, vehicle.nexularGeolocationAt)
        ) {
          const speed = parseNexularNumber(location.velocity);
          const direction = parseNexularNumber(location.directionDegrees);
          const hdop = parseNexularNumber(location.hdop);
          const satellites = parseNexularNumber(location.satellitesUsed);
          const fixAge = parseNexularNumber(location.fixAgeSeconds);
          update.currentLatitude = latitude;
          update.currentLongitude = longitude;
          update.nexularGeolocationAt = locationAt;
          update.nexularAltitudeMeters = parseNexularNumber(location.altitude);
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

        const lock = vehicleData?.lock?.current;
        const lockAt = parseNexularDate(lock?.timestamp);
        const lockState = String(lock?.state || "").trim().toUpperCase();
        if (
          lock && isNewer(lockAt, vehicle.nexularLockUpdatedAt) &&
          (lockState === "LOCKED" || lockState === "UNLOCKED")
        ) {
          update.nexularLockUpdatedAt = lockAt;
          update.lockStatus = lockState === "LOCKED" ? "Locked" : "Unlocked";
        }

        await Vehicle.updateOne(
          {
            _id: vehicle._id,
            nexularDeviceId: deviceId,
            isDeleted: { $ne: true },
          },
          { $set: update }
        );
        if (!device && !vehicleData) noReadings += 1;
        synced += 1;
      } catch (error) {
        failed += 1;
        if (failedVehicleIds.length < 20) failedVehicleIds.push(String(vehicle.vehicleId));
        await Vehicle.updateOne(
          {
            _id: vehicle._id,
            nexularDeviceId: deviceId,
            isDeleted: { $ne: true },
          },
          { $set: { nexularLastAttemptAt: attemptAt } }
        );
        if (error instanceof NexularRequestError && [401, 403, 429, 503].includes(error.status)) {
          fatalStatus = error.status;
          return;
        }
        if (
          error instanceof Error &&
          ["AbortError", "TimeoutError"].includes(error.name)
        ) {
          // Stop on provider timeouts; the remaining devices will be selected again
          // from the oldest-attempted point on the next scheduled run.
          fatalStatus = 504;
          return;
        }
      }
    };

    const worker = async () => {
      while (fatalStatus === null) {
        const index = nextVehicleIndex++;
        if (index >= vehicles.length) return;
        await syncVehicle(vehicles[index]);
      }
    };

    await Promise.all(
      Array.from(
        { length: Math.min(MAX_CONCURRENT_REQUESTS, vehicles.length) },
        () => worker()
      )
    );

    const result = {
      synced,
      failed,
      noReadings,
      considered: vehicles.length,
      batchLimit: MAX_VEHICLES_PER_RUN,
      remainingMayNeedNextRun: vehicles.length === MAX_VEHICLES_PER_RUN,
      failedVehicleIds,
      source: "nexular",
    };

    await recordJobHeartbeat("nexularTelemetry", result, failed === 0 && !fatalStatus);
    return NextResponse.json(
      {
        success: failed === 0 && !fatalStatus,
        ...result,
        message: fatalStatus === 429
          ? "Nexular rate limit reached; remaining vehicles will be retried on the next run."
          : fatalStatus === 504
            ? "Nexular timed out; remaining vehicles will be retried on the next run."
          : fatalStatus
            ? "Nexular authorization or server configuration failed."
            : undefined,
      },
      { status: failed === 0 && !fatalStatus ? 200 : 502 }
    );
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error).slice(0, 300);
    await recordJobHeartbeat("nexularTelemetry", { error: message, source: "nexular" }, false);
    return NextResponse.json(
      { success: false, message: "Nexular telemetry sync failed." },
      { status: 500 }
    );
  }
}
