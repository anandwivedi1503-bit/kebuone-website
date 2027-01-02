import crypto from "crypto";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { getManagedRentalCatalog } from "@/lib/managedRentalCatalog";
import { renewalQuote } from "@/lib/rentalRenewal";
import { gstBreakdownInclusive, money } from "@/lib/gst";
import { hubForbiddenResponse, staffCanAccessBooking } from "@/lib/staffHubScope";
import { writeAudit } from "@/lib/writeAudit";
import Booking from "@/models/Booking";
import Transaction from "@/models/Transaction";

export const runtime = "nodejs";
type PaymentInput = { amount: number; method: "Cash" | "UPI"; paidAt: Date };
function fail(message: string, status = 400) { return NextResponse.json({ success: false, message }, { status }); }
function parseIstDay(value: unknown, end = false) {
  const text = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T${end ? "23:59:59.999" : "00:00:00.000"}+05:30`);
  return Number.isFinite(date.getTime()) ? date : null;
}

export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite, ...API_DASHBOARDS.transactions);
    if (gate.error || !gate.session) return gate.error || fail("Staff sign-in required.", 401);
    const body = await req.json();
    const bookingId = String(body.bookingId || "").trim().toUpperCase();
    const extensionId = String(body.extensionId || "").trim().toUpperCase();
    const kind = String(body.kind || "");
    const planId = String(body.planId || "").trim().toLowerCase();
    const mode = String(body.mode || "") as "Daily" | "Weekly" | "Monthly";
    const units = Number(body.units);
    const startsAt = parseIstDay(body.startDate);
    const endsAt = parseIstDay(body.endDate, true);
    const reason = String(body.reason || "").trim().slice(0, 400);
    const paymentSchedule = String(body.paymentSchedule || "");
    const totalInput = Number(body.rentalAmount);
    if (!bookingId || !/^EXT-[A-F0-9-]{36}$/.test(extensionId) || !["EXTENSION", "PLAN_CHANGE"].includes(kind) ||
      !["Daily", "Weekly", "Monthly"].includes(mode) || !Number.isSafeInteger(units) || units < 1 || units > 300 ||
      !startsAt || !endsAt || endsAt <= startsAt || startsAt > new Date() ||
      !["UPFRONT", "DAILY", "PERIOD_END", "TERM_END"].includes(paymentSchedule) || reason.length < 5 ||
      body.paymentsReceived !== true || !Number.isFinite(totalInput) || totalInput < 1 || totalInput > 1_000_000) {
      return fail("Enter the booking, actual plan dates, duration, total rental, schedule and reason. Confirm the payment details were already received.");
    }
    const paymentsRaw = Array.isArray(body.payments) ? body.payments : [];
    if (paymentsRaw.length > 60) return fail("Enter up to 60 recorded payment entries per plan period.");
    const payments: PaymentInput[] = [];
    for (const entry of paymentsRaw) {
      const amount = money(entry?.amount);
      if (!amount) continue;
      const method = String(entry?.method || "");
      const paidAt = parseIstDay(entry?.paidAt);
      if (amount < 1 || !["Cash", "UPI"].includes(method) || !paidAt || paidAt > new Date()) {
        return fail("For each payment, enter the amount, Cash or UPI, and the actual payment date.");
      }
      payments.push({ amount, method: method as PaymentInput["method"], paidAt });
    }
    const rentalAmount = money(totalInput);
    const paidAmount = money(payments.reduce((sum, row) => sum + row.amount, 0));
    if (paidAmount > rentalAmount + 0.009) return fail("Recorded payments exceed this plan period’s total rental.");
    await connectDB();
    const quote = renewalQuote(await getManagedRentalCatalog(), planId, mode, units);
    if (!quote) return fail("Choose a current rental plan and valid duration.");

    session = await mongoose.startSession();
    session.startTransaction();
    const booking = await Booking.findOne({ bookingId, isDeleted: { $ne: true } }).session(session);
    if (!booking) throw new Error("Booking not found.");
    if (!staffCanAccessBooking(gate.session, booking)) {
      await session.abortTransaction(); await session.endSession(); session = null;
      return hubForbiddenResponse();
    }
    const existing = (booking.rentalExtensions || []).find((row: any) => row.extensionId === extensionId);
    if (existing) {
      await session.abortTransaction(); await session.endSession(); session = null;
      return NextResponse.json({ success: true, duplicate: true, bookingId, extensionId, rentalAmount: existing.rentalAmount });
    }
    const periods = (booking.rentalExtensions || []) as Array<{ startsAt?: Date; endsAt?: Date }>;
    if (periods.some(row => row.startsAt && row.endsAt && startsAt < new Date(row.endsAt) && endsAt > new Date(row.startsAt!))) {
      throw new Error("These dates overlap another recorded plan period. Check the timeline before adding this entry.");
    }
    const tax = gstBreakdownInclusive(rentalAmount);
    const staff = String(gate.session.username || "yard staff").slice(0, 80);
    const now = new Date();
    const record = {
      extensionId, kind, recordSource: "HISTORICAL", planId: quote.plan.id, planName: quote.plan.name,
      previousPlanId: String(booking.rentalPlanId || ""), reason, mode, units, startsAt, endsAt,
      rentalAmount, taxableAmount: tax.taxableAmount, gstAmount: tax.gstAmount,
      paymentSchedule, depositRequired: Number(booking.securityDepositHeld || booking.securityDepositCollected || 0),
      depositGapAdded: 0, createdAt: now, createdBy: staff,
    };
    const nextDue = money(Number(booking.paymentDue || 0) + rentalAmount);
    const nextPending = money(Number(booking.pendingAmount || 0) + rentalAmount - paidAmount);
    const nextReceived = money(Number(booking.receivedAmount || 0) + paidAmount);
    const update: Record<string, unknown> = {
      paymentDue: nextDue, pendingAmount: nextPending, receivedAmount: nextReceived,
      paymentStatus: nextPending > 0.009 ? "Partial" : "Paid",
      rateApplied: money(Number(booking.rateApplied || 0) + tax.taxableAmount),
      totalAmount: money(Number(booking.totalAmount || 0) + tax.taxableAmount),
      gstAmount: money(Number(booking.gstAmount || 0) + tax.gstAmount),
      cgstAmount: money(Number(booking.cgstAmount || 0) + tax.cgstAmount),
      sgstAmount: money(Number(booking.sgstAmount || 0) + tax.sgstAmount),
      rentalExtensions: [...(booking.rentalExtensions || []), record], updatedBy: staff,
    };
    // If this backfilled term is later than the current scheduled end, it is the
    // latest recorded term and should bring the live countdown forward too.
    const currentEnd = booking.rentalEndDate ? new Date(booking.rentalEndDate) : null;
    if (booking.rideStatus === "In Ride" && currentEnd && endsAt > currentEnd) {
      update.rentalEndDate = endsAt; update.expectedReturnDate = endsAt;
      if (kind === "PLAN_CHANGE") {
        update.rentalPlanId = quote.plan.id; update.rentalPlanName = quote.plan.name;
        update.rentalMode = mode; update.rentalUnits = units; update.rentalPaymentMode = paymentSchedule;
        update.batterySwapsIncluded = quote.plan.includedBatterySwaps;
        update.batterySwapsUnlimited = quote.plan.unlimitedBatterySwaps;
        update.rentalServiceLevel = quote.plan.serviceLabel;
      }
    }
    booking.set(update);
    await booking.save({ session });
    if (payments.length) {
      await Transaction.create(payments.map(payment => {
        const ratio = rentalAmount > 0 ? payment.amount / rentalAmount : 0;
        const gstAmount = money(tax.gstAmount * ratio);
        const cgstAmount = money(tax.cgstAmount * ratio);
        const sgstAmount = money(payment.amount * 0 + gstAmount - cgstAmount);
        return {
          transactionId: `HIST-${crypto.randomUUID().toUpperCase()}`,
          bookingId, userId: String(booking.userId || booking.userPhone || booking.riderId || "Rider"),
          userName: String(booking.userName || "Rider"), amount: payment.amount,
          rentalAmount: payment.amount, rentalExtensionAllocations: [{ extensionId, amount: payment.amount }],
          paymentAllocation: "RENT", gstAmount, cgstAmount, sgstAmount,
          paymentMethod: payment.method, transactionSource: "Admin Panel", transactionType: "Extension Payment",
          status: "Success", remarks: `Historical plan payment backfilled by ${staff}; original payment date ${payment.paidAt.toISOString()}; ${paymentSchedule} schedule.`,
          updatedBy: staff, collectedBy: staff, collectedAt: payment.paidAt, createdAt: payment.paidAt,
        };
      }), { session });
    }
    await session.commitTransaction(); await session.endSession(); session = null;
    void writeAudit({ actor: staff, action: "HISTORICAL_PLAN_PERIOD_RECORDED", entity: "Booking", entityId: bookingId,
      bookingId, riderId: String(booking.riderId || ""), detail: `${extensionId}; ${quote.plan.name}; ${startsAt.toISOString()} to ${endsAt.toISOString()}; ₹${rentalAmount}; paid ₹${paidAmount}` });
    return NextResponse.json({ success: true, bookingId, extensionId, rentalAmount, paidAmount,
      remainingRent: money(rentalAmount - paidAmount), rentalEndDate: update.rentalEndDate || booking.rentalEndDate,
      message: "Historical plan period and payment dates recorded." }, { status: 201 });
  } catch (error) {
    if (session) { try { await session.abortTransaction(); } catch {} await session.endSession(); }
    return fail(error instanceof Error ? error.message : "Could not record the historical plan period.");
  }
}
