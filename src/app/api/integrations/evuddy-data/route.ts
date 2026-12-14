import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

import { connectDB } from "@/lib/mongodb";
import AuditLog from "@/models/AuditLog";
import Battery from "@/models/Battery";
import BatterySwap from "@/models/BatterySwap";
import ExternalDataAccess, { EXTERNAL_DATA_SCOPES } from "@/models/ExternalDataAccess";
import IoT from "@/models/IoT";
import Vehicle from "@/models/Vehicle";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { timingSafeStringEqual } from "@/lib/timingSafe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PublicScope = (typeof EXTERNAL_DATA_SCOPES)[number];

function limitFrom(value: string | null) {
  const parsed = Number(value || 50);
  return Number.isFinite(parsed) ? Math.min(100, Math.max(1, Math.floor(parsed))) : 50;
}

async function getRows(scope: PublicScope, limit: number, after: string) {
  const cursorFilter = after ? { vehicleId: { $gt: after } } : {};
  if (scope === "fleet.read") {
    const rows = await Vehicle.find({ isDeleted: { $ne: true }, ...cursorFilter })
      .select("vehicleId stickerCode vehicleModel vehicleType vehicleStatus currentHub updatedAt")
      .sort({ vehicleId: 1 })
      .limit(limit + 1)
      .lean();
    return rows.map((row) => ({
      vehicleId: row.vehicleId,
      stickerCode: row.stickerCode,
      model: row.vehicleModel,
      type: row.vehicleType,
      status: row.vehicleStatus,
      hub: row.currentHub,
      updatedAt: row.updatedAt,
    }));
  }

  if (scope === "telemetry.read") {
    const rows = await IoT.aggregate([
      { $match: { $and: [
        { vehicleId: { $type: "string" } },
        ...(after ? [{ vehicleId: { $gt: after } }] : []),
      ] } },
      { $sort: { vehicleId: 1, deviceTimestamp: -1, createdAt: -1 } },
      { $group: { _id: "$vehicleId", latest: { $first: "$$ROOT" } } },
      { $sort: { _id: 1 } },
      { $limit: limit + 1 },
      { $project: {
        vehicleId: "$_id",
        batteryPercentage: "$latest.batteryPercentage",
        latitude: "$latest.currentLat",
        longitude: "$latest.currentLng",
        speed: "$latest.speed",
        ignition: "$latest.ignition",
        lockStatus: "$latest.lockStatus",
        gpsStatus: "$latest.gpsStatus",
        vehicleStatus: "$latest.vehicleStatus",
        alertType: "$latest.alertType",
        deviceTimestamp: "$latest.deviceTimestamp",
      } },
    ]);
    return rows;
  }

  if (scope === "battery.read") {
    const rows = await Battery.find({ isDeleted: { $ne: true }, ...(after ? { batteryId: { $gt: after } } : {}) })
      .select("batteryId hubId hubName vehicleId chargePercentage batteryHealth manufacturer cycleCount status lastChargedAt lastSwappedAt updatedAt")
      .sort({ batteryId: 1 })
      .limit(limit + 1)
      .lean();
    return rows.map((row) => ({
      batteryId: row.batteryId,
      hubId: row.hubId,
      hub: row.hubName,
      vehicleId: row.vehicleId,
      chargePercentage: row.chargePercentage,
      batteryHealth: row.batteryHealth,
      manufacturer: row.manufacturer,
      cycleCount: row.cycleCount,
      status: row.status,
      lastChargedAt: row.lastChargedAt,
      lastSwappedAt: row.lastSwappedAt,
      updatedAt: row.updatedAt,
    }));
  }

  if (scope === "battery-swaps.read") {
    const rows = await BatterySwap.find({ ...(after ? { swapId: { $gt: after } } : {}) })
      .select("swapId hubId hubName vehicleId batteryOutId batteryInId batteryOutPercentage batteryInPercentage status createdAt updatedAt")
      .sort({ swapId: 1 })
      .limit(limit + 1)
      .lean();
    return rows.map((row) => ({
      swapId: row.swapId,
      hubId: row.hubId,
      hub: row.hubName,
      vehicleId: row.vehicleId,
      batteryOutId: row.batteryOutId,
      batteryInId: row.batteryInId,
      batteryOutPercentage: row.batteryOutPercentage,
      batteryInPercentage: row.batteryInPercentage,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  // No rider identity, KYC, phone, payment, wallet, or agreement data is exposed by this API.
  return [];
}

function cursorValue(scope: PublicScope, row: Record<string, unknown>) {
  if (scope === "telemetry.read") return String(row.vehicleId || "");
  if (scope === "battery.read") return String(row.batteryId || "");
  if (scope === "battery-swaps.read") return String(row.swapId || "");
  return String(row.vehicleId || "");
}

export async function GET(req: Request) {
  try {
    const authorization = String(req.headers.get("authorization") || "");
    const token = authorization.match(/^Bearer\s+(evd_live_[A-Za-z0-9_-]{30,})$/)?.[1] || "";
    if (!token) return NextResponse.json({ success: false, message: "Valid vendor bearer token required." }, { status: 401 });

    await connectDB();
    const prefix = token.slice(0, 20);
    const grant = await ExternalDataAccess.findOne({
      tokenPrefix: prefix,
      status: "Approved",
      expiresAt: { $gt: new Date() },
    }).select("vendorName grantedScopes tokenHash");
    const suppliedHash = createHash("sha256").update(token).digest("hex");
    if (!grant || !timingSafeStringEqual(String(grant.tokenHash || ""), suppliedHash)) {
      return NextResponse.json({ success: false, message: "Vendor access is invalid, expired, or revoked." }, { status: 401 });
    }

    if (!(await rateLimitAllowed(`vendor-data:${String(grant._id)}:${clientIp(req)}`, 60, 60 * 1000))) {
      return NextResponse.json({ success: false, message: "Vendor API rate limit exceeded." }, { status: 429 });
    }

    const url = new URL(req.url);
    const scope = url.searchParams.get("scope") as PublicScope | null;
    if (!scope || !(EXTERNAL_DATA_SCOPES as readonly string[]).includes(scope)) {
      return NextResponse.json({ success: false, message: "Request one supported scope: fleet.read, telemetry.read, battery.read, or battery-swaps.read." }, { status: 400 });
    }
    if (!grant.grantedScopes.includes(scope)) {
      return NextResponse.json({ success: false, message: "This vendor token is not approved for the requested scope." }, { status: 403 });
    }

    const limit = limitFrom(url.searchParams.get("limit"));
    const after = String(url.searchParams.get("after") || "").slice(0, 100);
    const allRows = await getRows(scope, limit, after);
    const hasMore = allRows.length > limit;
    const data = allRows.slice(0, limit) as Array<Record<string, unknown>>;

    // Fail closed: no external data is returned unless the access event is recorded.
    await AuditLog.create({
      actor: `vendor:${grant.vendorName}`,
      action: "EXTERNAL_DATA_API_READ",
      entity: "ExternalDataAccess",
      entityId: String(grant._id),
      detail: `scope=${scope}; rows=${data.length}`,
    });
    await ExternalDataAccess.updateOne(
      { _id: grant._id, status: "Approved", expiresAt: { $gt: new Date() } },
      { $set: { lastUsedAt: new Date() }, $inc: { useCount: 1 } }
    );

    return NextResponse.json({
      success: true,
      scope,
      vendor: grant.vendorName,
      count: data.length,
      nextCursor: hasMore && data.length ? cursorValue(scope, data[data.length - 1]) : null,
      data,
    }, { headers: { "Cache-Control": "no-store, private", Pragma: "no-cache" } });
  } catch (error) {
    console.error("VENDOR DATA API:", error);
    return NextResponse.json({ success: false, message: "Vendor data request could not be completed." }, { status: 503 });
  }
}
