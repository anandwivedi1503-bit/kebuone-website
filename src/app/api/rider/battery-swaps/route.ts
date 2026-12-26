import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import {
  batterySwapDayRange,
  batterySwapDayRecordFilter,
  batterySwapEntitlement,
  batterySwapUsageCount,
} from "@/lib/batterySwapEntitlement";
import { connectDB } from "@/lib/mongodb";
import {
  abortOptionalTransaction,
  commitOptionalTransaction,
  sessionOpts,
  startOptionalTransaction,
} from "@/lib/mongoTransaction";
import { getOwnedActiveBooking } from "@/lib/ownedActiveBooking";
import { uploadBatteryEvidenceImage } from "@/lib/batteryEvidenceUpload";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { writeAudit } from "@/lib/writeAudit";
import BatteryEvidence from "@/models/BatteryEvidence";
import BatterySwap from "@/models/BatterySwap";
import Booking from "@/models/Booking";

export const runtime = "nodejs";
export const maxDuration = 60;

function percent(value: FormDataEntryValue | null) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 && amount <= 100 ? amount : null;
}

export async function POST(req: Request) {
  let session: Awaited<ReturnType<typeof startOptionalTransaction>> = null;
  let reservedBookingId = "";
  let reservedFrom = -1;
  let reservedTo = -1;
  let reservedDayFrom = "";
  let reservedDayKey = "";
  let createdSwapId = "";
  try {
    if (!(await rateLimitAllowed(`rider-battery-swap:${clientIp(req)}`, 6, 10 * 60 * 1000))) {
      return NextResponse.json({ success: false, message: "Too many swap uploads. Please wait a few minutes and try again." }, { status: 429 });
    }
    if (!(req.headers.get("content-type") || "").includes("multipart/form-data")) {
      return NextResponse.json({ success: false, message: "Submit the battery and meter photos with the swap readings." }, { status: 400 });
    }

    await connectDB();
    const form = await req.formData();
    const owned = await getOwnedActiveBooking(req);
    if (!owned.ok) {
      return NextResponse.json({ success: false, message: owned.message }, { status: owned.status });
    }
    const { booking, rider } = owned;
    const bookingId = String(booking.bookingId || "").trim().toUpperCase();
    const requestedBookingId = String(form.get("bookingId") || "").trim().toUpperCase();
    if (requestedBookingId && requestedBookingId !== bookingId) {
      return NextResponse.json({ success: false, message: "This swap belongs to another booking." }, { status: 403 });
    }
    if (booking.rideStatus !== "In Ride" || !booking.actualRideStart || !booking.pickupOTPVerified) {
      return NextResponse.json({ success: false, message: "A battery swap can be recorded only during an active ride after pickup OTP verification." }, { status: 409 });
    }

    const swapId = String(form.get("swapId") || `RIDER-${bookingId}-${randomUUID()}`).trim().toUpperCase();
    if (!/^[A-Z0-9-]{8,120}$/.test(swapId)) {
      return NextResponse.json({ success: false, message: "Swap reference is invalid. Please reopen the form and try again." }, { status: 400 });
    }
    const existingSwap = await BatterySwap.findOne({ swapId }).lean<{ bookingId?: string; riderId?: string } | null>();
    if (existingSwap) {
      if (String(existingSwap.bookingId || "").toUpperCase() !== bookingId || String(existingSwap.riderId || "").toUpperCase() !== String(rider.riderId || "").toUpperCase()) {
        return NextResponse.json({ success: false, message: "This swap reference is already used." }, { status: 409 });
      }
      const duplicateAt = new Date();
      const { dayKey } = batterySwapDayRange(duplicateAt);
      const recordedToday = await BatterySwap.countDocuments(batterySwapDayRecordFilter(bookingId, duplicateAt));
      const usedToday = batterySwapUsageCount(booking, recordedToday, dayKey);
      return NextResponse.json({
        success: true,
        duplicate: true,
        message: "This swap was already saved.",
        usage: batterySwapEntitlement(booking, usedToday, dayKey),
        data: existingSwap,
      });
    }

    const batteryOutId = String(form.get("batteryOutId") || "").trim().toUpperCase();
    const batteryInId = String(form.get("batteryInId") || "").trim().toUpperCase();
    const batteryOutPercentage = percent(form.get("batteryOutPercentage"));
    const batteryInPercentage = percent(form.get("batteryInPercentage"));
    const odometerKm = Number(form.get("odometerKm"));
    if (!batteryOutId || !batteryInId || batteryOutId.length > 80 || batteryInId.length > 80 || batteryOutId === batteryInId) {
      return NextResponse.json({ success: false, message: "Enter different pack IDs for the outgoing and incoming batteries." }, { status: 400 });
    }
    if (batteryOutPercentage === null || batteryInPercentage === null) {
      return NextResponse.json({ success: false, message: "Enter both battery percentages as shown at the station (0 to 100%)." }, { status: 400 });
    }
    if (!Number.isFinite(odometerKm) || odometerKm < 0 || odometerKm > 2_000_000) {
      return NextResponse.json({ success: false, message: "Enter a valid scooter odometer reading in kilometres." }, { status: 400 });
    }

    const startingEvidence = await BatteryEvidence.findOne({
      bookingId,
      stage: "RIDE_START",
      isDeleted: { $ne: true },
    }).select("_id").lean();
    if (!startingEvidence) {
      return NextResponse.json({ success: false, message: "Save the starting battery and meter photos before recording a swap." }, { status: 409 });
    }

    // Reject an exhausted allowance before sending large photos to Cloudinary.
    // The same check is repeated against a fresh booking below to handle races.
    const preflightAt = new Date();
    const { dayKey: preflightDayKey } = batterySwapDayRange(preflightAt);
    const preflightCount = await BatterySwap.countDocuments(
      batterySwapDayRecordFilter(bookingId, preflightAt)
    );
    const preflightUsage = batterySwapUsageCount(booking, preflightCount, preflightDayKey);
    const preflightEntitlement = batterySwapEntitlement(booking, preflightUsage, preflightDayKey);
    if (!preflightEntitlement.allowed) {
      await writeAudit({
        actor: "Rider",
        action: "BATTERY_SWAP_QUOTA_DENIED",
        entity: "BatterySwap",
        entityId: bookingId,
        riderId: rider.riderId,
        bookingId,
        detail: `${preflightEntitlement.planName || "Rental plan"} daily limit reached: ${preflightUsage}/${preflightEntitlement.included} on ${preflightDayKey}.`,
      });
      return NextResponse.json({
        success: false,
        code: "SWAP_ALLOWANCE_EXHAUSTED",
        message: `Today's ${preflightEntitlement.included} battery swaps for ${preflightEntitlement.planName || "this rental plan"} have been used. Try again tomorrow or contact EVUDDY support for review.`,
        usage: preflightEntitlement,
      }, { status: 409 });
    }

    const [batteryOutPhoto, batteryInPhoto, meterPhoto] = await Promise.all([
      uploadBatteryEvidenceImage(form.get("batteryOutPhoto")),
      uploadBatteryEvidenceImage(form.get("batteryInPhoto")),
      uploadBatteryEvidenceImage(form.get("meterPhoto")),
    ]);
    const now = new Date();
    const { dayKey } = batterySwapDayRange(now);

    session = await startOptionalTransaction();
    const freshBookingQuery = Booking.findOne({
      bookingId,
      rideStatus: "In Ride",
      pickupOTPVerified: true,
      isDeleted: { $ne: true },
      isLegacyDemo: { $ne: true },
    });
    if (session) freshBookingQuery.session(session);
    const freshBooking = await freshBookingQuery;
    if (!freshBooking || !freshBooking.actualRideStart) {
      await abortOptionalTransaction(session);
      session = null;
      return NextResponse.json({ success: false, message: "This ride is no longer active. Refresh your booking before recording a swap." }, { status: 409 });
    }

    const countQuery = BatterySwap.countDocuments(batterySwapDayRecordFilter(bookingId, now));
    if (session) countQuery.session(session);
    const recordedCount = await countQuery;
    const used = batterySwapUsageCount(freshBooking, recordedCount, dayKey);
    const entitlement = batterySwapEntitlement(freshBooking, used, dayKey);
    if (!entitlement.allowed) {
      await abortOptionalTransaction(session);
      session = null;
      await writeAudit({
        actor: "Rider",
        action: "BATTERY_SWAP_QUOTA_DENIED",
        entity: "BatterySwap",
        entityId: bookingId,
        riderId: rider.riderId,
        bookingId,
        detail: `${entitlement.planName || "Rental plan"} daily limit reached: ${used}/${entitlement.included} on ${dayKey}.`,
      });
      return NextResponse.json({
        success: false,
        code: "SWAP_ALLOWANCE_EXHAUSTED",
        message: `Today's ${entitlement.included} battery swaps for ${entitlement.planName || "this rental plan"} have been used. Try again tomorrow or contact EVUDDY support for review.`,
        usage: entitlement,
      }, { status: 409 });
    }

    reservedDayFrom = String(freshBooking.batterySwapUsageDay || "");
    reservedDayKey = dayKey;
    const reservationFilter = {
      _id: freshBooking._id,
      rideStatus: "In Ride",
      pickupOTPVerified: true,
      $or: [
        { batterySwapUsageDay: { $ne: dayKey } },
        { batterySwapUsageDay: dayKey, batterySwapsUsed: { $lte: used } },
      ],
    };
    const reserveQuery = Booking.findOneAndUpdate(
      reservationFilter,
      { $set: { batterySwapsUsed: used + 1, batterySwapUsageDay: dayKey, batteryPercentage: batteryInPercentage } },
      { new: true, ...sessionOpts(session) }
    );
    const reserved = await reserveQuery;
    if (!reserved) {
      await abortOptionalTransaction(session);
      session = null;
      return NextResponse.json({ success: false, message: "The swap count changed while saving. Refresh the page and check your plan allowance." }, { status: 409 });
    }
    reservedBookingId = bookingId;
    reservedFrom = Math.floor(Number(freshBooking.batterySwapsUsed || 0) || 0);
    reservedTo = used + 1;
    createdSwapId = swapId;

    const swapDocs = await BatterySwap.create([{
      swapId,
      hubId: String(freshBooking.startHub || freshBooking.currentHub || "").trim().toUpperCase(),
      hubName: String(form.get("stationName") || "Battery swap station").trim().slice(0, 100),
      vehicleId: String(freshBooking.vehicleId || "").trim().toUpperCase(),
      bookingId,
      riderId: String(rider.riderId || "").trim().toUpperCase(),
      batteryOutId,
      batteryInId,
      batteryOutPercentage,
      batteryInPercentage,
      batteryReadingsObservedAt: now,
      batteryReadingsSource: "RIDER_PHOTO",
      odometerKm,
      batteryOutPhotoUrl: batteryOutPhoto.url,
      batteryInPhotoUrl: batteryInPhoto.url,
      meterPhotoUrl: meterPhoto.url,
      staffId: "",
      updatedBy: `RIDER:${String(rider.riderId || "").trim().toUpperCase()}`,
      remarks: entitlement.payPerUse
        ? "Rider-submitted at station with photos. Pay-per-use plan; charge requires separate confirmation."
        : "Rider-submitted at station with photos. Pending EVUDDY station and pack verification.",
      status: "PENDING",
    }], sessionOpts(session));
    const swap = swapDocs[0];

    await BatteryEvidence.create([
      {
        bookingId,
        riderId: rider.riderId,
        vehicleId: freshBooking.vehicleId,
        swapId,
        stage: "SWAP_OUTGOING",
        batteryId: batteryOutId,
        batteryPercentage: batteryOutPercentage,
        odometerKm,
        batteryPhotoUrl: batteryOutPhoto.url,
        batteryPhotoPublicId: batteryOutPhoto.publicId,
        meterPhotoUrl: meterPhoto.url,
        meterPhotoPublicId: meterPhoto.publicId,
        recordedBy: rider.riderId,
        source: "MOBILE_APP",
        capturedAt: now,
      },
      {
        bookingId,
        riderId: rider.riderId,
        vehicleId: freshBooking.vehicleId,
        swapId,
        stage: "SWAP_INCOMING",
        batteryId: batteryInId,
        batteryPercentage: batteryInPercentage,
        odometerKm,
        batteryPhotoUrl: batteryInPhoto.url,
        batteryPhotoPublicId: batteryInPhoto.publicId,
        meterPhotoUrl: meterPhoto.url,
        meterPhotoPublicId: meterPhoto.publicId,
        recordedBy: rider.riderId,
        source: "MOBILE_APP",
        capturedAt: now,
      },
    ], sessionOpts(session));

    await commitOptionalTransaction(session);
    session = null;
    void writeAudit({
      actor: "Rider",
      action: "RIDER_BATTERY_SWAP_RECORDED",
      entity: "BatterySwap",
      entityId: swapId,
      riderId: rider.riderId,
      bookingId,
      detail: `${batteryOutId} ${batteryOutPercentage}% → ${batteryInId} ${batteryInPercentage}% · ${odometerKm} km · pending verification`,
    });

    const nextUsage = batterySwapEntitlement(reserved, used + 1, dayKey);
    return NextResponse.json({
      success: true,
      message: entitlement.payPerUse
        ? "Swap photos and readings saved. EVUDDY will review the pay-per-use charge separately."
        : "Swap photos and readings saved for EVUDDY verification.",
      usage: nextUsage,
      data: swap,
    }, { status: 201 });
  } catch (error) {
    await abortOptionalTransaction(session);
    if (!session && reservedBookingId && reservedFrom >= 0) {
      await Promise.allSettled([
        BatteryEvidence.deleteMany({ bookingId: reservedBookingId, swapId: createdSwapId }),
        BatterySwap.deleteOne({ bookingId: reservedBookingId, swapId: createdSwapId, status: "PENDING" }),
        Booking.updateOne(
          { bookingId: reservedBookingId, batterySwapsUsed: reservedTo, batterySwapUsageDay: reservedDayKey },
          { $set: { batterySwapsUsed: reservedFrom, batterySwapUsageDay: reservedDayFrom } }
        ),
      ]);
    }
    const message = error instanceof Error ? error.message : "Unable to save battery swap evidence.";
    const status = /photo|image|JPG|PNG|WebP|HEIC/i.test(message) ? 400 : 500;
    return NextResponse.json({ success: false, message }, { status });
  }
}
