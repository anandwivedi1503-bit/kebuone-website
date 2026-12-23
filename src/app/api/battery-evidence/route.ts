import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { bookingBelongsToRiderFilter } from "@/lib/findBookingRider";
import { connectDB } from "@/lib/mongodb";
import { uploadBatteryEvidenceImage } from "@/lib/batteryEvidenceUpload";
import { REAL_OPS_BOOKING_FILTER } from "@/lib/realOpsBookings";
import { NOT_DELETED_FILTER } from "@/lib/notDeleted";
import { firebaseUserOwnsRider, getVerifiedFirebaseUser } from "@/lib/requestAuth";
import { denyIfBookingOutOfHub } from "@/lib/staffHubScope";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { writeAudit } from "@/lib/writeAudit";
import BatteryEvidence from "@/models/BatteryEvidence";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import Vehicle from "@/models/Vehicle";

export const runtime = "nodejs";
export const maxDuration = 60;

const stages = new Set(["RIDE_START", "YARD_RETURN"]);

async function getOwnedBooking(req: Request, bookingId: string) {
  const firebaseUser = await getVerifiedFirebaseUser(req);
  if (!firebaseUser) return { ok: false as const, status: 401, message: "Sign in required." };
  const riderLookups: Array<Record<string, string>> = [{ firebaseUid: firebaseUser.uid }];
  if (firebaseUser.phone) riderLookups.push({ phone: firebaseUser.phone });
  const rider = await Rider.findOne({ $and: [NOT_DELETED_FILTER, { $or: riderLookups }] });
  if (!rider || !firebaseUserOwnsRider(firebaseUser, rider)) {
    return { ok: false as const, status: 404, message: "Rider not found." };
  }
  const booking = await Booking.findOne({
    $and: [
      bookingBelongsToRiderFilter(rider),
      NOT_DELETED_FILTER,
      { bookingId: bookingId.toUpperCase(), isLegacyDemo: { $ne: true } },
    ],
  });
  if (!booking) return { ok: false as const, status: 404, message: "Booking not found for this rider." };
  return { ok: true as const, rider, booking };
}

