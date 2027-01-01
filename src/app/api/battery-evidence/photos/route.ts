import { NextResponse } from "next/server";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import { uploadBatteryEvidenceImage } from "@/lib/batteryEvidenceUpload";
import cloudinary from "@/lib/cloudinary";
import { writeAudit } from "@/lib/writeAudit";
import BatteryEvidence from "@/models/BatteryEvidence";
import BatterySwap from "@/models/BatterySwap";
import Booking from "@/models/Booking";

export const runtime = "nodejs";
export const maxDuration = 60;
const reply = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });
type EvidencePhotos = {
  evidenceId: string; swapId?: string; batteryPhotoUrl?: string; meterPhotoUrl?: string;
  batteryPhotoPublicId?: string; meterPhotoPublicId?: string;
};

async function bookingForStaff(bookingId: string, session: Parameters<typeof staffCanAccessBooking>[0]) {
  const booking = await Booking.findOne({ bookingId, isDeleted: { $ne: true } });
  if (!booking) return { error: reply("Booking not found.", 404) };
  if (!staffCanAccessBooking(session, booking)) return { error: hubForbiddenResponse() };
  return { booking };
}

// Recover photos held by staff. The time is the reported capture time, and the
// source remains CRM so it is distinguishable from a live rider upload.
export async function POST(req: Request) {
  const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite);
  if (gate.error || !gate.session) return gate.error || reply("Staff sign-in required.", 401);
  const uploaded: string[] = [];
  try {
    const form = await req.formData();
    const bookingId = String(form.get("bookingId") || "").trim().toUpperCase();
    const stage = String(form.get("stage") || "").trim().toUpperCase();
    const swapId = String(form.get("swapId") || "").trim().toUpperCase();
    const capturedAt = new Date(String(form.get("capturedAt") || ""));
    const percentText = String(form.get("batteryPercentage") ?? "").trim();
    const kmText = String(form.get("odometerKm") ?? "").trim();
    const batteryPercentage = Number(percentText), odometerKm = Number(kmText);
    if (!bookingId || !["RIDE_START", "YARD_RETURN", "SWAP_OUTGOING", "SWAP_INCOMING"].includes(stage) ||
      !Number.isFinite(capturedAt.getTime()) || capturedAt.getTime() > Date.now() || !percentText || !kmText ||
      !Number.isFinite(batteryPercentage) || batteryPercentage < 0 || batteryPercentage > 100 ||
      !Number.isFinite(odometerKm) || odometerKm < 0 || odometerKm > 2_000_000) {
      return reply("Enter the capture time, stage, battery percentage and odometer reading.", 400);
    }
    await connectDB();
    const loaded = await bookingForStaff(bookingId, gate.session);
    if (loaded.error || !loaded.booking) return loaded.error || reply("Booking not found.", 404);
    const booking = loaded.booking;
    if (stage.startsWith("SWAP_") && (!swapId || !(await BatterySwap.exists({ swapId, bookingId })))) {
      return reply("Choose an existing swap ID belonging to this booking.", 400);
    }
    if (!stage.startsWith("SWAP_") && swapId) return reply("Swap ID applies only to swap photos.", 400);
    const existing = await BatteryEvidence.exists({ bookingId, stage, swapId: swapId || { $in: ["", null] }, isDeleted: { $ne: true },
      $or: [{ batteryPhotoUrl: { $type: "string", $ne: "" } }, { meterPhotoUrl: { $type: "string", $ne: "" } }] });
    if (existing) return reply("Photos already exist for this stage. Review them before adding another copy.", 409);
    const battery = await uploadBatteryEvidenceImage(form.get("batteryPhoto")); uploaded.push(battery.publicId);
    const meter = await uploadBatteryEvidenceImage(form.get("meterPhoto")); uploaded.push(meter.publicId);
    const recordedBy = String(gate.session.username || "staff").slice(0, 100);
    const evidence = await BatteryEvidence.create({ bookingId, riderId: booking.riderId, vehicleId: booking.vehicleId,
      stage, swapId, batteryId: String(form.get("batteryId") || "").trim().toUpperCase().slice(0, 100),
      batteryPercentage, odometerKm, batteryPhotoUrl: battery.url, batteryPhotoPublicId: battery.publicId,
      meterPhotoUrl: meter.url, meterPhotoPublicId: meter.publicId, recordedBy, source: "CRM", capturedAt });
    uploaded.length = 0;
    void writeAudit({ actor: recordedBy, action: "BATTERY_EVIDENCE_STAFF_UPLOAD", entity: "BatteryEvidence",
      entityId: evidence.evidenceId, bookingId, riderId: booking.riderId, detail: `${stage} · ${batteryPercentage}% · ${odometerKm} km` });
    return NextResponse.json({ success: true, data: evidence }, { status: 201 });
  } catch (error) {
    await Promise.allSettled(uploaded.filter(Boolean).map(id => cloudinary.uploader.destroy(id, { invalidate: true })));
    return reply(error instanceof Error ? error.message : "Could not save photos.", 400);
  }
}

