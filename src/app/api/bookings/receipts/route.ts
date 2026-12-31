import { NextResponse } from "next/server";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import Booking from "@/models/Booking";
import mongoose from "mongoose";
import { money } from "@/lib/gst";
import { buildExtensionReceiptLedger } from "@/lib/extensionReceiptLedger";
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
    rentalPaymentMode: booking.rentalPaymentMode, paymentDue: booking.paymentDue,
    securityDepositAccepted: booking.securityDepositAccepted,
  };
  // Read all rental splits for the extension ledger, independently of the
  // receipt display limit. Older receipts without a recorded split stay unassigned.
  const rentalReceipts = await Transaction.find({ bookingId, isDeleted: { $ne: true }, status: "Success", rentalAmount: { $gt: 0 } })
    .select("transactionId paymentMethod rentalAmount rentalExtensionAllocations createdAt remarks").lean<Record<string, any>[]>();
  const { extensionSummaries, extensionReceipts, unassignedRentalReceipts } =
    buildExtensionReceiptLedger(booking.rentalExtensions || [], rentalReceipts);
  return NextResponse.json({ success: true, data: transactions, bookingDetails, extensionSummaries, extensionReceipts, unassignedRentalReceipts });
}

/** Assign an existing receipt's recorded rental portion to an extension.
 * This changes reporting attribution only, never the payment amount or balance.
 */
export async function POST(req: Request) {
  const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite);
  if (gate.error) return gate.error;
  const body = await req.json().catch(() => ({}));
  const bookingId = String(body.bookingId || "").trim().toUpperCase();
  const extensionId = String(body.extensionId || "").trim().toUpperCase();
  const transactionId = String(body.transactionId || "").trim();
  const amount = Number(body.amount);
  if (!bookingId || !extensionId || !transactionId || !Number.isFinite(amount) || amount < 1 || money(amount) !== amount)
    return NextResponse.json({ success: false, message: "Choose a receipt and enter a valid rental amount." }, { status: 400 });
  await connectDB();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const booking = await Booking.findOne({ bookingId, isDeleted: { $ne: true } }).session(session);
      if (!booking || !staffCanAccessBooking(gate.session, booking)) throw new Error("Booking unavailable.");
      const extension = (booking.rentalExtensions || []).find((item: any) => item.extensionId === extensionId);
      if (!extension) throw new Error("Extension not found on this booking.");
      const receipt = await Transaction.findOne({ bookingId, transactionId, status: "Success", isDeleted: { $ne: true } }).session(session);
      if (!receipt) throw new Error("Recorded receipt not found.");
      const allocations = Array.isArray(receipt.rentalExtensionAllocations) ? receipt.rentalExtensionAllocations : [];
      const available = money(Number(receipt.rentalAmount || 0) - allocations.reduce((n: number, row: any) => n + Number(row.amount || 0), 0));
      const used = await Transaction.aggregate([
        { $match: { bookingId, status: "Success", isDeleted: { $ne: true } } },
        { $unwind: "$rentalExtensionAllocations" },
        { $match: { "rentalExtensionAllocations.extensionId": extensionId } },
        { $group: { _id: null, amount: { $sum: "$rentalExtensionAllocations.amount" } } },
      ]).session(session);
      const remaining = money(Number(extension.rentalAmount || 0) - Number(used[0]?.amount || 0));
      if (amount > available + 0.009 || amount > remaining + 0.009) throw new Error("Amount exceeds the unassigned receipt or remaining extension rent.");
      const existing = allocations.find((row: any) => row.extensionId === extensionId);
      if (existing) existing.amount = money(Number(existing.amount || 0) + amount);
      else allocations.push({ extensionId, amount });
      receipt.rentalExtensionAllocations = allocations;
      await receipt.save({ session });
      // Serialize attribution with payments on this booking.
      await Booking.updateOne({ _id: booking._id }, { $set: { updatedAt: new Date() } }, { session, timestamps: false });
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ success: false, message: error instanceof Error ? error.message : "Could not assign receipt." }, { status: 400 });
  } finally { await session.endSession(); }
}
