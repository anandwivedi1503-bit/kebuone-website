import mongoose from "mongoose";
import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import {
  batterySwapDayRange,
  batterySwapDayRecordFilter,
  batterySwapEntitlement,
  batterySwapUsageCount,
} from "@/lib/batterySwapEntitlement";
import {
  abortOptionalTransaction,
  commitOptionalTransaction,
  isMongoTransactionUnsupported,
  sessionOpts,
  startOptionalTransaction,
} from "@/lib/mongoTransaction";
import {
  applyHubScope,
  hubForbiddenResponse,
  resolveHubScope,
  staffCanAccessBooking,
} from "@/lib/staffHubScope";
import { writeAudit } from "@/lib/writeAudit";
import {
  applyCreatedCursor,
  listResponseFromPage,
  parseListQuery,
  withNextCursor,
} from "@/lib/listQuery";
import Battery from "@/models/Battery";
import BatterySwap from "@/models/BatterySwap";
import BatteryEvidence from "@/models/BatteryEvidence";
import Booking from "@/models/Booking";
import Vehicle from "@/models/Vehicle";
import { uploadBatteryEvidenceImage } from "@/lib/batteryEvidenceUpload";

export async function GET(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.swaps);
    if (gate.error) return gate.error;
    if (!gate.session) return unauthorizedResponse();
    await connectDB();

    const filter = applyHubScope(
      {},
      await resolveHubScope(gate.session),
      ["hubId"]
    );
    const { page, limit, skip, cursor } = parseListQuery(req);
    const summaryFilter = { ...filter };
    applyCreatedCursor(filter, cursor);
    const [swaps, summaryRows] = await Promise.all([
      BatterySwap.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(cursor ? 0 : skip)
        .limit(limit + 1)
        .lean(),
      cursor ? Promise.resolve([]) : BatterySwap.aggregate([
        { $match: summaryFilter },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] } },
            pending: { $sum: { $cond: [{ $eq: ["$status", "PENDING"] }, 1, 0] } },
          },
        },
      ]),
    ]);
    const verifiedSwapRows = swaps.map((swap) => ({
      ...swap,
      batteryOutPercentage: swap.batteryReadingsObservedAt && swap.batteryReadingsSource
        ? swap.batteryOutPercentage
        : null,
      batteryInPercentage: swap.batteryReadingsObservedAt && swap.batteryReadingsSource
        ? swap.batteryInPercentage
        : null,
    }));
    const payload = listResponseFromPage(verifiedSwapRows, cursor ? 1 : page, limit);

    return NextResponse.json({
      ...withNextCursor(
        payload,
        payload.data[payload.data.length - 1] as
          | { createdAt?: unknown; _id?: unknown }
          | undefined
      ),
      ...(cursor ? {} : { summary: summaryRows[0] || { total: 0, completed: 0, pending: 0 } }),
    });
  } catch {
    return NextResponse.json(
      {
        success: false,
        message: "Failed to fetch battery swaps.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;

  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.swaps);
    if (gate.error) return gate.error;
    if (!gate.session) return unauthorizedResponse();
    await connectDB();

    let body: Record<string, unknown>;
    let batteryOutPhoto: FormDataEntryValue | null = null;
    let batteryInPhoto: FormDataEntryValue | null = null;
    let meterPhoto: FormDataEntryValue | null = null;
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      body = {};
      for (const [key, value] of form.entries()) {
        if (value instanceof File) continue;
        body[key] = value;
      }
      batteryOutPhoto = form.get("batteryOutPhoto");
      batteryInPhoto = form.get("batteryInPhoto");
      meterPhoto = form.get("meterPhoto");
    } else {
      body = await req.json();
    }
    const hasAnyEvidencePhoto = Boolean(batteryOutPhoto || batteryInPhoto || meterPhoto);
    let evidencePhotos: {
      batteryOut: { url: string; publicId: string };
      batteryIn: { url: string; publicId: string };
      meter: { url: string; publicId: string };
    } | null = null;
    const observedOut = Number(body.batteryOutPercentage);
    const observedIn = Number(body.batteryInPercentage);
    if (
      body.batteryOutPercentage === undefined || body.batteryOutPercentage === null || String(body.batteryOutPercentage).trim() === "" ||
      body.batteryInPercentage === undefined || body.batteryInPercentage === null || String(body.batteryInPercentage).trim() === "" ||
      !Number.isFinite(observedOut) || observedOut < 0 || observedOut > 100 ||
      !Number.isFinite(observedIn) || observedIn < 0 || observedIn > 100
    ) {
      return NextResponse.json(
        { success: false, message: "Enter the charge shown for both packs at the swap before saving." },
        { status: 400 }
      );
    }
    const existingSwap = await BatterySwap.findOne({
      swapId: body.swapId,
    });

    if (existingSwap) {
      return NextResponse.json(
        {
          success: false,
          message: "Swap ID already exists.",
        },
        { status: 409 }
      );
    }

    const vehicleId = String(body.vehicleId || "").trim().toUpperCase();
    const batteryInId = String(body.batteryInId || "").trim().toUpperCase();
    let batteryOutId = String(body.batteryOutId || "").trim().toUpperCase();

    if (!vehicleId || !batteryInId) {
      return NextResponse.json(
        { success: false, message: "Vehicle and charged battery in are required." },
        { status: 400 }
      );
    }

    const vehicle = await Vehicle.findOne({ vehicleId });
    if (!vehicle) {
      return NextResponse.json(
        { success: false, message: "Vehicle not found." },
        { status: 404 }
      );
    }
    if (
      !staffCanAccessBooking(gate.session, {
        currentHub: vehicle.currentHub,
        startHub: vehicle.currentHub,
      })
    ) {
      return hubForbiddenResponse();
    }

    if (!batteryOutId) {
      batteryOutId = String(vehicle.currentBatteryId || "").trim().toUpperCase();
    }
    if (!batteryOutId) {
      return NextResponse.json(
        {
          success: false,
          message:
            "This scooter has no tracked battery pack to swap out. Register its installed pack in Battery Management first.",
        },
        { status: 400 }
      );
    }

    const batteryAlreadyInstalled = await Battery.findOne({
      batteryId: batteryInId,
      status: "IN-VEHICLE",
      vehicleId: { $ne: vehicleId },
    });

    if (batteryAlreadyInstalled) {
      return NextResponse.json(
        {
          success: false,
          message: "Selected battery is already installed in another vehicle.",
        },
        { status: 400 }
      );
    }

    const batteryOut = await Battery.findOne({
      batteryId: batteryOutId,
      isDeleted: { $ne: true },
    });
    if (!batteryOut) {
      return NextResponse.json(
        {
          success: false,
          message: "Battery Out was not found in inventory. Register the pack before recording a swap.",
        },
        { status: 404 }
      );
    }
    if (
      batteryOut.status !== "IN-VEHICLE" ||
      String(batteryOut.vehicleId || "").trim().toUpperCase() !== vehicleId
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Battery Out must be the pack currently fitted to this scooter.",
        },
        { status: 400 }
      );
    }

    const batteryIn = await Battery.findOne({
      batteryId: batteryInId,
      isDeleted: { $ne: true },
    });
    if (!batteryIn) {
      return NextResponse.json(
        { success: false, message: "Charged battery in was not found in inventory." },
        { status: 404 }
      );
    }
    if (String(batteryIn.status || "") !== "READY") {
      return NextResponse.json(
        {
          success: false,
          message: "Battery In must be fully charged and marked READY before it goes on a scooter.",
        },
        { status: 400 }
      );
    }

    if (batteryOutId && batteryOutId === batteryInId) {
      return NextResponse.json(
        { success: false, message: "Battery in and battery out cannot be the same pack." },
        { status: 400 }
      );
    }

    const odometerKm = body.odometerKm === undefined || String(body.odometerKm).trim() === ""
      ? undefined
      : Number(body.odometerKm);
    if (hasAnyEvidencePhoto) {
      if (!batteryOutPhoto || !batteryInPhoto || !meterPhoto) {
        return NextResponse.json(
          { success: false, message: "Capture the outgoing pack, incoming pack, and scooter meter before saving the swap." },
          { status: 400 }
        );
      }
      if (!Number.isFinite(odometerKm) || Number(odometerKm) < 0 || Number(odometerKm) > 2_000_000) {
        return NextResponse.json({ success: false, message: "Enter a valid scooter odometer reading in kilometres." }, { status: 400 });
      }
      try {
        const [batteryOut, batteryIn, meter] = await Promise.all([
          uploadBatteryEvidenceImage(batteryOutPhoto),
          uploadBatteryEvidenceImage(batteryInPhoto),
          uploadBatteryEvidenceImage(meterPhoto),
        ]);
        evidencePhotos = { batteryOut, batteryIn, meter };
      } catch (error) {
        return NextResponse.json(
          { success: false, message: error instanceof Error ? error.message : "Could not upload swap evidence photos." },
          { status: 400 }
        );
      }
    }

    let booking = vehicle.currentBookingId
      ? await Booking.findOne({ bookingId: vehicle.currentBookingId })
      : null;
    if (!booking) {
      booking = await Booking.findOne({
        vehicleId,
        rideStatus: {
          $in: ["Booked", "Payment Pending", "Ready For Pickup", "In Ride"],
        },
      }).sort({ updatedAt: -1 });
    }

    let bookingSwapCountAfterSave: number | null = null;
    const swapTimestamp = new Date();
    const { dayKey } = batterySwapDayRange(swapTimestamp);
    if (booking && booking.rideStatus === "In Ride") {
      const recordedSwapCount = await BatterySwap.countDocuments(
        batterySwapDayRecordFilter(String(booking.bookingId || ""), swapTimestamp)
      );
      const used = batterySwapUsageCount(booking, recordedSwapCount, dayKey);
      const entitlement = batterySwapEntitlement(booking, used);
      if (!entitlement.allowed) {
        await writeAudit({
          actor: String(gate.session?.displayName || gate.session?.username || "Authorized staff"),
          action: "BATTERY_SWAP_QUOTA_DENIED",
          entity: "BatterySwap",
          entityId: String(booking.bookingId || ""),
          riderId: String(booking.riderId || ""),
          bookingId: String(booking.bookingId || ""),
          detail: `${entitlement.planName || "Rental plan"} daily limit reached: ${used}/${entitlement.included} on ${dayKey}.`,
        });
        return NextResponse.json({
          success: false,
          code: "SWAP_ALLOWANCE_EXHAUSTED",
          message: `Today's ${entitlement.included} battery swaps for ${entitlement.planName || "this rental plan"} have been used. Try again tomorrow or contact an administrator for review.`,
          usage: entitlement,
        }, { status: 409 });
      }
      bookingSwapCountAfterSave = used + 1;
    }

    session = await startOptionalTransaction();

    if (booking && booking.rideStatus === "In Ride") {
      if (!session) {
        return NextResponse.json({ success: false, message: "Recording a swap during an active rental needs MongoDB transactions enabled to protect the plan allowance and pack inventory. Ask the system administrator to enable replica-set transactions, then retry." }, { status: 503 });
      }
      const freshBooking = await Booking.findOne({ bookingId: booking.bookingId, rideStatus: "In Ride" }).session(session);
      if (!freshBooking) {
        await abortOptionalTransaction(session);
        session = null;
        return NextResponse.json({ success: false, message: "This rental is no longer active. Refresh the scooter record and retry." }, { status: 409 });
      }
      const freshSwapCount = await BatterySwap.countDocuments(
        batterySwapDayRecordFilter(String(freshBooking.bookingId || ""), swapTimestamp)
      ).session(session);
      const freshUsed = batterySwapUsageCount(freshBooking, freshSwapCount, dayKey);
      const freshEntitlement = batterySwapEntitlement(freshBooking, freshUsed);
      if (!freshEntitlement.allowed) {
        await abortOptionalTransaction(session);
        session = null;
        await writeAudit({
          actor: String(gate.session?.displayName || gate.session?.username || "Authorized staff"),
          action: "BATTERY_SWAP_QUOTA_DENIED",
          entity: "BatterySwap",
          entityId: String(freshBooking.bookingId || ""),
          riderId: String(freshBooking.riderId || ""),
          bookingId: String(freshBooking.bookingId || ""),
          detail: `${freshEntitlement.planName || "Rental plan"} daily limit reached: ${freshUsed}/${freshEntitlement.included} on ${dayKey}.`,
        });
        return NextResponse.json({
          success: false,
          code: "SWAP_ALLOWANCE_EXHAUSTED",
          message: `Today's ${freshEntitlement.included} battery swaps for ${freshEntitlement.planName || "this rental plan"} have been used. Try again tomorrow or contact an administrator for review.`,
          usage: freshEntitlement,
        }, { status: 409 });
      }
      const reservedBooking = await Booking.findOneAndUpdate(
        {
          _id: freshBooking._id,
          rideStatus: "In Ride",
          $or: [
            { batterySwapUsageDay: { $ne: dayKey } },
            { batterySwapUsageDay: dayKey, batterySwapsUsed: { $lte: freshUsed } },
          ],
        },
        { $set: { batterySwapsUsed: freshUsed + 1, batterySwapUsageDay: dayKey } },
        { new: true, session }
      );
      if (!reservedBooking) {
        await abortOptionalTransaction(session);
        session = null;
        return NextResponse.json({ success: false, message: "Another swap was recorded at the same time. Refresh this booking and check its remaining allowance." }, { status: 409 });
      }
      booking = reservedBooking;
      bookingSwapCountAfterSave = freshUsed + 1;
    }

    const riderId = String(
      body.riderId || booking?.riderId || vehicle.currentRiderId || vehicle.assignedRider || ""
    ).trim();
    const now = swapTimestamp;
    const staffId = String(gate.session?.displayName || gate.session?.username || "Authorized staff").trim().slice(0, 80);
    const chargeIn = observedIn;
    const chargeOut = observedOut;

    const swapDocs = await BatterySwap.create(
      [
        {
          swapId: String(body.swapId || `SWAP-${Date.now()}`).toUpperCase(),
          hubId: String(body.hubId || batteryIn.hubId || "").trim(),
          hubName: String(body.hubName || vehicle.currentHub || batteryIn.hubName || ""),
          vehicleId,
          bookingId: String(booking?.bookingId || "").trim().toUpperCase(),
          batteryOutId: batteryOutId || "PACK-OUT",
          batteryInId,
          batteryOutPercentage: chargeOut,
          batteryInPercentage: chargeIn,
          batteryReadingsObservedAt: now,
          batteryReadingsSource: "STAFF_SWAP",
          odometerKm,
          batteryOutPhotoUrl: evidencePhotos?.batteryOut.url || "",
          batteryInPhotoUrl: evidencePhotos?.batteryIn.url || "",
          meterPhotoUrl: evidencePhotos?.meter.url || "",
          riderId,
          staffId,
          remarks: String(body.remarks || "").trim().slice(0, 500),
          status: "COMPLETED",
        },
      ],
      sessionOpts(session)
    );
    const swap = swapDocs[0];

    if (evidencePhotos && booking) {
      await BatteryEvidence.create(
        [
          {
            bookingId: booking.bookingId,
            riderId,
            vehicleId,
            swapId: swap.swapId,
            stage: "SWAP_OUTGOING",
            batteryId: batteryOutId,
            batteryPercentage: chargeOut,
            odometerKm,
            batteryPhotoUrl: evidencePhotos.batteryOut.url,
            batteryPhotoPublicId: evidencePhotos.batteryOut.publicId,
            meterPhotoUrl: evidencePhotos.meter.url,
            meterPhotoPublicId: evidencePhotos.meter.publicId,
            recordedBy: staffId,
            source: "CRM",
            capturedAt: now,
          },
          {
            bookingId: booking.bookingId,
            riderId,
            vehicleId,
            swapId: swap.swapId,
            stage: "SWAP_INCOMING",
            batteryId: batteryInId,
            batteryPercentage: chargeIn,
            odometerKm,
            batteryPhotoUrl: evidencePhotos.batteryIn.url,
            batteryPhotoPublicId: evidencePhotos.batteryIn.publicId,
            meterPhotoUrl: evidencePhotos.meter.url,
            meterPhotoPublicId: evidencePhotos.meter.publicId,
            recordedBy: staffId,
            source: "CRM",
            capturedAt: now,
          },
        ],
        sessionOpts(session)
      );
    }

    if (batteryOutId) {
      await Battery.findOneAndUpdate(
        { batteryId: batteryOutId },
        {
          $set: {
            status: "CHARGING",
            vehicleId: "",
            chargePercentage: chargeOut,
            chargeReadingAt: now,
            chargeReadingSource: "STAFF_SWAP",
            lastSwappedAt: now,
          },
        },
        { ...sessionOpts(session) }
      );
    }

    await Battery.findOneAndUpdate(
      { batteryId: batteryInId },
      {
        $set: {
          status: "IN-VEHICLE",
          vehicleId,
          chargePercentage: chargeIn,
            chargeReadingAt: now,
            chargeReadingSource: "STAFF_SWAP",
          lastSwappedAt: now,
        },
        $inc: { cycleCount: 1 },
      },
      sessionOpts(session)
    );

    const keepRideStatus = ["Booked", "Ready For Pickup", "In Ride", "Maintenance", "Damaged"].includes(
      String(vehicle.vehicleStatus || "")
    );
    const nextVehicleStatus = keepRideStatus ? vehicle.vehicleStatus : "Available";

    await Vehicle.findOneAndUpdate(
      { vehicleId },
      {
        $set: {
          batteryPercentage: chargeIn,
          batteryReadingAt: now,
          batteryReadingSource: "STAFF_SWAP",
          lastBatterySwapAt: now,
          currentBatteryId: batteryInId,
          vehicleStatus: nextVehicleStatus,
        },
      },
      sessionOpts(session)
    );

    if (booking) {
      booking.batteryPercentage = chargeIn;
      booking.batterySwapsUsed = bookingSwapCountAfterSave ?? Math.max(0, Number(booking.batterySwapsUsed || 0)) + 1;
      booking.batterySwapUsageDay = dayKey;
      await booking.save(sessionOpts(session));
    }

    await commitOptionalTransaction(session);
    session = null;

    void writeAudit({
      actor: String(gate.session?.displayName || gate.session?.username || "Admin").slice(0, 80),
      action: "BATTERY_SWAP",
      entity: "BatterySwap",
      entityId: String(swap.swapId || ""),
      riderId: String(swap.riderId || ""),
      detail: `${swap.vehicleId} · out ${swap.batteryOutId} · in ${swap.batteryInId}`,
    });

    return NextResponse.json({
      success: true,
      data: swap,
    });
  } catch (error) {
    await abortOptionalTransaction(session);
    session = null;
    if (isMongoTransactionUnsupported(error)) {
      return NextResponse.json(
        {
          success: false,
          message: "Battery swap needs a replica-set database or a retry without transactions.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        success: false,
        message: "Failed to record battery swap.",
      },
      { status: 500 }
    );
  }
}
