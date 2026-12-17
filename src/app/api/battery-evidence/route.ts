import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { getOwnedActiveBooking } from "@/lib/ownedActiveBooking";
import { uploadBatteryEvidenceImage } from "@/lib/batteryEvidenceUpload";
import { REAL_OPS_BOOKING_FILTER } from "@/lib/realOpsBookings";
import { denyIfBookingOutOfHub } from "@/lib/staffHubScope";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { writeAudit } from "@/lib/writeAudit";
import BatteryEvidence from "@/models/BatteryEvidence";
import Booking from "@/models/Booking";
import Vehicle from "@/models/Vehicle";

export const runtime = "nodejs";
export const maxDuration = 60;

const stages = new Set(["RIDE_START", "YARD_RETURN"]);

export async function GET(req: Request) {
  try {
    await connectDB();
    const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsRead);
    const url = new URL(req.url);
    let bookingId = String(url.searchParams.get("bookingId") || "").trim().toUpperCase();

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
      }).select("bookingId");
      if (!booking) return NextResponse.json({ success: false, message: "Booking not found." }, { status: 404 });
    } else {
      const owned = await getOwnedActiveBooking(req);
      if (!owned.ok) {
        return NextResponse.json({ success: false, message: owned.message }, { status: owned.status });
      }
      if (bookingId && bookingId !== String(owned.booking.bookingId || "").toUpperCase()) {
        return NextResponse.json({ success: false, message: "Evidence belongs to another booking." }, { status: 403 });
      }
      bookingId = String(owned.booking.bookingId || "").toUpperCase();
    }

    const stage = String(url.searchParams.get("stage") || "").trim().toUpperCase();
    const filter: Record<string, unknown> = { bookingId, isDeleted: { $ne: true } };
    if (stage && stages.has(stage)) filter.stage = stage;
    const records = await BatteryEvidence.find(filter)
      .sort({ capturedAt: 1, _id: 1 })
      .limit(100)
      .lean();
    return NextResponse.json({ success: true, data: records });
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

    const owned = await getOwnedActiveBooking(req);
    if (!owned.ok) {
      return NextResponse.json({ success: false, message: owned.message }, { status: owned.status });
    }
    const { booking, rider } = owned;
    const requestedBookingId = String(form.get("bookingId") || "").trim().toUpperCase();
    if (requestedBookingId && requestedBookingId !== String(booking.bookingId || "").toUpperCase()) {
      return NextResponse.json({ success: false, message: "Evidence belongs to another booking." }, { status: 403 });
    }

    if (stage === "RIDE_START" && booking.rideStatus !== "Ready For Pickup") {
      return NextResponse.json({ success: false, message: "Ride-start evidence can be recorded after the yard confirms pickup." }, { status: 409 });
    }
    if (stage === "YARD_RETURN" && booking.rideStatus !== "In Ride") {
      return NextResponse.json({ success: false, message: "Yard-return evidence requires an active ride." }, { status: 409 });
    }

    const batteryPercentage = Number(form.get("batteryPercentage"));
    const odometerKm = Number(form.get("odometerKm"));
    if (!Number.isFinite(batteryPercentage) || batteryPercentage < 0 || batteryPercentage > 100) {
      return NextResponse.json({ success: false, message: "Enter the battery percentage shown on the scooter meter." }, { status: 400 });
    }
    if (!Number.isFinite(odometerKm) || odometerKm < 0 || odometerKm > 2_000_000) {
      return NextResponse.json({ success: false, message: "Enter a valid odometer reading in kilometres." }, { status: 400 });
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
      source: "WEBSITE",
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
    else booking.batteryEndSnapshot = reading;
    await booking.save();
    await Vehicle.updateOne(
      { vehicleId: booking.vehicleId },
      {
        $set: {
          batteryPercentage,
          batteryReadingAt: capturedAt,
          batteryReadingSource: "STAFF_INSPECTION",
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