// Remove images from storage while retaining the reading and its audit history.
// Both sides of a swap share the meter image, so remove the pair together.
export async function DELETE(req: Request) {
  const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite);
  if (gate.error || !gate.session) return gate.error || reply("Staff sign-in required.", 401);
  try {
    const body = await req.json().catch(() => ({}));
    const bookingId = String(body.bookingId || "").trim().toUpperCase();
    const evidenceId = String(body.evidenceId || "").trim().toUpperCase();
    const reason = String(body.reason || "").trim().slice(0, 400);
    if (!bookingId || !evidenceId || reason.length < 5) return reply("Enter a reason for removing these photos.", 400);
    await connectDB();
    const loaded = await bookingForStaff(bookingId, gate.session);
    if (loaded.error || !loaded.booking) return loaded.error || reply("Booking not found.", 404);
    const row = await BatteryEvidence.findOne({ bookingId, evidenceId, isDeleted: { $ne: true } }).lean() as EvidencePhotos | null;
    if (!row) return reply("Evidence not found.", 404);
    const rows: EvidencePhotos[] = row.swapId ? await BatteryEvidence.find({ bookingId, swapId: row.swapId, isDeleted: { $ne: true } }).lean() as unknown as EvidencePhotos[] : [row];
    const ids = rows.map(item => item.evidenceId);
    const publicIds = [...new Set(rows.flatMap(item => [item.batteryPhotoPublicId, item.meterPhotoPublicId]).filter(Boolean))] as string[];
    const urls = [...new Set(rows.flatMap(item => [item.batteryPhotoUrl, item.meterPhotoUrl]).filter(Boolean))] as string[];
    for (const publicId of publicIds) {
      const shared = await BatteryEvidence.exists({ evidenceId: { $nin: ids }, isDeleted: { $ne: true },
        $or: [{ batteryPhotoPublicId: publicId }, { meterPhotoPublicId: publicId }] });
      if (shared) continue;
      const result = await cloudinary.uploader.destroy(publicId, { invalidate: true });
      if (!["ok", "not found"].includes(result.result)) throw new Error("Photo removal did not complete. Please retry.");
    }
    const removedAt = new Date(), removedBy = String(gate.session.username || "staff").slice(0, 100);
    await BatteryEvidence.updateMany({ bookingId, evidenceId: { $in: ids } }, { $set: {
      batteryPhotoUrl: "", batteryPhotoPublicId: "", meterPhotoUrl: "", meterPhotoPublicId: "",
      photosRemovedAt: removedAt, photosRemovedBy: removedBy, photoRemovalReason: reason,
    } });
    if (row.swapId && urls.length) {
      for (const field of ["batteryOutPhotoUrl", "batteryInPhotoUrl", "meterPhotoUrl"]) {
        await BatterySwap.updateMany({ bookingId, swapId: row.swapId, [field]: { $in: urls } }, { $set: { [field]: "" } });
      }
    }
    void writeAudit({ actor: removedBy, action: "BATTERY_EVIDENCE_PHOTOS_REMOVED", entity: "BatteryEvidence",
      entityId: evidenceId, bookingId, riderId: loaded.booking.riderId, detail: reason });
    return NextResponse.json({ success: true, message: "Photos removed. Readings and history were retained.",
      legacyStorageUnconfirmed: rows.some(item => (item.batteryPhotoUrl && !item.batteryPhotoPublicId) || (item.meterPhotoUrl && !item.meterPhotoPublicId)) });
  } catch (error) {
    return reply(error instanceof Error ? error.message : "Could not remove photos.", 400);
  }
}
