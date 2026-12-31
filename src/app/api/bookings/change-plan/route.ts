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

// Keep one active booking while custody continues. Each new plan has its own
// timeline entry and rental receipt allocation on that booking.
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
    const requestId = String(body.changeRequestId || "");
    const extensionId = `EXT-${(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)
      ? requestId : crypto.randomUUID()).toUpperCase()}`;
    const existingChange = (previous.rentalExtensions || []).find((entry: any) => entry.extensionId === extensionId && entry.kind === "PLAN_CHANGE");
    if (existingChange) {
      await session.abortTransaction(); await session.endSession(); session = null;
      return NextResponse.json({ success: true, bookingId, extensionId, vehicleId: previous.vehicleId,
        rentalAmount: existingChange.rentalAmount, gstAmount: existingChange.gstAmount, rentalEndDate: existingChange.endsAt });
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
    const staff = String(gate.session?.username || "yard staff").slice(0, 80);
    const entries = Array.isArray(previous.rentalExtensions) ? previous.rentalExtensions : [];
    const closedEntries = (previous.toObject().rentalExtensions || []).map((entry: any) => ({
      ...entry, closedAt: entry.closedAt || now,
    }));
    const baseAmount = previous.rentalBaseAmount != null ? Number(previous.rentalBaseAmount)
      : money(Number(previous.rateApplied ?? previous.totalAmount ?? 0) + Number(previous.gstAmount || 0)
        - entries.reduce((sum: number, entry: { rentalAmount?: number }) => sum + Number(entry.rentalAmount || 0), 0));
    const taxable = money(Number(previous.rateApplied ?? previous.totalAmount ?? 0) + quote.tax.taxableAmount);
    const pending = money(Number(previous.pendingAmount || 0) + quote.rentalTotal);
    const updated = await Booking.findOneAndUpdate(
      { _id: previous._id, rideStatus: "In Ride", rentalEndDate: previous.rentalEndDate },
      { $set: {
        rentalBaseAmount: baseAmount,
        rentalBaseEndDate: previous.rentalBaseEndDate || entries[0]?.startsAt || previous.rentalEndDate,
        rentalBaseClosedAt: previous.rentalBaseClosedAt || now,
        rentalBasePlanId: previous.rentalBasePlanId || previous.rentalPlanId,
        rentalBasePlanName: previous.rentalBasePlanName || previous.rentalPlanName,
        rentalBaseMode: previous.rentalBaseMode || previous.rentalMode,
        rentalBaseUnits: previous.rentalBaseUnits || previous.rentalUnits || 1,
        rentalBasePaymentMode: previous.rentalBasePaymentMode || previous.rentalPaymentMode,
        rentalPlanId: quote.plan.id, rentalPlanName: quote.plan.name,
        rentalMode: quote.mode, rentalPaymentMode: schedule, rentalUnits: quote.units,
        rentalEndDate: end, expectedReturnDate: end,
        batterySwapsIncluded: quote.plan.includedBatterySwaps, batterySwapsUnlimited: quote.plan.unlimitedBatterySwaps,
        batterySwapsUsed: swapsUsed, batterySwapUsageDay: swapDay,
        rentalServiceLevel: quote.plan.serviceLabel, dailyRate: quote.plan.rates.Daily,
        weeklyRate: quote.plan.rates.Weekly, monthlyRate: quote.plan.rates.Monthly,
        rateApplied: taxable, totalAmount: taxable,
        gstAmount: money(Number(previous.gstAmount || 0) + quote.tax.gstAmount),
        cgstAmount: money(Number(previous.cgstAmount || 0) + quote.tax.cgstAmount),
        sgstAmount: money(Number(previous.sgstAmount || 0) + quote.tax.sgstAmount),
        paymentDue: money(Number(previous.paymentDue || 0) + quote.rentalTotal),
        pendingAmount: pending, paymentStatus: pending > 0.009 ? "Partial" : "Paid", updatedBy: staff,
        rentalExtensions: [...closedEntries, { extensionId, kind: "PLAN_CHANGE", planId: quote.plan.id,
        planName: quote.plan.name, previousPlanId: previous.rentalPlanId, reason,
        mode: quote.mode, units: quote.units, startsAt: now, endsAt: end,
        rentalAmount: quote.rentalTotal, taxableAmount: quote.tax.taxableAmount, gstAmount: quote.tax.gstAmount,
        paymentSchedule: schedule, depositRequired: deposit, depositGapAdded: 0, createdAt: now, createdBy: staff }],
      }, $unset: { riderEndReminderSentAt: "", riderEndReminderClaimedAt: "", rentalConfirmedThrough: "" } },
      { session, new: true }
    );
    if (!updated) throw new Error("The booking changed. Refresh and try again.");
    await session.commitTransaction(); await session.endSession(); session = null;
    void writeAudit({ actor: staff, action: "ACTIVE_RENTAL_PLAN_CHANGED", entity: "Booking", entityId: bookingId,
      riderId: rider.riderId, bookingId, detail: `${extensionId}; ${quote.plan.name}; ${reason}` });
    return NextResponse.json({ success: true, bookingId, extensionId, vehicleId: vehicle.vehicleId,
      rentalAmount: quote.rentalTotal, gstAmount: quote.tax.gstAmount, carriedDeposit: deposit, rentalEndDate: end });
  } catch (error) {
    if (session) { try { await session.abortTransaction(); } catch {} await session.endSession(); }
    const duplicate = typeof error === "object" && error !== null && "code" in error && error.code === 11000;
    return NextResponse.json({ success: false, message: duplicate
      ? "The booking changed or another active booking exists. Refresh the booking and check its plan timeline before retrying."
      : error instanceof Error ? error.message : "Could not change the plan." }, { status: 400 });
  }
}