export async function GET(req: Request) {
  try {
    await connectDB();
    const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsRead);
    const url = new URL(req.url);
    let bookingId = String(url.searchParams.get("bookingId") || "").trim().toUpperCase();
    let completedAt: Date | null = null;

    if (!gate.error && gate.session) {
      if (!bookingId) {
        return NextResponse.json({ success: false, message: "Booking ID is required." }, { status: 400 });
      }
      const bookingBlock = await denyIfBookingOutOfHub(gate.session, bookingId);
      if (bookingBlock) return bookingBlock;
      const booking = await Booking.findOne({
        bookingId,
        isDeleted: { $ne: true },
        ...REAL_OPS_BOOKING_FILTER,
      }).select("bookingId completedAt");
      if (!booking) return NextResponse.json({ success: false, message: "Booking not found." }, { status: 404 });
      completedAt = booking.completedAt ? new Date(booking.completedAt) : null;
    } else {
      if (!bookingId) {
        return NextResponse.json({ success: false, message: "Booking ID is required." }, { status: 400 });
      }
      const owned = await getOwnedBooking(req, bookingId);
      if (!owned.ok) {
        return NextResponse.json({ success: false, message: owned.message }, { status: owned.status });
      }
      if (bookingId && bookingId !== String(owned.booking.bookingId || "").toUpperCase()) {
        return NextResponse.json({ success: false, message: "Evidence belongs to another booking." }, { status: 403 });
      }
      bookingId = String(owned.booking.bookingId || "").toUpperCase();
      completedAt = owned.booking.completedAt ? new Date(owned.booking.completedAt) : null;
    }

    const stage = String(url.searchParams.get("stage") || "").trim().toUpperCase();
    const filter: Record<string, unknown> = { bookingId, isDeleted: { $ne: true } };
    if (stage && stages.has(stage)) filter.stage = stage;
    if (stage === "YARD_RETURN" && completedAt) filter.capturedAt = { $gte: completedAt };
    const recent = url.searchParams.get("view") === "recent";
    const before = url.searchParams.get("before");
    if (recent && before) {
      const date = new Date(before);
      if (!Number.isFinite(date.getTime())) {
        return NextResponse.json({ success: false, message: "Invalid timeline date." }, { status: 400 });
      }
      const id = url.searchParams.get("beforeId");
      if (id && /^[a-f\d]{24}$/i.test(id)) {
        const { Types } = await import("mongoose");
        filter.$or = [{ capturedAt: { $lt: date } }, { capturedAt: date, _id: { $lt: new Types.ObjectId(id) } }];
      } else {
        filter.capturedAt = { $lt: date };
      }
    }
    const records = await BatteryEvidence.find(filter)
      .sort(recent ? { capturedAt: -1, _id: -1 } : { capturedAt: 1, _id: 1 })
      .limit(recent ? 101 : 100)
      .lean();
    return NextResponse.json({ success: true, data: recent ? records.slice(0, 100) : records, hasMore: recent && records.length > 100 });
  } catch {
    return NextResponse.json({ success: false, message: "Unable to load battery evidence." }, { status: 500 });
  }
}
export async function POST(req: Request) {
  try {
    if (!(await rateLimitAllowed(`battery-evidence:${clientIp(req)}`, 12, 10 * 60 * 1000))) {
      return NextResponse.json({ success: false, message: "Too many photo uploads. Please wait a few minutes." }, { status: 429 });
    }
    if (!(req.headers.get("content-type") || "").includes("multipart/form-data")) {
      return NextResponse.json({ success: false, message: "Upload the battery and scooter meter photos together." }, { status: 400 });
    }

    const form = await req.formData();
    const stage = String(form.get("stage") || "").trim().toUpperCase();
    if (!stages.has(stage)) {
      return NextResponse.json({ success: false, message: "Choose a ride-start or yard-return check." }, { status: 400 });
    }

    const requestedBookingId = String(form.get("bookingId") || "").trim().toUpperCase();
    if (!requestedBookingId) {
      return NextResponse.json({ success: false, message: "Booking ID is required." }, { status: 400 });
    }
    const owned = await getOwnedBooking(req, requestedBookingId);
    if (!owned.ok) {
      return NextResponse.json({ success: false, message: owned.message }, { status: owned.status });
    }
    const { booking, rider } = owned;

    if (stage === "RIDE_START" && (booking.rideStatus !== "In Ride" || !booking.pickupOTPVerified || !booking.actualRideStart)) {
      return NextResponse.json({ success: false, message: "Starting battery evidence can be recorded after you slide to start the ride following the yard’s pickup OTP confirmation." }, { status: 409 });
    }
    if (stage === "YARD_RETURN" && (booking.rideStatus !== "Completed" || !booking.rideEndOTPVerified)) {
      return NextResponse.json({ success: false, message: "Return evidence is available after the yard accepts the scooter and verifies the ride-end OTP." }, { status: 409 });
    }
    if (stage === "YARD_RETURN") {
      const completedAt = booking.completedAt ? new Date(booking.completedAt).getTime() : 0;
      if (!completedAt || Date.now() - completedAt > 24 * 60 * 60 * 1000) {
        return NextResponse.json({ success: false, message: "The 24-hour return photo window for this booking has expired." }, { status: 409 });
      }
    }

    const batteryPercentage = Number(form.get("batteryPercentage"));
    const odometerKm = Number(form.get("odometerKm"));
    if (!Number.isFinite(batteryPercentage) || batteryPercentage < 0 || batteryPercentage > 100) {
      return NextResponse.json({ success: false, message: "Enter the battery percentage shown on the scooter meter." }, { status: 400 });
    }
    if (!Number.isFinite(odometerKm) || odometerKm < 0 || odometerKm > 2_000_000) {
      return NextResponse.json({ success: false, message: "Enter a valid odometer reading in kilometres." }, { status: 400 });
    }

    const existingFilter: Record<string, unknown> = {
      bookingId: booking.bookingId,
      stage,
      isDeleted: { $ne: true },
    };
    // A legacy yard-return photo may have been captured before the OTP handover
    // flow. It cannot satisfy the new post-handover final check.
    if (stage === "YARD_RETURN" && booking.completedAt) {
      existingFilter.capturedAt = { $gte: new Date(booking.completedAt) };
    }
    const existing = await BatteryEvidence.findOne(existingFilter).sort({ capturedAt: -1 });
    if (existing) {
      return NextResponse.json({ success: true, duplicate: true, data: existing, message: "This battery check was already saved." });
    }

    const [batteryPhoto, meterPhoto] = await Promise.all([
      uploadBatteryEvidenceImage(form.get("batteryPhoto")),
      uploadBatteryEvidenceImage(form.get("meterPhoto")),
    ]);
    const vehicle = await Vehicle.findOne({ vehicleId: booking.vehicleId })
      .select("currentBatteryId")
      .lean<{ currentBatteryId?: string } | null>();
    const capturedAt = new Date();
    const evidence = await BatteryEvidence.create({
      bookingId: booking.bookingId,
      riderId: rider.riderId,
      vehicleId: booking.vehicleId,
      stage,
      batteryId: String(form.get("batteryId") || vehicle?.currentBatteryId || "").trim().toUpperCase(),
      batteryPercentage,
      odometerKm,
      batteryPhotoUrl: batteryPhoto.url,
      batteryPhotoPublicId: batteryPhoto.publicId,
      meterPhotoUrl: meterPhoto.url,
      meterPhotoPublicId: meterPhoto.publicId,
      recordedBy: rider.riderId,
      source: "MOBILE_APP",
      capturedAt,
    });

    const reading = {
      percentage: batteryPercentage,
      batteryId: String(form.get("batteryId") || vehicle?.currentBatteryId || "").trim().toUpperCase(),
      source: "RIDER_PHOTO",
      recordedBy: rider.riderId,
      observedAt: capturedAt,
      capturedAt,
      fresh: true,
    };
    if (stage === "RIDE_START") booking.batteryStartSnapshot = reading;
    else {
      booking.batteryEndSnapshot = reading;
      const start = booking.batteryStartSnapshot as { percentage?: number | null; batteryId?: string } | undefined;
      booking.batteryDropPercentagePoints = start?.batteryId && reading.batteryId && start.batteryId === reading.batteryId && start.percentage != null
        ? Math.max(0, Math.round((Number(start.percentage) - batteryPercentage) * 10) / 10)
        : null;
    }
    await booking.save();
    await Vehicle.updateOne(
      { vehicleId: booking.vehicleId },
      {
        $set: {
          batteryPercentage,
          batteryReadingAt: capturedAt,
          batteryReadingSource: "RIDER_PHOTO",
        },
      }
    );

    void writeAudit({
      actor: "Rider",
      action: "BATTERY_EVIDENCE_CAPTURED",
      entity: "BatteryEvidence",
      entityId: String(evidence.evidenceId || evidence._id),
      riderId: rider.riderId,
      bookingId: booking.bookingId,
      detail: `${stage} · ${batteryPercentage}% · ${odometerKm} km`,
    });

    return NextResponse.json({ success: true, data: evidence }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to save battery evidence.";
    const status = message.includes("photo") || message.includes("JPG") ? 400 : 500;
    return NextResponse.json({ success: false, message }, { status });
  }
}

