import {
  getAdminSession,
  isAdminAuthenticated,
  requireAdminDashboards,
  sessionHasAnyDashboard,
  unauthorizedResponse,
} from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";

import Vehicle from "@/models/Vehicle";
import { allocateVehicleStickerCode } from "@/lib/allocateVehicleStickerCode";
import { withVehicleStickerCodes } from "@/lib/vehicleStickerCode";
import Hub, {
  IHub,
} from "@/models/Hub";
import {
  CATALOG_RATES,
  COMPANY_SECURITY_DEPOSIT,
  MINIMUM_SECURITY_DEPOSIT,
  catalogRate,
  rtoDailyRate,
  rtoTenureMonths,
} from "@/lib/rentalPlans";
import { applyHubScope, resolveHubScope } from "@/lib/staffHubScope";
import {
  effectiveGpsStatus,
  hasRecentVehiclePing,
  VEHICLE_ONLINE_WINDOW_MS,
} from "@/lib/vehicleTelemetry";
import {
  applyCreatedCursor,
  listResponseFromPage,
  parseListQuery,
  withNextCursor,
} from "@/lib/listQuery";
import { maybeSweepUnpaidBookings } from "@/lib/jobs/releaseUnpaidBookings";

const registrationTypes = [
  "RTO",
  "Non-RTO",
];

const vehicleTypes = [
  "Electric Scooter",
  "Electric Bike",
  "Delivery Bike",
];

const batteryTypes = [
  "Chargeable",
  "Swappable",
];

const newVehicleStatuses = ["Available", "Maintenance"] as const;

function clean(value: unknown) {
  return String(value ?? "").trim();
}

function upper(value: unknown) {
  return clean(value).toUpperCase();
}

function optionalDate(value: unknown) {
  const text = clean(value);

  if (!text) {
    return undefined;
  }

  const date = new Date(text);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date;
}

function numberOrDefault(
  value: unknown,
  defaultValue: number
) {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return defaultValue;
  }

  const numberValue = Number(value);

  return Number.isFinite(numberValue)
    ? numberValue
    : NaN;
}

