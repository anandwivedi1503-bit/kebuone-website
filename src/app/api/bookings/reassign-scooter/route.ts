import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { writeAudit } from "@/lib/writeAudit";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import Booking from "@/models/Booking";
import Vehicle from "@/models/Vehicle";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite, ...API_DASHBOARDS.vehiclesWrite);
    if (gate.error) return gate.error;
    await connectDB();
    const body = await req.json();
    const bookingId = String(body.bookingId || "").trim().toUpperCase();
    const nextVehicleId = String(body.vehicleId || "").trim().toUpperCase();
    const reason = String(body.reason || "").trim().slice(0, 400);
    const oldVehicleStatus = ["Available", "Damaged", "Maintenance"].includes(String(body.oldVehicleStatus))
      ? String(body.oldVehicleStatus) as "Available" | "Damaged" | "Maintenance"
      : "Maintenance";
    if (!bookingId || !nextVehicleId || reason.length < 5) {
      return NextResponse.json({ success: false, message: "Enter the booking, replacement scooter, and a clear reason." }, { status: 400 });
    }
    session = await mongoose.startSession();
    session.startTransaction();
    const booking = await Booking.findOne({ bookingId, isDeleted: { $ne: true } }).session(session);
    if (!booking) throw new Error("Booking not found.");
    if (!staffCanAccessBooking(gate.session, booking)) {
      await session.abortTransaction(); await session.endSession(); session = null;
      return hubForbiddenResponse();
    }
    if (booking.rideStatus !== "In Ride") throw new Error("Only a scooter assigned to an active ride can be replaced.");
    if (nextVehicleId === String(booking.vehicleId).toUpperCase()) throw new Error("Choose a different replacement scooter.");
    const oldVehicle = await Vehicle.findOne({ vehicleId: booking.vehicleId }).session(session);
    if (!oldVehicle || oldVehicle.vehicleStatus !== "In Ride" || String(oldVehicle.currentBookingId || "").toUpperCase() !== bookingId) {
      throw new Error("The current scooter is no longer assigned to this ride.");
    }
    const nextVehicle = await Vehicle.findOne({ vehicleId: nextVehicleId, isDeleted: { $ne: true }, isActive: { $ne: false } }).session(session);
    if (!nextVehicle) throw new Error("Replacement scooter not found or inactive.");
    if (nextVehicle.vehicleStatus !== "Available" || String(nextVehicle.currentBookingId || "").trim()) {
      throw new Error("Replacement scooter must be Available and unassigned.");
    }
    const hub = String(booking.currentHub || booking.startHub || "").trim();
    if (hub && String(nextVehicle.currentHub || "").trim().toLowerCase() !== hub.toLowerCase()) {
      throw new Error(`Replacement scooter must be at the current ride hub: ${hub}.`);
    }
    const changedAt = new Date();
    const staffName = String(gate.session?.username || "yard staff").slice(0, 80);
    const oldUpdate = await Vehicle.updateOne({ _id: oldVehicle._id, vehicleStatus: "In Ride", currentBookingId: bookingId }, {
      $set: {
        vehicleStatus: oldVehicleStatus,
        currentBookingId: "",
        currentRiderId: "",
        assignedRider: "",
        lockStatus: oldVehicleStatus === "Available" && !oldVehicle.nexularDeviceId ? "Unlocked" : "Locked",
        remarks: reason,
      },
    }, { session });
    if (!oldUpdate.modifiedCount) throw new Error("Could not safely release the previous scooter.");
    const newUpdate = await Vehicle.updateOne({ _id: nextVehicle._id, vehicleStatus: "Available", currentBookingId: { $in: ["", null] } }, {
      $set: { vehicleStatus: "In Ride", currentBookingId: bookingId, currentRiderId: booking.riderId, assignedRider: booking.riderId,
        lockStatus: nextVehicle.nexularDeviceId ? "Locked" : "Unlocked" },
    }, { session });
    if (!newUpdate.modifiedCount) throw new Error("Replacement scooter was assigned to another booking. Refresh and retry.");
    const oldId = String(booking.vehicleId || "");
    booking.vehicleAssignmentHistory.push({ fromVehicleId: oldId, toVehicleId: nextVehicleId, reason, oldVehicleStatus, changedAt, changedBy: staffName } as never);
    booking.vehicleId = nextVehicleId;
    booking.vehicleNumber = String(nextVehicle.registrationNumber || "");
    booking.vehicleStickerCode = String(nextVehicle.stickerCode || "");
    booking.chassisNumber = String(nextVehicle.chassisNumber || "");
    booking.vehicleModel = String(nextVehicle.vehicleModel || "");
    booking.batteryPercentage = Number(nextVehicle.batteryPercentage || 0);
    booking.updatedBy = staffName;
    await booking.save({ session });
    await session.commitTransaction(); await session.endSession(); session = null;
    void writeAudit({ actor: staffName, action: "ACTIVE_RIDE_SCOOTER_REASSIGNED", entity: "Booking", entityId: bookingId,
      riderId: booking.riderId, bookingId, detail: `${oldId} → ${nextVehicleId} · old scooter ${oldVehicleStatus} · ${reason}` });
    return NextResponse.json({ success: true, bookingId, oldVehicleId: oldId, vehicleId: nextVehicleId,
      vehicleStickerCode: nextVehicle.stickerCode, oldVehicleStatus,
      message: `Ride moved to ${nextVehicleId}. ${oldId} is marked ${oldVehicleStatus}.${oldVehicleStatus === "Available" ? " The returned scooter is now eligible to appear in booking inventory." : ""} ${nextVehicle.nexularDeviceId ? "Unlock the replacement in the IoT dashboard before the rider uses it." : ""}` });
  } catch (error) {
    if (session) { try { await session.abortTransaction(); } catch {} await session.endSession(); }
    const message = error instanceof Error ? error.message : "Could not reassign the scooter.";
    return NextResponse.json({ success: false, message }, { status: message === "Booking not found." ? 404 : 400 });
  }
}
