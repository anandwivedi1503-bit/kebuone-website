import { NextResponse } from "next/server";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import Booking from "@/models/Booking";

// An active scooter remains assigned until the yard completes its return.
export async function POST(req: Request) {
  const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite);
  if (gate.error) return gate.error;
  if (!gate.session) return NextResponse.json({ success: false }, { status: 401 });
  const body = await req.json();
  const bookingId = String(body.bookingId || "").trim().toUpperCase();
  const reason = String(body.reason || "").trim().slice(0, 500);
  if (!bookingId || !reason) return NextResponse.json({ success: false, message: "Booking and reason are required." }, { status: 400 });
  await connectDB();
  const booking = await Booking.findOne({ bookingId, rideStatus: "In Ride", isDeleted: { $ne: true } }).select("currentHub startHub").lean() as { currentHub?: unknown; startHub?: unknown } | null;
  if (!booking) return NextResponse.json({ success: false, message: "Active booking not found." }, { status: 404 });
  if (!staffCanAccessBooking(gate.session, booking)) return hubForbiddenResponse();
  const updated = await Booking.findOneAndUpdate({ bookingId, rideStatus: "In Ride", returnRequestedAt: { $exists: false } }, {
    $set: { returnRequestedAt: new Date(), returnRequestedBy: gate.session.username, returnRequestReason: reason },
  });
  if (!updated) return NextResponse.json({ success: false, message: "Return was already requested or the ride has ended." }, { status: 409 });
  return NextResponse.json({ success: true, message: "Return requested. Complete the ride at the yard when the scooter is returned." });
}
