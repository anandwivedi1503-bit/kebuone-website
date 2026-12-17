import { denyStaffDeletes, isAdminAuthenticated,
  requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Battery from "@/models/Battery";
import BatterySwap from "@/models/BatterySwap";
import Booking from "@/models/Booking";
import Vehicle from "@/models/Vehicle";
import { abortOptionalTransaction, commitOptionalTransaction, sessionOpts, startOptionalTransaction } from "@/lib/mongoTransaction";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import { writeAudit } from "@/lib/writeAudit";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.swaps);
    if (gate.error) return gate.error;
    await connectDB();

    const { id } = await params;
    const body = await req.json();

    if (body.action === "verify-rider-report") {
      if (!gate.session) return unauthorizedResponse();
      const session = await startOptionalTransaction();
      if (!session) {
        return NextResponse.json({ success: false, message: "Rider swap verification needs MongoDB transactions enabled so both battery packs and the scooter record update together. Ask the system administrator to enable replica-set transactions, then retry." }, { status: 503 });
      }
      try {
        const swapQuery = BatterySwap.findById(id);
        if (session) swapQuery.session(session);
        const swap = await swapQuery;
        if (!swap) {
          await abortOptionalTransaction(session);
          return NextResponse.json({ success: false, message: "Swap record not found." }, { status: 404 });
        }
        if (swap.status !== "PENDING" || swap.batteryReadingsSource !== "RIDER_PHOTO") {
          await abortOptionalTransaction(session);
          return NextResponse.json({ success: false, message: "Only pending rider photo reports can be verified here." }, { status: 409 });
        }

        const vehicleQuery = Vehicle.findOne({ vehicleId: swap.vehicleId });
        if (session) vehicleQuery.session(session);
        const vehicle = await vehicleQuery;
        if (!vehicle) {
          await abortOptionalTransaction(session);
          return NextResponse.json({ success: false, message: "Scooter no longer exists in fleet." }, { status: 404 });
        }
        const bookingQuery = swap.bookingId ? Booking.findOne({ bookingId: swap.bookingId }) : null;
        const booking = bookingQuery ? (session ? await bookingQuery.session(session) : await bookingQuery) : null;
        if (!staffCanAccessBooking(gate.session, booking || { currentHub: vehicle.currentHub, startHub: vehicle.currentHub })) {
          await abortOptionalTransaction(session);
          return hubForbiddenResponse();
        }

        if (String(vehicle.currentBatteryId || "").trim().toUpperCase() !== String(swap.batteryOutId || "").trim().toUpperCase()) {
          await abortOptionalTransaction(session);
          return NextResponse.json({ success: false, message: "The outgoing pack on this report is no longer the scooter’s recorded fitted pack. Reconcile the pack IDs first." }, { status: 409 });
        }
        const batteryOutQuery = Battery.findOne({ batteryId: swap.batteryOutId, isDeleted: { $ne: true } });
        const batteryInQuery = Battery.findOne({ batteryId: swap.batteryInId, isDeleted: { $ne: true } });
        if (session) {
          batteryOutQuery.session(session);
          batteryInQuery.session(session);
        }
        const [batteryOut, batteryIn] = await Promise.all([batteryOutQuery, batteryInQuery]);
        if (!batteryOut || !batteryIn || batteryOut.status !== "IN-VEHICLE" || String(batteryOut.vehicleId || "").toUpperCase() !== String(vehicle.vehicleId || "").toUpperCase() || batteryIn.status !== "READY") {
          await abortOptionalTransaction(session);
          return NextResponse.json({ success: false, message: "Pack inventory does not match the rider report. Confirm that the outgoing pack is fitted here and incoming pack is marked READY." }, { status: 409 });
        }

        const now = new Date();
        await Battery.updateOne({ _id: batteryOut._id }, { $set: { status: "CHARGING", vehicleId: "", chargePercentage: swap.batteryOutPercentage, chargeReadingAt: now, chargeReadingSource: "RIDER_PHOTO", lastSwappedAt: now } }, sessionOpts(session));
        await Battery.updateOne({ _id: batteryIn._id }, { $set: { status: "IN-VEHICLE", vehicleId: vehicle.vehicleId, chargePercentage: swap.batteryInPercentage, chargeReadingAt: now, chargeReadingSource: "RIDER_PHOTO", lastSwappedAt: now }, $inc: { cycleCount: 1 } }, sessionOpts(session));
        const nextVehicleStatus = vehicle.vehicleStatus === "In Ride"
          ? "In Ride"
          : Number(swap.batteryInPercentage || 0) < 20
            ? "Low Battery"
            : "Available";
        await Vehicle.updateOne({ _id: vehicle._id }, { $set: { currentBatteryId: swap.batteryInId, batteryPercentage: swap.batteryInPercentage, batteryReadingAt: now, batteryReadingSource: "RIDER_PHOTO", lastBatterySwapAt: now, vehicleStatus: nextVehicleStatus } }, sessionOpts(session));
        if (booking) {
          booking.batteryPercentage = Number(swap.batteryInPercentage || 0);
          await booking.save(sessionOpts(session));
        }
        swap.status = "COMPLETED";
        swap.staffId = String(gate.session.displayName || gate.session.username || "Authorized staff").slice(0, 80);
        swap.updatedBy = swap.staffId;
        swap.remarks = [String(swap.remarks || "").trim(), "Rider photos and pack IDs verified by EVUDDY staff."].filter(Boolean).join(" · ").slice(0, 500);
        await swap.save(sessionOpts(session));
        await commitOptionalTransaction(session);
        void writeAudit({ actor: swap.staffId, action: "RIDER_BATTERY_SWAP_VERIFIED", entity: "BatterySwap", entityId: swap.swapId, riderId: swap.riderId, bookingId: swap.bookingId, detail: `${swap.batteryOutId} → ${swap.batteryInId}` });
        return NextResponse.json({ success: true, data: swap, message: "Rider swap verified; battery inventory and scooter pack are updated." });
      } catch (error) {
        await abortOptionalTransaction(session);
        return NextResponse.json({ success: false, message: error instanceof Error ? error.message : "Unable to verify rider swap." }, { status: 500 });
      }
    }

    const allowed: Record<string, unknown> = {};
    if (typeof body.staffId === "string") allowed.staffId = body.staffId.trim();
    if (typeof body.remarks === "string") allowed.remarks = body.remarks.trim().slice(0, 500);
    if (typeof body.updatedBy === "string") allowed.updatedBy = body.updatedBy.trim();

    const swap = await BatterySwap.findByIdAndUpdate(
      id,
      { $set: allowed },
      { new: true }
    );

    return NextResponse.json({
      success: true,
      data: swap,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: String(error),
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
        const gate = await requireAdminDashboards(...API_DASHBOARDS.swaps);
    if (gate.error) return gate.error;
    const blockedDelete = await denyStaffDeletes();
    if (blockedDelete) return blockedDelete;

    await connectDB();

    const { id } = await params;

    const swap = await BatterySwap.findById(id);

if (!swap) {
  return NextResponse.json(
    {
      success: false,
      message: "Swap not found.",
    },
    { status: 404 }
  );
}

if (swap.status === "COMPLETED") {
  return NextResponse.json(
    {
      success: false,
      message:
        "Completed battery swaps cannot be deleted.",
    },
    { status: 400 }
  );
}

    await BatterySwap.findByIdAndDelete(id);

    return NextResponse.json({
      success: true,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: String(error),
      },
      { status: 500 }
    );
  }
}
