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
// Leave one minute below the platform's 300-second route limit so in-flight
// provider calls and final database writes can finish without a hard timeout.
const SYNC_TIME_BUDGET_MS = 240_000;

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

  const runStartedAt = Date.now();
  const runDeadlineAt = runStartedAt + SYNC_TIME_BUDGET_MS;

  try {
    await connectDB();

    const vehicles = await Vehicle.find({
      isDeleted: { $ne: true },
      nexularDeviceId: { $type: "string", $gt: "" },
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
    let timeBudgetReached = false;
    let nextRequestSlotAt = Date.now();
    let nextVehicleIndex = 0;
    const failedVehicleIds: string[] = [];
    const failureReasons: Record<string, number> = {};

    const acquireRequestSlot = async () => {
      if (fatalStatus !== null || timeBudgetReached) return false;
      const now = Date.now();
      const scheduledAt = Math.max(now, nextRequestSlotAt);
      if (scheduledAt >= runDeadlineAt) {
        timeBudgetReached = true;
        return false;
      }
      nextRequestSlotAt = scheduledAt + MIN_REQUEST_INTERVAL_MS;
      if (scheduledAt > now) await delay(scheduledAt - now);
      if (Date.now() >= runDeadlineAt) timeBudgetReached = true;
      return fatalStatus === null && !timeBudgetReached;
    };

    const syncVehicle = async (vehicle: (typeof vehicles)[number]) => {
      if (fatalStatus !== null || timeBudgetReached || !(await acquireRequestSlot())) return;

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
        const failureReason = error instanceof NexularRequestError
          ? `http_${error.status}`
          : error instanceof Error
            ? error.name.toLowerCase()
            : "unknown";
        failureReasons[failureReason] = (failureReasons[failureReason] || 0) + 1;
        await Vehicle.updateOne(
          {
            _id: vehicle._id,
            nexularDeviceId: deviceId,
            isDeleted: { $ne: true },
          },
          { $set: { nexularLastAttemptAt: attemptAt } }
        );
        if (error instanceof NexularRequestError && (
          [401, 403, 429, 503].includes(error.status) || error.status >= 500
        )) {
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
        if (error instanceof TypeError) {
          // A network-level failure is unlikely to improve by repeating the same
          // request for every remaining tracker in this run.
          fatalStatus = 502;
          return;
        }
      }
    };

    const worker = async () => {
      while (fatalStatus === null && !timeBudgetReached) {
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

    const attempted = synced + failed;
    const remainingMayNeedNextRun =
      vehicles.length === MAX_VEHICLES_PER_RUN ||
      attempted < vehicles.length ||
      timeBudgetReached ||
      fatalStatus !== null;
    const result = {
      synced,
      failed,
      attempted,
      noReadings,
      considered: vehicles.length,
      batchLimit: MAX_VEHICLES_PER_RUN,
      remainingMayNeedNextRun,
      timeBudgetReached,
      durationMs: Date.now() - runStartedAt,
      failedVehicleIds,
      failureReasons,
      source: "nexular",
    };

    const succeeded = failed === 0 && fatalStatus === null;
    const message = fatalStatus === 429
      ? "Nexular rate limit reached; remaining vehicles will be retried on the next run."
      : fatalStatus === 504
        ? "Nexular timed out; remaining vehicles will be retried on the next run."
        : fatalStatus && fatalStatus >= 500
          ? "Nexular or network service failed; remaining vehicles will be retried on the next run."
          : timeBudgetReached
            ? "The safe run-time limit was reached; remaining devices stay queued for the next scheduled run."
            : fatalStatus
              ? "Nexular authorization or server configuration failed."
              : failed > 0
                ? "Some tracker requests failed; review the failed vehicle IDs and error counts."
                : undefined;

    await recordJobHeartbeat("nexularTelemetry", { ...result, message }, succeeded);
    return NextResponse.json(
      {
        success: succeeded,
        ...result,
        ...(message ? { message } : {}),
      },
      { status: succeeded ? 200 : 502 }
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