export async function POST(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.vehiclesWrite);
    if (gate.error) return gate.error;

    await connectDB();

    const body = await req.json();

    const vehicleId = upper(body.vehicleId);
    const registrationNumber =
      upper(body.registrationNumber);

    const chassisNumber =
      upper(body.chassisNumber);
    const color = clean(body.color || body.vehicleColor);

    const vehicleModel =
      clean(body.vehicleModel);

    const vehicleColor = clean(body.vehicleColor || body.color);
    const controllerNumber = upper(body.controllerNumber);

    const requestedHub =
      upper(body.currentHub);

    const registrationType =
      clean(body.registrationType || "RTO");

    const vehicleType =
      clean(
        body.vehicleType ||
          "Electric Scooter"
      );

    const batteryType =
      clean(
        body.batteryType ||
          "Chargeable"
      );

    const errors: string[] = [];
    const vehicleStatus = clean(body.vehicleStatus || "Available");

    if (!newVehicleStatuses.includes(vehicleStatus as (typeof newVehicleStatuses)[number])) {
      errors.push("New vehicles can start as Available or Maintenance.");
    }

    if (vehicleId.length < 3) {
      errors.push(
        "Vehicle ID is required."
      );
    }

    if (registrationNumber.length < 3) {
      errors.push(
        "Registration Number is required."
      );
    }

    if (chassisNumber.length < 5) {
      errors.push(
        "Valid chassis number is required."
      );
    }

    if (vehicleModel.length < 2) {
      errors.push(
        "Vehicle Model is required."
      );
    }
    if (color.length > 80) errors.push("Color must be 80 characters or fewer.");
    if (vehicleColor.length > 40) errors.push("Vehicle color must be 40 characters or fewer.");
    if (controllerNumber.length > 80) errors.push("Controller number must be 80 characters or fewer.");

    if (!requestedHub) {
      errors.push(
        "Current Hub is required."
      );
    }

    if (
      !registrationTypes.includes(
        registrationType
      )
    ) {
      errors.push(
        "Invalid registration type."
      );
    }

    if (
      !vehicleTypes.includes(
        vehicleType
      )
    ) {
      errors.push(
        "Invalid vehicle type."
      );
    }

    if (
      !batteryTypes.includes(
        batteryType
      )
    ) {
      errors.push(
        "Invalid battery type."
      );
    }

    // Battery state comes from the authenticated device, never a registration form.
    const batteryPercentage = null;

    const hourlyRate =
      numberOrDefault(
        body.hourlyRate,
        CATALOG_RATES.Hourly
      );

    const dailyRate =
      numberOrDefault(
        body.dailyRate,
        CATALOG_RATES.Daily
      );

    const weeklyRate =
      numberOrDefault(
        body.weeklyRate,
        CATALOG_RATES.Weekly
      );

    const monthlyRate =
      numberOrDefault(
        body.monthlyRate,
        CATALOG_RATES.Monthly
      );

    const securityDeposit =
      numberOrDefault(
        body.securityDeposit,
        COMPANY_SECURITY_DEPOSIT
      );

    const rentToOwnDailyRate =
      numberOrDefault(
        body.rentToOwnDailyRate,
        rtoDailyRate()
      );

    const rentToOwnMonths =
      numberOrDefault(
        body.rentToOwnMonths,
        rtoTenureMonths()
      );

    const odometer =
      numberOrDefault(
        body.odometer,
        0
      );

    if (
      !Number.isFinite(hourlyRate) ||
      hourlyRate < 0
    ) {
      errors.push(
        "Hourly rate must be valid."
      );
    }

    if (
      !Number.isFinite(dailyRate) ||
      dailyRate < 0
    ) {
      errors.push(
        "Daily rate must be valid."
      );
    }

    if (
      !Number.isFinite(weeklyRate) ||
      weeklyRate < 0
    ) {
      errors.push(
        "Weekly rate must be valid."
      );
    }

    if (
      !Number.isFinite(monthlyRate) ||
      monthlyRate < 0
    ) {
      errors.push(
        "Monthly rate must be valid."
      );
    }

    if (
      !Number.isFinite(securityDeposit) ||
      securityDeposit < MINIMUM_SECURITY_DEPOSIT
    ) {
      errors.push(
        "Security deposit must be at least ₹1,500."
      );
    }

    if (
      !Number.isFinite(odometer) ||
      odometer < 0
    ) {
      errors.push(
        "Odometer must be valid."
      );
    }

    // GPS state must come from an authenticated device ping, never the form.
    const gpsStatus = "OFFLINE";

    const lastServiceDate =
      optionalDate(
        body.lastServiceDate
      );

    const insuranceExpiry =
      optionalDate(
        body.insuranceExpiry
      );

    const fitnessExpiry =
      optionalDate(
        body.fitnessExpiry
      );

    const pollutionExpiry =
      optionalDate(
        body.pollutionExpiry
      );

    if (
      lastServiceDate === null ||
      insuranceExpiry === null ||
      fitnessExpiry === null ||
      pollutionExpiry === null
    ) {
      errors.push(
        "One or more vehicle dates are invalid."
      );
    }

    if (errors.length > 0) {
      return NextResponse.json(
        {
          success: false,
          errors,
        },
        { status: 400 }
      );
    }

    /*
     * Resolve hub by either Hub Code or Hub Name.
     *
     * New vehicles always store hubCode.
     */
    const hub = await Hub.findOne({
      isDeleted: false,
      status: {
        $in: [
          "Active",
          "Maintenance",
        ],
      },
      $or: [
        {
          hubCode:
            requestedHub,
        },
        {
          hubName:
            clean(body.currentHub),
        },
      ],
   }).lean<IHub | null>();

    if (!hub) {
      return NextResponse.json(
        {
          success: false,
          errors: [
            "Selected hub does not exist or is not operational.",
          ],
        },
        { status: 400 }
      );
    }

    /*
     * Prevent duplicate vehicle records.
     */
    const existingVehicle =
      await Vehicle.findOne({
        $or: [
          { vehicleId },
          {
            registrationNumber,
          },
          {
            chassisNumber,
          },
        ],
      }).lean();

    if (existingVehicle) {
      return NextResponse.json(
        {
          success: false,
          errors: [
            "Vehicle ID, Registration Number, or Chassis Number already exists.",
          ],
        },
        { status: 409 }
      );
    }

    /*
     * Only explicitly allowed fields
     * are written to MongoDB.
     */
    let vehicle: Awaited<ReturnType<typeof Vehicle.create>> | null = null;
    for (let attempt = 0; attempt < 5 && !vehicle; attempt += 1) {
      const stickerCode = await allocateVehicleStickerCode(chassisNumber);
      try {
        vehicle = await Vehicle.create({
        vehicleId,

        registrationNumber,

        registrationType,

        chassisNumber,
        stickerCode,
        color,
        controllerNumber,

        vehicleType,

        vehicleModel,

        vehicleColor,

        batteryType,

        hourlyRate,

        dailyRate,

        weeklyRate,

        monthlyRate,

        rentToOwnDailyRate,

        rentToOwnMonths,

        securityDeposit,

        odometer,

        batteryPercentage,

        gpsStatus,

        lockStatus: "Locked",

        /*
         * ALWAYS store Hub Code.
         */
        currentHub:
          hub.hubCode,

        vehicleStatus,

        /*
         * Operational assignment is
         * controlled by future booking/
         * assignment modules.
         */
        assignedRider: "",

        currentBookingId: "",

        currentRiderId: "",

        pickupOTPVerified:
          false,

        isActive: true,

        isDeleted: false,

        remarks:
          clean(body.remarks),

        lastServiceDate,

        insuranceExpiry,

        fitnessExpiry,

        pollutionExpiry,

        updatedBy: "Admin",
      });
      } catch (error) {
        const mongoError = error as {
          code?: number;
          keyPattern?: Record<string, unknown>;
          keyValue?: Record<string, unknown>;
        };
        const stickerCollision =
          mongoError.code === 11000 &&
          Boolean(mongoError.keyPattern?.stickerCode || mongoError.keyValue?.stickerCode);
        if (stickerCollision && attempt < 4) continue;
        if (mongoError.code === 11000) {
          return NextResponse.json(
            { success: false, errors: ["Vehicle ID, registration number, chassis number, or sticker code already exists."] },
            { status: 409 }
          );
        }
        throw error;
      }
    }

    if (!vehicle) {
      return NextResponse.json(
        { success: false, message: "Could not allocate a unique scooter sticker code." },
        { status: 503 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message:
          "Vehicle created successfully.",
        data: vehicle,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error(
      "VEHICLE CREATE ERROR:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          "Failed to create vehicle.",
      },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  try {
    await connectDB();
      await maybeSweepUnpaidBookings();

    const session = await getAdminSession();
    const isAdmin = sessionHasAnyDashboard(
      session,
      ...API_DASHBOARDS.vehiclesRead
    );

    if (isAdmin) {
      const filter: Record<string, unknown> = {
        $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
      };
      applyHubScope(filter, await resolveHubScope(session), ["currentHub"]);
      const { page, limit, skip, cursor } = parseListQuery(req);
      const query = new URL(req.url).searchParams;
      const pageRequested = query.has("limit") || query.has("page") || query.has("cursor");
      const pageLimit = pageRequested ? limit : 500;
      const summaryFilter = { ...filter };
      applyCreatedCursor(filter, cursor);
      const freshSince = new Date(Date.now() - 15 * 60 * 1000);
      const [vehicleRows, summaryRows] = await Promise.all([
        Vehicle.find(filter)
        .sort({
          createdAt: -1,
          _id: -1,
        })
        .skip(cursor ? 0 : skip)
        .limit(pageLimit + 1)
        .lean(),
        cursor ? Promise.resolve([]) : Vehicle.aggregate([
          {
            $match: summaryFilter,
          },
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              available: { $sum: { $cond: [{ $eq: ["$vehicleStatus", "Available"] }, 1, 0] } },
              inRide: { $sum: { $cond: [{ $eq: ["$vehicleStatus", "In Ride"] }, 1, 0] } },
              maintenance: { $sum: { $cond: [{ $eq: ["$vehicleStatus", "Maintenance"] }, 1, 0] } },
              damaged: { $sum: { $cond: [{ $eq: ["$vehicleStatus", "Damaged"] }, 1, 0] } },
              lowBattery: { $sum: { $cond: [{ $and: [{ $gte: ["$batteryReadingAt", freshSince] }, { $lt: ["$batteryPercentage", 20] }] }, 1, 0] } },
              rto: { $sum: { $cond: [{ $eq: ["$registrationType", "RTO"] }, 1, 0] } },
              online: { $sum: { $cond: [{ $and: [{ $gte: ["$lastPingTime", freshSince] }, { $eq: [{ $toUpper: { $ifNull: ["$gpsStatus", ""] } }, "ONLINE"] }] }, 1, 0] } },
              locked: { $sum: { $cond: [{ $and: [{ $gte: ["$lastPingTime", freshSince] }, { $eq: [{ $toUpper: { $ifNull: ["$lockStatus", ""] } }, "LOCKED"] }] }, 1, 0] } },
            },
          },
        ]),
      ]);
      const rowsWithStickerCodes = withVehicleStickerCodes(vehicleRows);
      const payload = listResponseFromPage(
        rowsWithStickerCodes.map((vehicle) => {
          const telemetryFresh = hasRecentVehiclePing(vehicle.lastPingTime);
          const batteryReadingFresh = hasRecentVehiclePing(vehicle.batteryReadingAt);
          return {
            ...vehicle,
            gpsStatus: effectiveGpsStatus(vehicle.gpsStatus, vehicle.lastPingTime),
            telemetryFresh,
            batteryPercentage: batteryReadingFresh ? vehicle.batteryPercentage : null,
            currentLatitude: telemetryFresh ? vehicle.currentLatitude : null,
            currentLongitude: telemetryFresh ? vehicle.currentLongitude : null,
            hourlyRate: catalogRate("Hourly", vehicle.hourlyRate),
            dailyRate: catalogRate("Daily", vehicle.dailyRate),
            weeklyRate: catalogRate("Weekly", vehicle.weeklyRate),
            monthlyRate: catalogRate("Monthly", vehicle.monthlyRate),
            rentToOwnDailyRate: rtoDailyRate(vehicle.rentToOwnDailyRate),
            rentToOwnMonths: rtoTenureMonths(vehicle.rentToOwnMonths),
          };
        }),
        cursor ? 1 : page,
        pageLimit
      );
      const response = pageRequested
        ? withNextCursor(
            payload,
            payload.data[payload.data.length - 1] as
              | { createdAt?: unknown; _id?: unknown }
              | undefined
          )
        : { ...payload, pagination: undefined };

      return NextResponse.json({
        ...response,
        data: response.data,
        ...(cursor ? {} : { summary: summaryRows[0] || {
          total: 0,
          available: 0,
          inRide: 0,
          maintenance: 0,
          lowBattery: 0,
          rto: 0,
          online: 0,
          locked: 0,
        } }),
      });
    }

    /*
     * Public / rider-facing vehicle
     * availability. Optional city/hub keeps Book EV fast
     * when many cities are live. No params = same as before.
     */
    const { searchParams } = new URL(req.url);
    const cityFilter = clean(searchParams.get("city"));
    const hubFilter = clean(searchParams.get("hub") || searchParams.get("currentHub")).toUpperCase();
    if (cityFilter && cityFilter.toLowerCase() !== "lucknow") {
      return NextResponse.json({ success: true, data: [] });
    }
    const publicLucknowHubCodes = (
      await Hub.distinct("hubCode", {
        status: "Active",
        city: /^Lucknow$/i,
        $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
      })
    )
      .map((code) => String(code || "").trim().toUpperCase())
      .filter(Boolean);
    if (
      publicLucknowHubCodes.length === 0 ||
      (hubFilter && !publicLucknowHubCodes.includes(hubFilter))
    ) {
      return NextResponse.json({ success: true, data: [] });
    }
    const availability: Record<string, unknown>[] = [
      {
        $or: [
          { isDeleted: false },
          { isDeleted: { $exists: false } },
        ],
      },
      {
        $or: [
          { isActive: true },
          { isActive: { $exists: false } },
        ],
      },
      {
        $or: [
          { vehicleStatus: "Available" },
          { vehicleStatus: "available" },
        ],
      },
      { currentBookingId: { $in: ["", null] } },
      { assignedRider: { $in: ["", null] } },
      // The yard's Available status is the sole booking-readiness signal.
      // Battery Smart is the battery source; missing Nexular telemetry does not
      // hide a scooter or block booking.
    ];
    if (hubFilter) {
      availability.push({ currentHub: hubFilter });
    } else {
      availability.push({
        currentHub: { $in: publicLucknowHubCodes },
      });
    }

    const vehicles =
      await Vehicle.find({
        $and: availability,
      })
        .select(
          [
            "vehicleId",
            "stickerCode",
            "chassisNumber",
            "registrationNumber",
            "vehicleType",
            "vehicleModel",
            "color",
            "vehicleColor",
            "batteryType",
            "registrationType",
            "hourlyRate",
            "dailyRate",
            "weeklyRate",
            "monthlyRate",
            "rentToOwnDailyRate",
            "rentToOwnMonths",
            "securityDeposit",
            "batteryPercentage",
            "batteryReadingAt",
            "batteryReadingSource",
            "lastPingTime",
            "currentHub",
            "vehicleStatus",
          ].join(" ")
        )
        .sort({
          createdAt: -1,
        })
        .limit(500)
        .lean();

    return NextResponse.json({
      success: true,
      data: withVehicleStickerCodes(vehicles).map((vehicle) => {
        const telemetryFresh = hasRecentVehiclePing(vehicle.lastPingTime);
        const batteryReadingFresh = hasRecentVehiclePing(vehicle.batteryReadingAt);
        const { lastPingTime: _lastPingTime, ...publicVehicle } = vehicle;
        return {
          ...publicVehicle,
          telemetryFresh,
          gpsStatus: effectiveGpsStatus(vehicle.gpsStatus, vehicle.lastPingTime),
          batteryPercentage: batteryReadingFresh ? vehicle.batteryPercentage : null,
          currentLatitude: telemetryFresh ? vehicle.currentLatitude : null,
          currentLongitude: telemetryFresh ? vehicle.currentLongitude : null,
          hourlyRate: catalogRate("Hourly", vehicle.hourlyRate),
          dailyRate: catalogRate("Daily", vehicle.dailyRate),
          weeklyRate: catalogRate("Weekly", vehicle.weeklyRate),
          monthlyRate: catalogRate("Monthly", vehicle.monthlyRate),
          rentToOwnDailyRate: rtoDailyRate(vehicle.rentToOwnDailyRate),
          rentToOwnMonths: rtoTenureMonths(vehicle.rentToOwnMonths),
        };
      }),
    });
  } catch (error) {
    console.error(
      "VEHICLE GET ERROR:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          "Failed to fetch vehicles.",
      },
      { status: 500 }
    );
  }
}
