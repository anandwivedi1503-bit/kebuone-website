import { isAdminAuthenticated,
  requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Battery from "@/models/Battery";
import Vehicle from "@/models/Vehicle";
import { applyHubScope, resolveHubScope } from "@/lib/staffHubScope";
import {
  applyCreatedCursor,
  listResponse,
  listResponseFromPage,
  parseListQuery,
  withNextCursor,
} from "@/lib/listQuery";

export async function GET(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.batteries);
    if (gate.error) return gate.error;
    await connectDB();
    const { page, limit, skip, cursor } = parseListQuery(req);
    const vehiclePackCursor = new URL(req.url).searchParams.get("vehicleCursor") || "";

    const notDeleted = {
      $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
    };
    const hubs = await resolveHubScope(gate.session);
    const vehicleQuery = applyHubScope({ ...notDeleted }, hubs, ["currentHub"]);
    const scopedVehicleIds = hubs
      ? (await Vehicle.distinct("vehicleId", vehicleQuery)).map((id) =>
          String(id || "").trim()
        )
      : null;
    const batteryQuery = scopedVehicleIds
      ? {
          $and: [
            notDeleted,
            {
              $or: [
                { hubId: { $in: hubs || [] } },
                {
                  vehicleId: {
                    $in: scopedVehicleIds.length ? scopedVehicleIds : ["__none__"],
                  },
                },
              ],
            },
          ],
        }
      : notDeleted;
    const summaryFilter = { ...batteryQuery };
    applyCreatedCursor(batteryQuery, cursor);
    const vehiclePackFilter = applyHubScope(
      {
        $and: [notDeleted, { currentBatteryId: { $type: "string", $nin: ["", null] } }],
      },
      hubs,
      ["currentHub"]
    );
    applyCreatedCursor(vehiclePackFilter, vehiclePackCursor);

    const [batteryRows, vehiclePackRows, summaryRows] = await Promise.all([
      Battery.find(batteryQuery)
        .sort({ createdAt: -1, _id: -1 })
        .skip(cursor ? 0 : skip)
        .limit(limit + 1)
        .lean(),
      Vehicle.find(vehiclePackFilter)
        .select("vehicleId batteryPercentage batteryReadingAt batteryReadingSource vehicleStatus currentHub currentBatteryId createdAt _id")
        .sort({ createdAt: -1, _id: -1 })
        .skip(vehiclePackCursor ? 0 : skip)
        .limit(limit + 1)
        .lean(),
      cursor || vehiclePackCursor ? Promise.resolve([]) : Battery.aggregate([
        { $match: summaryFilter },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            ready: { $sum: { $cond: [{ $eq: ["$status", "READY"] }, 1, 0] } },
            charging: { $sum: { $cond: [{ $eq: ["$status", "CHARGING"] }, 1, 0] } },
            inVehicle: { $sum: { $cond: [{ $eq: ["$status", "IN-VEHICLE"] }, 1, 0] } },
            maintenance: { $sum: { $cond: [{ $eq: ["$status", "MAINTENANCE"] }, 1, 0] } },
            averageCharge: { $avg: { $cond: [{ $eq: [{ $type: "$chargeReadingAt" }, "date"] }, "$chargePercentage", null] } },
            averageHealth: { $avg: { $cond: [{ $eq: [{ $type: "$healthReadingAt" }, "date"] }, "$batteryHealth", null] } },
            replacementNeeded: {
              $sum: {
                $cond: [
                  { $and: [{ $isNumber: "$batteryHealth" }, { $eq: [{ $type: "$healthReadingAt" }, "date"] }, { $lt: ["$batteryHealth", 50] }] },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
    ]);
    const hasMoreBatteries = batteryRows.length > limit;
    const batteries = hasMoreBatteries ? batteryRows.slice(0, limit) : batteryRows;

    const batteryIds = batteries
      .map((battery) => String(battery.batteryId || "").trim().toUpperCase())
      .filter(Boolean);
    const vehicleIds = batteries
      .map((battery) => String(battery.vehicleId || "").trim())
      .filter(Boolean);
    const relatedVehicles = batteryIds.length || vehicleIds.length
      ? await Vehicle.find(
          applyHubScope(
            {
              $or: [
                { currentBatteryId: { $in: batteryIds.length ? batteryIds : ["__none__"] } },
                { vehicleId: { $in: vehicleIds.length ? vehicleIds : ["__none__"] } },
              ],
            },
            hubs,
            ["currentHub"]
          )
        )
          .select("vehicleId batteryPercentage batteryReadingAt batteryReadingSource vehicleStatus currentHub currentBatteryId")
          .lean()
      : [];
    const vehiclePacks = vehiclePackRows.length > limit
      ? vehiclePackRows.slice(0, limit)
      : vehiclePackRows;
    const fittedPackIds = Array.from(
      new Set(vehiclePacks.map((vehicle) => String(vehicle.currentBatteryId || "").trim().toUpperCase()).filter(Boolean))
    );
    const registeredPackRows = fittedPackIds.length
      ? await Battery.find({
          batteryId: { $in: fittedPackIds },
          $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
        })
          .select("batteryId")
          .lean()
      : [];
    const registeredPackIds = new Set(
      registeredPackRows.map((battery) => String(battery.batteryId || "").trim().toUpperCase())
    );
    const untrackedVehiclePacks = vehiclePacks
      .filter((vehicle) => !registeredPackIds.has(String(vehicle.currentBatteryId || "").trim().toUpperCase()))
      .map((vehicle) => ({
        _id: `vehicle-pack-${vehicle.vehicleId}`,
        batteryId: String(vehicle.currentBatteryId || "").trim().toUpperCase(),
        hubName: vehicle.currentHub || "",
        vehicleId: vehicle.vehicleId,
        chargePercentage: !vehicle.batteryReadingAt || vehicle.batteryPercentage == null ? null : Number(vehicle.batteryPercentage),
        batteryHealth: undefined,
        chargeReadingAt: vehicle.batteryReadingAt || null,
        chargeReadingSource: vehicle.batteryReadingSource || "",
        healthReadingAt: null,
        healthReadingSource: "",
        cycleCount: 0,
        status: "IN-VEHICLE",
        fromVehicle: true,
        createdAt: vehicle.createdAt,
        vehicleBatteryPercentage: !vehicle.batteryReadingAt || vehicle.batteryPercentage == null ? null : Number(vehicle.batteryPercentage),
        vehicleBatteryReadingAt: vehicle.batteryReadingAt || null,
        vehicleBatteryReadingSource: vehicle.batteryReadingSource || "",
        vehicleStatus: vehicle.vehicleStatus || "",
        vehicleHub: vehicle.currentHub || "",
        vehiclePackId: vehicle.currentBatteryId || "",
      }));
    const vehicleMap = new Map(relatedVehicles.map((row) => [String(row.vehicleId), row]));
    const vehicleByPack = new Map(
      relatedVehicles
        .filter((row) => String(row.currentBatteryId || "").trim())
        .map((row) => [String(row.currentBatteryId).toUpperCase(), row])
    );

    const data: Array<Record<string, unknown>> = batteries.map((battery) => {
      const vehicle =
        vehicleMap.get(String(battery.vehicleId || "")) ||
        vehicleByPack.get(String(battery.batteryId || "").toUpperCase());
      const onScooter =
        String(battery.status || "") === "IN-VEHICLE" || Boolean(battery.vehicleId);
      const charge = onScooter && vehicle
        ? !vehicle.batteryReadingAt || vehicle.batteryPercentage == null ? null : Number(vehicle.batteryPercentage)
        : !battery.chargeReadingAt || battery.chargePercentage == null ? null : Number(battery.chargePercentage);
      return {
        ...battery,
        chargePercentage: charge,
        batteryHealth: battery.healthReadingAt ? battery.batteryHealth : null,
        chargeReadingAt: onScooter && vehicle ? vehicle.batteryReadingAt || null : battery.chargeReadingAt || null,
        chargeReadingSource: onScooter && vehicle ? vehicle.batteryReadingSource || "" : battery.chargeReadingSource || "",
        vehicleId: battery.vehicleId || vehicle?.vehicleId || "",
        vehicleBatteryPercentage: !vehicle?.batteryReadingAt || vehicle.batteryPercentage == null ? null : Number(vehicle.batteryPercentage),
        vehicleBatteryReadingAt: vehicle?.batteryReadingAt || null,
        vehicleBatteryReadingSource: vehicle?.batteryReadingSource || "",
        vehicleStatus: vehicle?.vehicleStatus || "",
        vehicleHub: vehicle?.currentHub || "",
        vehiclePackId: vehicle?.currentBatteryId || "",
      };
    });

    const payload = listResponse(
      data,
      (cursor ? 0 : skip) + batteries.length + (hasMoreBatteries ? 1 : 0),
      cursor ? 1 : page,
      limit
    );
    const vehiclePackPayload = listResponseFromPage(
      vehiclePackRows,
      vehiclePackCursor ? 1 : page,
      limit
    );
    return NextResponse.json({
      ...withNextCursor(
        payload,
        batteries[batteries.length - 1] as
          | { createdAt?: unknown; _id?: unknown }
          | undefined
      ),
      vehiclePacks: untrackedVehiclePacks,
      vehiclePagination: withNextCursor(
        vehiclePackPayload,
        vehiclePackPayload.data[vehiclePackPayload.data.length - 1] as
          | { createdAt?: unknown; _id?: unknown }
          | undefined
      ).pagination,
      ...(cursor || vehiclePackCursor ? {} : { summary: summaryRows[0] || {
        total: 0,
        ready: 0,
        charging: 0,
        inVehicle: 0,
        maintenance: 0,
        averageCharge: null,
        averageHealth: null,
        replacementNeeded: 0,
      } }),
    });
  } catch (error) {
    return NextResponse.json({
      success: false,
    });
  }
}

export async function POST(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.batteries);
    if (gate.error) return gate.error;
    await connectDB();

    const body = await req.json();
    const observedCharge = Number(body.chargePercentage);
    const observedHealth = body.batteryHealth === undefined || body.batteryHealth === null || body.batteryHealth === ""
      ? undefined
      : Number(body.batteryHealth);
    if (
      body.chargePercentage === undefined ||
      body.chargePercentage === null ||
      String(body.chargePercentage).trim() === "" ||
      !Number.isFinite(observedCharge) ||
      observedCharge < 0 ||
      observedCharge > 100
    ) {
      return NextResponse.json(
        { success: false, message: "Enter a measured charge between 0 and 100 before adding a battery pack." },
        { status: 400 }
      );
    }
    if (observedHealth !== undefined && (!Number.isFinite(observedHealth) || observedHealth < 0 || observedHealth > 100)) {
      return NextResponse.json(
        { success: false, message: "Battery health must be between 0 and 100." },
        { status: 400 }
      );
    }

    const batteryId = String(body.batteryId || "").trim().toUpperCase();
    const linkedVehicleId = String(body.vehicleId || "").trim().toUpperCase();
    if (!batteryId) {
      return NextResponse.json({ success: false, message: "Battery ID is required." }, { status: 400 });
    }
    type LinkedVehicleRecord = { vehicleId: string; currentBatteryId?: string };
    let linkedVehicle: LinkedVehicleRecord | null = null;
    if (linkedVehicleId) {
      if (String(body.status || "") !== "IN-VEHICLE") {
        return NextResponse.json(
          { success: false, message: "A pack assigned to a scooter must use IN-VEHICLE status." },
          { status: 400 }
        );
      }
      const foundVehicle = await Vehicle.findOne({
        vehicleId: linkedVehicleId,
        isDeleted: { $ne: true },
      }).select("vehicleId currentBatteryId").lean() as LinkedVehicleRecord | null;
      if (!foundVehicle) {
        return NextResponse.json({ success: false, message: "Scooter not found." }, { status: 404 });
      }
      linkedVehicle = foundVehicle;
      if (
        linkedVehicle.currentBatteryId &&
        String(linkedVehicle.currentBatteryId).trim().toUpperCase() !== batteryId
      ) {
        return NextResponse.json(
          { success: false, message: "This scooter already has another battery ID linked. Record a swap to replace it." },
          { status: 409 }
        );
      }
    }

    const existing = await Battery.findOne({
  batteryId,
});

if (existing) {
  return NextResponse.json(
    {
      success: false,
      message: "Battery ID already exists.",
    },
    { status: 409 }
  );
}

    const now = new Date();
    delete body.chargeReadingAt;
    delete body.chargeReadingSource;
    delete body.healthReadingAt;
    delete body.healthReadingSource;
    const payload = {
      ...body,
      batteryHealth: observedHealth,
      chargeReadingAt: now,
      chargeReadingSource: "STAFF_INSPECTION",
      ...(observedHealth !== undefined
        ? { healthReadingAt: now, healthReadingSource: "STAFF_INSPECTION" }
        : {}),
    };
    const battery = await Battery.create({ ...payload, batteryId, ...(linkedVehicleId ? { vehicleId: linkedVehicleId } : {}) });
    if (linkedVehicle) {
      await Vehicle.updateOne(
        { vehicleId: linkedVehicleId },
        {
          $set: {
            currentBatteryId: batteryId,
            batteryPercentage: observedCharge,
            batteryReadingAt: now,
            batteryReadingSource: "STAFF_INSPECTION",
          },
        }
      );
    }

    return NextResponse.json({
      success: true,
      data: battery,
    });
  } catch (error) {
    return NextResponse.json({
      success: false,
    });
  }
}
