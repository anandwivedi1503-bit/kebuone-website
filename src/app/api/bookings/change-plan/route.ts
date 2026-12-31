import crypto from "crypto";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { getManagedRentalCatalog } from "@/lib/managedRentalCatalog";
import { renewalQuote } from "@/lib/rentalRenewal";
import { rentalEndAtStart, renewalUnitLimit } from "@/lib/rentalSchedule";
import { getRenewableSecurityDeposit } from "@/lib/securityDepositPolicy";
import { MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";
import { money } from "@/lib/gst";
import { nextBookingId } from "@/lib/nextBookingId";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import { writeAudit } from "@/lib/writeAudit";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import Vehicle from "@/models/Vehicle";
import BatterySwap from "@/models/BatterySwap";
import BatterySwapAuthorization from "@/models/BatterySwapAuthorization";
import Refund from "@/models/Refund";
import { batterySwapDayRecordFilter, batterySwapDayKey, batterySwapUsageCount } from "@/lib/batterySwapEntitlement";

export const runtime = "nodejs";

// Change the rental contract while custody of the scooter continues. Each plan
// has its own booking and payment ledger; the existing deposit moves once.
export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite);
    if (gate.error) return gate.error;
    const body = await req.json();
    const bookingId = String(body.bookingId || "").trim().toUpperCase();
    const reason = String(body.reason || "").trim().slice(0, 400);
    const schedule = String(body.paymentSchedule || "");
    if (!bookingId || body.riderConfirmed !== true || reason.length < 5 ||
      !["UPFRONT", "DAILY", "PERIOD_END", "TERM_END"].includes(schedule)) {
      throw new Error("Confirm the rider’s request, enter a reason and select a payment schedule.");
    }
    await connectDB();
    const quote = renewalQuote(await getManagedRentalCatalog(), body.planId, body.mode, body.units);
    if (!quote) throw new Error("Choose a valid plan and duration.");
    session = await mongoose.startSession();
    session.startTransaction();
    const previous = await Booking.findOne({ bookingId, isDeleted: { $ne: true } }).session(session);
    if (!previous) throw new Error("Booking not found.");
    if (!staffCanAccessBooking(gate.session, previous)) {
      await session.abortTransaction(); await session.endSession(); session = null;
      return hubForbiddenResponse();
    }
    if (previous.rideStatus !== "In Ride" || !["Daily", "Weekly", "Monthly"].includes(previous.rentalMode)) {
      throw new Error("Only an active standard rental can change plans here.");
    }
    if (money(previous.pendingAmount) > 0.009) throw new Error("Record the previous plan’s outstanding balance before changing plans. Its contracted charge remains on the previous booking.");
    const deposit = getRenewableSecurityDeposit(previous.toObject());
    if (deposit < MINIMUM_SECURITY_DEPOSIT || previous.securityDepositRefunded || previous.securityDepositHoldReleased) {
      throw new Error("The active deposit needs reconciliation before changing this plan.");
    }
    const depositRefund = await Refund.exists({ bookingId, refundStatus: { $in: ["PENDING", "APPROVED", "PROCESSING", "REFUNDED"] },
      $or: [{ refundSource: "Security Deposit" }, { remarks: /security deposit/i }] }).session(session);
    if (depositRefund) throw new Error("Resolve the existing deposit refund before carrying the deposit to a new plan.");
    const rider = await Rider.findOne({ riderId: previous.riderId, currentBookingId: bookingId, activeRide: true, isDeleted: { $ne: true } }).session(session);
    const vehicle = await Vehicle.findOne({ vehicleId: previous.vehicleId, vehicleStatus: "In Ride", currentBookingId: bookingId }).session(session);
    if (!rider || !vehicle) throw new Error("The rider or scooter assignment changed. Refresh the booking and try again.");
    const now = new Date();
    const openSwap = await BatterySwapAuthorization.exists({ bookingId, activeSlot: "ACTIVE", status: { $in: ["REDEEMING", "REDEEMED"] } }).session(session);
    if (openSwap) throw new Error("Finish the in-progress battery swap before changing plans.");
    const swapDay = batterySwapDayKey(now);
    const recordedSwaps = await BatterySwap.countDocuments(batterySwapDayRecordFilter(bookingId, now)).session(session);
    const swapsUsed = batterySwapUsageCount(previous.toObject(), recordedSwaps, swapDay);
    await BatterySwapAuthorization.updateMany({ bookingId, status: "ISSUED", activeSlot: "ACTIVE" },
      { $set: { status: "CANCELLED" }, $unset: { activeSlot: "" } }, { session });
    const end = rentalEndAtStart(now, quote.mode, undefined, undefined, quote.units, renewalUnitLimit(quote.mode));
    if (!end) throw new Error("Could not calculate the new plan end date.");
    const nextId = await nextBookingId("BK", session);
    const staff = String(gate.session?.username || "yard staff").slice(0, 80);
    await Booking.create([{
      bookingId: nextId, bookingRequestId: crypto.randomUUID(), riderId: rider.riderId, userId: rider._id,
      userName: rider.fullName, userPhone: rider.phone, userEmail: rider.email,
      bookingDate: now, bookingTime: now, vehicleId: vehicle.vehicleId,
      vehicleNumber: vehicle.registrationNumber, vehicleStickerCode: vehicle.stickerCode,
      chassisNumber: vehicle.chassisNumber, vehicleType: vehicle.vehicleType || "Electric Scooter",
      vehicleModel: vehicle.vehicleModel, batteryPercentage: vehicle.batteryPercentage,
      batteryType: vehicle.batteryType || "Chargeable", registrationType: vehicle.registrationType || "RTO",
      currentHub: previous.currentHub || previous.startHub, startHub: previous.startHub,
      pickupHubName: previous.pickupHubName, pickupCity: previous.pickupCity,
      rentalMode: quote.mode, rentalPaymentMode: schedule, rentalUnits: quote.units,
      rentalPlanId: quote.plan.id, rentalPlanName: quote.plan.name,
      batterySwapsIncluded: quote.plan.includedBatterySwaps, batterySwapsUnlimited: quote.plan.unlimitedBatterySwaps,
      batterySwapsUsed: swapsUsed, batterySwapUsageDay: swapDay,
      rentalServiceLevel: quote.plan.serviceLabel, dailyRate: quote.plan.rates.Daily,
      weeklyRate: quote.plan.rates.Weekly, monthlyRate: quote.plan.rates.Monthly,
      rentalStartDate: now, rentalEndDate: end, expectedReturnDate: end, actualRideStart: now,
      rideStatus: "In Ride", pickupOTPVerified: true, pickupOTPVerifiedAt: now,
      riderCustodyConfirmedAt: now, riderCustodyConfirmedBy: rider.riderId,
      rateApplied: quote.tax.taxableAmount, totalAmount: quote.tax.taxableAmount,
      gstAmount: quote.tax.gstAmount, cgstAmount: quote.tax.cgstAmount, sgstAmount: quote.tax.sgstAmount,
      paymentDue: quote.rentalTotal, pendingAmount: quote.rentalTotal, receivedAmount: 0, paymentStatus: "Pending",
      securityDeposit: deposit, securityDepositRequired: deposit, securityDepositHeld: deposit,
      securityDepositCarried: deposit, securityDepositCollected: 0, securityDepositAccepted: true,
      securityDepositShortfall: 0, securityDepositHoldReleased: false,
      depositOriginBookingId: previous.depositOriginBookingId || bookingId, renewedFromBookingId: bookingId,
      bookingSource: "Admin Panel", updatedBy: staff, firstRideFree: false,
    }], { session });
    previous.rideStatus = "Completed";
    previous.actualRideEnd = now;
    previous.completedAt = now;
    previous.planTransitionToBookingId = nextId;
    previous.planTransitionAt = now;
    previous.planTransitionBy = staff;
    previous.planTransitionReason = reason;
    previous.securityDepositHeld = 0;
    previous.securityDepositHoldReleased = true;
    previous.depositTransferredToBookingId = nextId;
    await previous.save({ session });
    const vehicleMove = await Vehicle.updateOne({ _id: vehicle._id, vehicleStatus: "In Ride", currentBookingId: bookingId },
      { $set: { currentBookingId: nextId } }, { session });
    const riderMove = await Rider.updateOne({ _id: rider._id, activeRide: true, currentBookingId: bookingId },
      { $set: { currentBookingId: nextId } }, { session });
    if (!vehicleMove.modifiedCount || !riderMove.modifiedCount) throw new Error("Assignment changed. Refresh and retry.");
    await session.commitTransaction(); await session.endSession(); session = null;
    void writeAudit({ actor: staff, action: "ACTIVE_RENTAL_PLAN_CHANGED", entity: "Booking", entityId: nextId,
      riderId: rider.riderId, bookingId: nextId, detail: `${bookingId} → ${nextId}; ${quote.plan.name}; ${reason}` });
    return NextResponse.json({ success: true, bookingId: nextId, vehicleId: vehicle.vehicleId,
      rentalAmount: quote.rentalTotal, gstAmount: quote.tax.gstAmount, carriedDeposit: deposit, rentalEndDate: end });
  } catch (error) {
    if (session) { try { await session.abortTransaction(); } catch {} await session.endSession(); }
    return NextResponse.json({ success: false, message: error instanceof Error ? error.message : "Could not change the plan." }, { status: 400 });
  }
}
