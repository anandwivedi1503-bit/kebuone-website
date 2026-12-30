import crypto from "crypto";
import mongoose from "mongoose";
import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { getManagedRentalCatalog } from "@/lib/managedRentalCatalog";
import { renewalQuote, renewalUnavailableReason } from "@/lib/rentalRenewal";
import { getRenewableSecurityDeposit } from "@/lib/securityDepositPolicy";
import { rentalEndAtStart } from "@/lib/rentalSchedule";
import { money } from "@/lib/gst";
import { COMPANY_SECURITY_DEPOSIT, MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import { writeAudit } from "@/lib/writeAudit";
import { nextBookingId } from "@/lib/nextBookingId";
import { generateSixDigitOtp, pickupOtpExpiry } from "@/lib/otp";
import Booking from "@/models/Booking";
import Refund from "@/models/Refund";
import Rider from "@/models/Rider";
import Vehicle from "@/models/Vehicle";
import Wallet from "@/models/Wallet";
import WalletTransaction from "@/models/WalletTransaction";

export const runtime = "nodejs";

const depositRefundFilter = (bookingId: string) => ({ bookingId, $or: [
  { refundSource: "Security Deposit" }, { remarks: /security deposit/i },
] });

export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite);
    if (gate.error) return gate.error;
    await connectDB();
    const body = await req.json();
    const previousId = String(body.previousBookingId || "").trim().toUpperCase();
    if (!previousId) return NextResponse.json({ success: false, message: "Previous booking ID is required." }, { status: 400 });
    const catalog = await getManagedRentalCatalog();
    const quote = renewalQuote(catalog, body.planId, body.mode, body.units);
    if (!quote) return NextResponse.json({ success: false, message: "Choose a valid plan and duration." }, { status: 400 });
    const schedule = ["UPFRONT", "DAILY", "PERIOD_END", "TERM_END"].includes(String(body.paymentSchedule))
      ? String(body.paymentSchedule) as "UPFRONT" | "DAILY" | "PERIOD_END" | "TERM_END"
      : quote.mode === "Daily" ? "DAILY" : "PERIOD_END";
    const requestedDeposit = body.securityDeposit == null || body.securityDeposit === "" ? COMPANY_SECURITY_DEPOSIT : Number(body.securityDeposit);
    if (!Number.isFinite(requestedDeposit) || requestedDeposit < MINIMUM_SECURITY_DEPOSIT || requestedDeposit > COMPANY_SECURITY_DEPOSIT) {
      return NextResponse.json({ success: false, message: `Choose a deposit from ₹${MINIMUM_SECURITY_DEPOSIT} to ₹${COMPANY_SECURITY_DEPOSIT}.` }, { status: 400 });
    }

    session = await mongoose.startSession();
    session.startTransaction();
    const previous = await Booking.findOne({ bookingId: previousId, isDeleted: { $ne: true } }).session(session);
    if (!previous) throw new Error("Previous booking not found.");
    if (!staffCanAccessBooking(gate.session, previous)) {
      await session.abortTransaction(); await session.endSession(); session = null;
      return hubForbiddenResponse();
    }
    const unavailable = renewalUnavailableReason(previous.toObject());
    if (unavailable) throw new Error(unavailable);
    const carriedDeposit = getRenewableSecurityDeposit(previous.toObject());
    if (carriedDeposit > 0 && carriedDeposit < MINIMUM_SECURITY_DEPOSIT) {
      throw new Error("The old deposit is below ₹1,500. Select a new deposit between ₹1,500 and ₹2,500.");
    }
    const depositRequired = carriedDeposit > 0 ? COMPANY_SECURITY_DEPOSIT : requestedDeposit;
    const depositShortfall = money(Math.max(0, depositRequired - carriedDeposit));
    const depositAccepted = carriedDeposit >= MINIMUM_SECURITY_DEPOSIT;

    const refunds = await Refund.find(depositRefundFilter(previousId)).session(session);
    if (refunds.some(refund => ["PROCESSING", "REFUNDED"].includes(String(refund.refundStatus || "").toUpperCase()) ||
      refund.razorpayRefundId || refund.razorpayRefunds?.length || refund.processedAt)) {
      throw new Error("This deposit refund is already processing or completed, so it cannot be carried into a renewal.");
    }
    for (const refund of refunds) {
      if (["PENDING", "APPROVED"].includes(String(refund.refundStatus || "").toUpperCase())) {
        refund.refundStatus = "REJECTED";
        refund.remarks = `Deposit carried to renewal; no refund issued.`;
        refund.updatedBy = String(gate.session?.username || "Yard staff").slice(0, 80);
        await refund.save({ session });
      }
    }

    const rider = await Rider.findOne({ riderId: previous.riderId, isDeleted: { $ne: true } }).session(session);
    if (!rider) throw new Error("Rider account was not found.");
    const vehicle = await Vehicle.findOneAndUpdate({
      vehicleId: previous.vehicleId,
      vehicleStatus: { $in: ["Available", "available"] },
      currentBookingId: { $in: ["", null] },
      assignedRider: { $in: ["", null] },
      isActive: { $ne: false }, isDeleted: { $ne: true },
    }, { $set: { vehicleStatus: depositAccepted ? "Ready For Pickup" : "Booked",
      assignedRider: rider.riderId, currentRiderId: rider.riderId } }, { new: true, session });
    if (!vehicle) throw new Error("The previous scooter is not available at the yard now. Refresh Fleet before renewing this booking.");
    const riderClaim = await Rider.updateOne({ _id: rider._id, activeRide: { $ne: true }, currentBookingId: { $in: ["", null] }, bookingEnabled: true },
      { $set: { currentBookingId: "RENEWAL_PENDING" } }, { session });
    if (!riderClaim.modifiedCount) throw new Error("This rider has another active booking or is not currently eligible to book.");

    const wallet = await Wallet.findOne({ riderId: rider.riderId, isDeleted: { $ne: true } }).session(session);
    if (!wallet) throw new Error("The rider deposit wallet record needs staff review before renewal.");
    if (carriedDeposit > 0) {
      if (previous.securityDepositHoldReleased) wallet.securityDepositHold = money(Number(wallet.securityDepositHold || 0) + carriedDeposit);
      else if (money(wallet.securityDepositHold) + 0.009 < carriedDeposit) throw new Error("The wallet deposit hold does not match the prior booking. Ask an administrator to reconcile it before renewal.");
      await wallet.save({ session });
    }

    const bookingId = await nextBookingId("BK", session);
    const now = new Date();
    const end = rentalEndAtStart(now, quote.mode, undefined, undefined, quote.units);
    if (!end) throw new Error("Could not calculate this renewal end date.");
    const pickupOTP = depositAccepted ? generateSixDigitOtp() : "";
    const initialStatus = depositAccepted ? "Ready For Pickup" : "Booked";
    const payable = money(quote.rentalTotal + (depositAccepted ? 0 : depositRequired));
    const created = await Booking.create([{
      bookingId, bookingRequestId: crypto.randomUUID(), riderId: rider.riderId, userId: rider._id,
      userName: rider.fullName, userPhone: rider.phone, userEmail: rider.email,
      bookingDate: now, bookingTime: now, vehicleId: vehicle.vehicleId, vehicleNumber: vehicle.registrationNumber,
      vehicleStickerCode: vehicle.stickerCode || previous.vehicleStickerCode, chassisNumber: vehicle.chassisNumber,
      vehicleType: vehicle.vehicleType || "Electric Scooter", vehicleModel: vehicle.vehicleModel,
      batteryPercentage: vehicle.batteryPercentage, batteryType: vehicle.batteryType || "Chargeable",
      registrationType: vehicle.registrationType || "RTO", currentHub: vehicle.currentHub,
      startHub: vehicle.currentHub, pickupHubName: vehicle.currentHub, pickupCity: previous.pickupCity,
      rentalMode: quote.mode, rentalPaymentMode: schedule, rentalUnits: quote.units,
      rentalPlanId: quote.plan.id, rentalPlanName: quote.plan.name,
      batterySwapsIncluded: quote.plan.includedBatterySwaps, batterySwapsUnlimited: quote.plan.unlimitedBatterySwaps,
      rentalServiceLevel: quote.plan.serviceLabel, dailyRate: quote.plan.rates.Daily,
      weeklyRate: quote.plan.rates.Weekly, monthlyRate: quote.plan.rates.Monthly,
      rentalStartDate: now, rentalEndDate: end, expectedReturnDate: end,
      rateApplied: quote.tax.taxableAmount, totalAmount: quote.tax.taxableAmount,
      gstAmount: quote.tax.gstAmount, cgstAmount: quote.tax.cgstAmount, sgstAmount: quote.tax.sgstAmount,
      paymentDue: payable, pendingAmount: payable, receivedAmount: 0, paymentStatus: "Pending",
      rideStatus: initialStatus, firstRideFree: false, pickupOTP,
      pickupOTPExpiry: pickupOTP ? pickupOtpExpiry(now) : null, pickupOTPVerified: false,
      securityDeposit: depositRequired, securityDepositRequired: depositRequired,
      securityDepositHeld: carriedDeposit, securityDepositCollected: carriedDeposit,
      securityDepositCarried: carriedDeposit, securityDepositShortfall: depositShortfall,
      securityDepositAccepted: depositAccepted,
      depositOriginBookingId: previous.depositOriginBookingId || previousId, renewedFromBookingId: previousId,
      securityDepositHoldReleased: false, bookingSource: "Admin Panel", updatedBy: gate.session?.username || "yard staff",
    }], { session });
    const renewal = created[0];
    await Vehicle.updateOne({ _id: vehicle._id, currentBookingId: { $in: ["", null] } }, { $set: { currentBookingId: bookingId } }, { session });
    const riderFinalize = await Rider.updateOne({ _id: rider._id, currentBookingId: "RENEWAL_PENDING" },
      { $set: { currentBookingId: bookingId } }, { session });
    if (!riderFinalize.modifiedCount) throw new Error("Could not attach the renewal to the rider account.");
    previous.securityDepositHeld = 0;
    previous.securityDepositHoldReleased = true;
    previous.depositTransferredToBookingId = bookingId;
    previous.refundAmount = 0;
    await previous.save({ session });
    if (carriedDeposit > 0) {
      await WalletTransaction.create([{
        transactionId: `WTX-${crypto.randomUUID().replace(/-/g, "").slice(0, 24).toUpperCase()}`,
        riderId: rider.riderId, userId: rider._id, userName: rider.fullName, bookingId,
        amount: carriedDeposit, paymentMethod: "Wallet", transactionType: "Security Deposit Hold",
        balanceAfter: wallet.balance, status: "Success", remarks: `Existing deposit carried from ${previousId}; no new payment.`,
      }], { session });
    }
    await session.commitTransaction();
    await session.endSession(); session = null;
    void writeAudit({ actor: String(gate.session?.username || "yard staff"), action: "RENTAL_RENEWED_BY_STAFF", entity: "Booking", entityId: bookingId,
      riderId: rider.riderId, bookingId, detail: `${previousId} → ${bookingId}; ${quote.plan.name}, ${quote.mode} ${quote.units}; carried deposit ₹${carriedDeposit}; deposit gap ₹${depositShortfall}.` });
    return NextResponse.json({ success: true, bookingId, previousBookingId: previousId,
      riderName: rider.fullName, vehicleId: vehicle.vehicleId, rentalAmount: quote.rentalTotal,
      depositRequired, carriedDeposit, depositShortfall, pendingAmount: payable,
      pickupOTP: pickupOTP || undefined, rideStatus: initialStatus,
      message: !depositAccepted
        ? `Renewal created on the same scooter. Collect the refundable deposit before pickup; rent is tracked separately.`
        : `Renewal created on the same scooter. The deposit carries forward; rent is due on the selected schedule.` });
  } catch (error) {
    if (session) { try { await session.abortTransaction(); } catch {} await session.endSession(); }
    const message = error instanceof Error ? error.message : "Could not create this renewal.";
    return NextResponse.json({ success: false, message }, { status: message === "Previous booking not found." ? 404 : 400 });
  }
}
