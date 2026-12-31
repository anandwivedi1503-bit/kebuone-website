import { NextResponse } from "next/server";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import Booking from "@/models/Booking";
import Transaction from "@/models/Transaction";

export async function GET(req: Request) {
  const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsRead);
  if (gate.error) return gate.error;
  const bookingId = new URL(req.url).searchParams.get("bookingId")?.trim().toUpperCase();
  if (!bookingId) return NextResponse.json({ success: false, message: "Booking ID required." }, { status: 400 });
  await connectDB();
  const booking = await Booking.findOne({ bookingId, isDeleted: { $ne: true } }).lean<Record<string, any> | null>();
  if (!booking) return NextResponse.json({ success: false, message: "Booking not found." }, { status: 404 });
  if (!staffCanAccessBooking(gate.session, booking)) return hubForbiddenResponse();
  const transactions = await Transaction.find({ bookingId, isDeleted: { $ne: true }, status: "Success" })
    .sort({ createdAt: -1 }).limit(100).lean();
  const bookingDetails = {
    bookingId, riderId: booking.riderId, vehicleId: booking.vehicleId, vehicleNumber: booking.vehicleNumber,
    rentalMode: booking.rentalMode, rentalPlanName: booking.rentalPlanName, rentalUnits: booking.rentalUnits, rentalStartDate: booking.rentalStartDate,
    rentalEndDate: booking.rentalEndDate, bookingDate: booking.bookingDate,
    securityDeposit: booking.securityDeposit, securityDepositHeld: booking.securityDepositHeld,
    securityDepositCollected: booking.securityDepositCollected, securityDepositRequired: booking.securityDepositRequired,
    securityDepositCarried: booking.securityDepositCarried, rateApplied: booking.rateApplied,
    totalAmount: booking.totalAmount, gstAmount: booking.gstAmount, cgstAmount: booking.cgstAmount,
    sgstAmount: booking.sgstAmount, receivedAmount: booking.receivedAmount, pendingAmount: booking.pendingAmount,
    paymentStatus: booking.paymentStatus, rideStatus: booking.rideStatus,
  };
  return NextResponse.json({ success: true, data: transactions, bookingDetails });
}
