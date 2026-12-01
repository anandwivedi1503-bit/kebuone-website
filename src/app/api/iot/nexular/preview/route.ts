import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import {
  fetchNexularCurrent,
  NexularRequestError,
  parseNexularDate,
  parseNexularNumber,
} from "@/lib/nexular";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function validCoordinate(value: unknown, min: number, max: number) {
  const number = parseNexularNumber(value);
  return number !== null && number >= min && number <= max ? number : null;
}

function responseError(message: string, status: number) {
  return NextResponse.json({ success: false, message }, { status });
}

export async function POST(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.iot);
    if (gate.error) return gate.error;
    if (!process.env.NEXULAR_API_KEY) {
      return responseError("Nexular is not configured on the EVUDDY server.", 503);
    }

    const body = await req.json();
    const deviceId = String(body.deviceId || "").trim();
    if (!deviceId || deviceId.length > 160 || !/^[a-z\d._-]+$/i.test(deviceId)) {
      return responseError("Enter the exact Nexular device ID.", 400);
    }

    const characteristics = await fetchNexularCurrent(deviceId);
    const device = characteristics.deviceCharacteristics;
    const vehicle = characteristics.vehicleCharacteristics;
    const location = device?.geolocation?.current;
    const power = device?.power?.current;
    const lock = vehicle?.lock?.current;
    const latitude = validCoordinate(location?.latitude, -90, 90);
    const longitude = validCoordinate(location?.longitude, -180, 180);
    const telemetryFound = Boolean(device?.status || location || power || vehicle?.status || lock);

    return NextResponse.json({
      success: true,
      persisted: false,
      message: telemetryFound
        ? "Nexular returned provider data. This preview is not linked to a scooter and did not write to EVUDDY records."
        : "Nexular accepted the device ID but has not returned readings yet. This preview did not write to EVUDDY records.",
      data: {
        deviceId,
        deviceStatus: String(device?.status?.status || "").trim().toUpperCase() || null,
        deviceStatusAt: parseNexularDate(device?.status?.timestamp),
        vehicleStatus: String(vehicle?.status?.status || "").trim().toUpperCase() || null,
        vehicleStatusAt: parseNexularDate(vehicle?.status?.timestamp),
        latitude,
        longitude,
        altitudeMeters: parseNexularNumber(location?.altitude),
        speedKmh: parseNexularNumber(location?.velocity),
        directionDegrees: parseNexularNumber(location?.directionDegrees),
        hdop: parseNexularNumber(location?.hdop),
        satellitesUsed: parseNexularNumber(location?.satellitesUsed),
        positionHeld: location?.positionHeld ?? null,
        fixAgeSeconds: parseNexularNumber(location?.fixAgeSeconds),
        locationAt: parseNexularDate(location?.timestamp),
        internalBatteryVoltage: parseNexularNumber(power?.internalBattery?.voltage),
        externalBatteryVoltage: parseNexularNumber(power?.externalBattery?.voltage),
        powerAt: parseNexularDate(power?.timestamp),
        lockState: String(lock?.state || "").trim().toUpperCase() || null,
        lockAt: parseNexularDate(lock?.timestamp),
      },
    });
  } catch (error) {
    if (error instanceof NexularRequestError) {
      return responseError(error.message, error.status === 401 || error.status === 403 ? 502 : error.status);
    }
    if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) {
      return responseError("Nexular did not respond in time. Try the preview again shortly.", 504);
    }
    console.error("NEXULAR PREVIEW ERROR:", error);
    return responseError("Unable to fetch a Nexular preview.", 500);
  }
}
