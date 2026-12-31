import crypto from "crypto";
import mongoose from "mongoose";
import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { getManagedRentalCatalog } from "@/lib/managedRentalCatalog";
import { renewalQuote } from "@/lib/rentalRenewal";
import { rentalEndAtStart } from "@/lib/rentalSchedule";
import { money } from "@/lib/gst";
import { MINIMUM_SECURITY_DEPOSIT, COMPANY_SECURITY_DEPOSIT } from "@/lib/rentalPlans";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import Booking from "@/models/Booking";
import Vehicle from "@/models/Vehicle";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite);
    if (gate.error) return gate.error;
    await connectDB();
    const body = await req.json();
    const bookingId = String(body.bookingId || "").trim().toUpperCase();
    const units = Number(body.units);
    if (!bookingId) return NextResponse.json({ success: false, message: "Booking ID is required." }, { status: 400 });

    session = await mongoose.startSession();
    session.startTransaction();
    const booking = await Booking.findOne({ bookingId, isDeleted: { $ne: true } }).session(session);
    if (!booking) throw new Error("Booking not found.");
    if (!staffCanAccessBooking(gate.session, booking)) {
      await session.abortTransaction();
      await session.endSession();
      session = null;
      return hubForbiddenResponse();
    }
    const originalMode = String(booking.rentalMode || "");
    const mode = String(body.mode || originalMode) as "Daily" | "Weekly" | "Monthly";
    if (booking.rideStatus !== "In Ride" || !["Daily", "Weekly", "Monthly"].includes(originalMode) || !["Daily", "Weekly", "Monthly"].includes(mode)) {
      throw new Error("Only an active daily, weekly, or monthly rental can be extended here.");
    }
    if (!Number.isSafeInteger(units) || units < 1) {
      throw new Error("Choose a positive whole number of days, weeks, or months.");
    }
    const paymentSchedule = ["UPFRONT", "DAILY", "PERIOD_END", "TERM_END"].includes(String(body.paymentSchedule))
      ? String(body.paymentSchedule) as "UPFRONT" | "DAILY" | "PERIOD_END" | "TERM_END"
      : String(booking.rentalPaymentMode || "PERIOD_END") as "UPFRONT" | "DAILY" | "PERIOD_END" | "TERM_END";
    const catalog = await getManagedRentalCatalog();
    const quote = renewalQuote(catalog, booking.rentalPlanId, mode, units, true);
    if (!quote) throw new Error("The current rental tier is unavailable in the managed price list. Ask an administrator to check the plan rates.");

    const now = new Date();
    const currentEnd = booking.rentalEndDate ? new Date(booking.rentalEndDate) : now;
    const startsAt = Number.isFinite(currentEnd.getTime()) && currentEnd > now ? currentEnd : now;
    const endsAt = rentalEndAtStart(startsAt, mode, undefined, undefined, units, Number.MAX_SAFE_INTEGER);
    if (!endsAt || !Number.isFinite(endsAt.getTime()) || endsAt.getUTCFullYear() > 9999 || endsAt <= startsAt) throw new Error("Could not calculate the extension end date.");

    const priorHeld = booking.securityDepositRefunded || booking.securityDepositHoldReleased
      ? 0
      : money(Math.max(
          Number(booking.securityDepositHeld || 0),
          Number(booking.securityDepositCarried || 0),
          Number(booking.securityDepositCollected || 0)
        ));
    const requestedDeposit = body.securityDeposit == null || body.securityDeposit === ""
      ? COMPANY_SECURITY_DEPOSIT
      : Number(body.securityDeposit);
    let depositRequired = priorHeld;
    if (priorHeld < MINIMUM_SECURITY_DEPOSIT) {
      if (!Number.isFinite(requestedDeposit) || requestedDeposit < MINIMUM_SECURITY_DEPOSIT || requestedDeposit > COMPANY_SECURITY_DEPOSIT) {
        throw new Error(`A new deposit is required after a refund. Choose ₹${MINIMUM_SECURITY_DEPOSIT}–₹${COMPANY_SECURITY_DEPOSIT}.`);
      }
      depositRequired = requestedDeposit;
    }
    const depositGapAdded = money(Math.max(0, depositRequired - priorHeld));
    const previousExtensions = (Array.isArray(booking.rentalExtensions) ? booking.rentalExtensions : []) as
      { units?: number; rentalAmount?: number; startsAt?: Date }[];
    const baseUnits = booking.rentalBaseAmount != null ? Number(booking.rentalBaseUnits || booking.rentalUnits || 1)
      : Math.max(1, Number(booking.rentalUnits || 1) - previousExtensions.reduce((sum, e) => sum + Number(e.units || 0), 0));
    const baseAmount = booking.rentalBaseAmount != null ? Number(booking.rentalBaseAmount)
      : money(Number(booking.rateApplied ?? booking.totalAmount ?? 0) + Number(booking.gstAmount || 0) -
          previousExtensions.reduce((sum, e) => sum + Number(e.rentalAmount || 0), 0));
    const baseEnd = booking.rentalBaseEndDate || previousExtensions[0]?.startsAt || currentEnd;

    const extensionId = `EXT-${crypto.randomUUID().toUpperCase()}`;
    const oldDue = money(booking.paymentDue);
    const oldPending = money(booking.pendingAmount);
    const nextDue = money(oldDue + quote.rentalTotal + depositGapAdded);
    const nextPending = money(oldPending + quote.rentalTotal + depositGapAdded);
    const oldTaxable = money(booking.rateApplied ?? booking.totalAmount);
    const nextTaxable = money(oldTaxable + quote.tax.taxableAmount);
    const oldGst = money(booking.gstAmount);
    const nextGst = money(oldGst + quote.tax.gstAmount);

    const vehicle = await Vehicle.findOne({ vehicleId: booking.vehicleId }).session(session);
    if (!vehicle || vehicle.vehicleStatus !== "In Ride" || String(vehicle.currentBookingId || "").toUpperCase() !== bookingId) {
      throw new Error("The booking’s scooter is no longer assigned to this active ride.");
    }

    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, rideStatus: "In Ride", rentalEndDate: booking.rentalEndDate },
      {
        $set: {
          rentalEndDate: endsAt,
          expectedReturnDate: endsAt,
          rentalUnits: booking.rentalBaseMode ? booking.rentalUnits : baseUnits,
          rentalBaseAmount: baseAmount,
          rentalBaseEndDate: baseEnd,
          rentalBaseUnits: baseUnits,
          securityDeposit: depositRequired,
          securityDepositRequired: depositRequired,
          securityDepositHeld: priorHeld,
          securityDepositShortfall: depositGapAdded,
          rateApplied: nextTaxable,
          totalAmount: nextTaxable,
          gstAmount: nextGst,
          cgstAmount: money(Number(booking.cgstAmount || 0) + quote.tax.cgstAmount),
          sgstAmount: money(Number(booking.sgstAmount || 0) + quote.tax.sgstAmount),
          paymentDue: nextDue,
          pendingAmount: nextPending,
          paymentStatus: nextPending > 0.009 ? "Partial" : "Paid",
        },
        $unset: { riderEndReminderSentAt: "", riderEndReminderClaimedAt: "" },
        $push: { rentalExtensions: {
          extensionId,
          mode,
          units,
          startsAt,
          endsAt,
          rentalAmount: quote.rentalTotal,
          taxableAmount: quote.tax.taxableAmount,
          gstAmount: quote.tax.gstAmount,
          paymentSchedule,
          depositRequired,
          depositGapAdded,
          createdAt: now,
          createdBy: String(gate.session?.username || "yard staff").slice(0, 80),
        } },
      },
      { new: true, session }
    );
    if (!updated) throw new Error("The booking changed while you were extending it. Refresh and retry.");
    await session.commitTransaction();
    await session.endSession();
    session = null;
    return NextResponse.json({ success: true, bookingId, extensionId, rentalAmount: quote.rentalTotal,
      pendingAmount: nextPending, depositRequired, depositGapAdded, rentalEndDate: endsAt,
      message: `Rental extended through ${endsAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}. Record any rent or deposit payment separately in Booking Management.` });
  } catch (error) {
    if (session) { try { await session.abortTransaction(); } catch {} await session.endSession(); }
    const message = error instanceof Error ? error.message : "Could not extend this rental.";
    return NextResponse.json({ success: false, message }, { status: message === "Booking not found." ? 404 : 400 });
  }
}
