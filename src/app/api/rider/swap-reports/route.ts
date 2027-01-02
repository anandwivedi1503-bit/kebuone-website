import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { getOwnedActiveBooking } from "@/lib/ownedActiveBooking";
import { riderSwapReportSummary, swapReportFlags } from "@/lib/riderSwapReportSummary";
import { uploadBatteryEvidenceImage } from "@/lib/batteryEvidenceUpload";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { writeAudit } from "@/lib/writeAudit";
import cloudinary from "@/lib/cloudinary";
import RiderSwapReport from "@/models/RiderSwapReport";

export const runtime = "nodejs";
export const maxDuration = 60;
const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

async function activeRide(req: Request) {
  await connectDB();
  const owned = await getOwnedActiveBooking(req);
  if (!owned.ok) return { error: fail(owned.message, owned.status) };
  if (owned.booking.rideStatus !== "In Ride" || !owned.booking.actualRideStart || !owned.booking.pickupOTPVerified) {
    return { error: fail("Swap reports are available during an active ride.", 409) };
  }
  return { booking: owned.booking, rider: owned.rider };
}

export async function GET(req: Request) {
  try {
    const ride = await activeRide(req);
    if (!ride.booking || !ride.rider) return ride.error || fail("Active ride not found.", 404);
    const summary = await riderSwapReportSummary(ride.booking, String(ride.rider.riderId).toUpperCase());
    return NextResponse.json({ success: true, data: summary }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail("Unable to load swap summary.", 500); }
}

export async function POST(req: Request) {
  let uploadedId = "";
  try {
    if (!(await rateLimitAllowed(`rider-swap-report:${clientIp(req)}`, 30, 10 * 60 * 1000))) return fail("Please wait before submitting another report.", 429);
    const form = await req.formData();
    const reportId = String(form.get("reportId") || "").trim().toUpperCase();
    const bookingId = String(form.get("bookingId") || "").trim().toUpperCase();
    if (!/^RSR-[A-F0-9-]{36}$/.test(reportId) || !bookingId) return fail("Reopen the form and try again.", 400);
    const optionalNumber = (name: string) => {
      const raw = String(form.get(name) ?? "").trim();
      return raw ? Number(raw) : undefined;
    };
    const batteryPercentage = optionalNumber("batteryPercentage"), odometerKm = optionalNumber("odometerKm");
    const latitude = optionalNumber("latitude"), longitude = optionalNumber("longitude");
    if ((batteryPercentage !== undefined && (!Number.isFinite(batteryPercentage) || batteryPercentage < 0 || batteryPercentage > 100)) ||
      (odometerKm !== undefined && (!Number.isFinite(odometerKm) || odometerKm < 0 || odometerKm > 2_000_000)) ||
      ((latitude !== undefined || longitude !== undefined) && (latitude === undefined || longitude === undefined || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180))) {
      return fail("Check the optional readings and location.", 400);
    }
    const ride = await activeRide(req);
    if (!ride.booking || !ride.rider) return ride.error || fail("Active ride not found.", 404);
    if (String(ride.booking.bookingId).toUpperCase() !== bookingId) return fail("Refresh your active ride before recording a swap.", 409);
    const riderId = String(ride.rider.riderId).toUpperCase();
    const existing = await RiderSwapReport.findOne({ reportId, bookingId, riderId }).lean();
    if (existing) return NextResponse.json({ success: true, duplicate: true, data: existing });
    const now = new Date();
    const summary = await riderSwapReportSummary(ride.booking, riderId, now);
    const last = await RiderSwapReport.findOne({ riderId, dayKey: summary.dayKey }).sort({ createdAt: -1 }).select("createdAt").lean() as { createdAt?: Date } | null;
    const flags = swapReportFlags(summary.used, summary.included, summary.payPerUse, last?.createdAt ? (now.getTime() - new Date(last.createdAt).getTime()) / 60000 : undefined);
    const photo = form.get("photo");
    let photoUrl = "";
    if (photo instanceof File && photo.size) {
      const image = await uploadBatteryEvidenceImage(photo);
      photoUrl = image.url; uploadedId = image.publicId;
    }
    const report = await RiderSwapReport.create({ reportId, bookingId, riderId, vehicleId: ride.booking.vehicleId,
      hubId: String(ride.booking.currentHub || ride.booking.startHub || "").toUpperCase(),
      hubName: String(ride.booking.currentHub || ride.booking.startHub || ""), dayKey: summary.dayKey,
      planName: summary.planName, included: summary.included, payPerUse: summary.payPerUse,
      usageAtReport: summary.used + 1, flags, batteryPercentage, odometerKm, latitude, longitude, photoUrl, photoPublicId: uploadedId });
    uploadedId = "";
    void writeAudit({ actor: "Rider", action: "RIDER_SWAP_SELF_REPORTED", entity: "RiderSwapReport", entityId: reportId, riderId, bookingId, detail: `Reported swap ${summary.used + 1}; ${flags.join(", ") || "pending review"}` });
    return NextResponse.json({ success: true, data: report }, { status: 201 });
  } catch (error) {
    if (uploadedId) await cloudinary.uploader.destroy(uploadedId).catch(() => undefined);
    if (error && typeof error === "object" && "code" in error && error.code === 11000) return fail("This report was already submitted. Refresh the summary.", 409);
    return fail(error instanceof Error && /photo|image|JPG|PNG|WebP|HEIC/i.test(error.message) ? error.message : "Could not save the report. Please retry.", 400);
  }
}
