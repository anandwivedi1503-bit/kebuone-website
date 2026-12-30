import crypto from "crypto";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { money } from "@/lib/gst";
import { bookingBelongsToRiderFilter } from "@/lib/findBookingRider";
import { NOT_DELETED_FILTER } from "@/lib/notDeleted";
import { getVerifiedFirebaseUser, firebaseUserOwnsRider } from "@/lib/requestAuth";
import { getManagedRentalCatalog, resolveRentalPlans } from "@/lib/managedRentalCatalog";
import { renewalQuote, renewalUnavailableReason } from "@/lib/rentalRenewal";
import { getRenewableSecurityDeposit } from "@/lib/securityDepositPolicy";
import { COMPANY_SECURITY_DEPOSIT, MINIMUM_SECURITY_DEPOSIT } from "@/lib/rentalPlans";
import { generateSixDigitOtp, pickupOtpExpiry } from "@/lib/otp";
import { nextBookingId } from "@/lib/nextBookingId";
import { rentalEndAtStart } from "@/lib/rentalSchedule";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import Vehicle from "@/models/Vehicle";
import Refund from "@/models/Refund";
import Wallet from "@/models/Wallet";
import WalletTransaction from "@/models/WalletTransaction";

export const runtime = "nodejs";

async function ownedRider(req: Request) {
  const user = await getVerifiedFirebaseUser(req);
  if (!user) return null;
  const rider = await Rider.findOne({ $and: [NOT_DELETED_FILTER, { $or: [
    { firebaseUid: user.uid }, ...(user.phone ? [{ phone: user.phone }] : []),
  ] }] });
  return rider && firebaseUserOwnsRider(user, rider) ? rider : null;
}

function conflict(message: string) {
  return NextResponse.json({ success: false, message }, { status: 409 });
}

const depositRefundFilter = (bookingId: string) => ({ bookingId, $or: [
  { refundSource: "Security Deposit" }, { remarks: /security deposit/i },
] });

export async function GET(req: Request) {
  await connectDB();
  const rider = await ownedRider(req);
  if (!rider) return NextResponse.json({ success: false, message: "Sign in required." }, { status: 401 });
  const bookingId = String(new URL(req.url).searchParams.get("bookingId") || "").trim().toUpperCase();
  const previous = await Booking.findOne({ $and: [NOT_DELETED_FILTER, bookingBelongsToRiderFilter(rider), { bookingId }] });
  if (!previous) return conflict("Previous rental not found.");
  const reason = renewalUnavailableReason(previous);
  if (reason) return conflict(reason);
  const vehicle = await Vehicle.findOne({ vehicleId: previous.vehicleId, vehicleStatus: { $in: ["Available", "available"] }, currentBookingId: { $in: ["", null] } }).lean();
  if (!vehicle) return conflict("The previous scooter is no longer available at the yard.");
  const refunds = await Refund.find(depositRefundFilter(bookingId)).lean();
  if (refunds.some(r => !["PENDING", "REJECTED"].includes(r.refundStatus) || r.razorpayRefundId || r.razorpayRefunds?.length))
    return conflict("The previous deposit refund is already being processed or completed.");
  const catalog = await getManagedRentalCatalog();
  return NextResponse.json({ success: true, deposit: getRenewableSecurityDeposit(previous), vehicleId: previous.vehicleId,
    plans: resolveRentalPlans(catalog).map(p => ({ id: p.id, name: p.name, rates: p.rates })) });
}

export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;
  try {
    await connectDB();
    const rider = await ownedRider(req);
    if (!rider) return NextResponse.json({ success: false, message: "Sign in required." }, { status: 401 });
    const body = await req.json();
    const previousId = String(body.bookingId || "").trim().toUpperCase();
    const quote = renewalQuote(await getManagedRentalCatalog(), body.planId, body.mode, body.units);
    if (!previousId || !quote) return NextResponse.json({ success: false, message: "Choose a valid rental plan and duration." }, { status: 400 });
    session = await mongoose.startSession();
    session.startTransaction();
    const previous = await Booking.findOne({ $and: [NOT_DELETED_FILTER, bookingBelongsToRiderFilter(rider), { bookingId: previousId }] }).session(session);
    if (!previous) throw new Error("Previous rental not found.");
    const reason = renewalUnavailableReason(previous);
    if (reason) throw new Error(reason);
    const deposit = getRenewableSecurityDeposit(previous);
    const requestedDeposit = body.securityDeposit == null || body.securityDeposit === ""
      ? null
      : Number(body.securityDeposit);
    if (requestedDeposit !== null && (!Number.isFinite(requestedDeposit) || requestedDeposit < MINIMUM_SECURITY_DEPOSIT || requestedDeposit > COMPANY_SECURITY_DEPOSIT)) {
      throw new Error(`Choose a refundable deposit between ₹${MINIMUM_SECURITY_DEPOSIT} and ₹${COMPANY_SECURITY_DEPOSIT}.`);
    }
    // A non-refunded deposit carries forward as-is when it is already within
    // the allowed band. If it was refunded (or was below the minimum), the
    // rider must select and fund a fresh deposit in the allowed range.
    const carriedDeposit = deposit >= MINIMUM_SECURITY_DEPOSIT ? deposit : 0;
    // Existing deposits carry forward, but renewals still target the normal
    // company deposit. Any difference remains a separately tracked deposit due.
    const requiredDeposit = carriedDeposit > 0
      ? COMPANY_SECURITY_DEPOSIT
      : requestedDeposit ?? COMPANY_SECURITY_DEPOSIT;
    const depositShortfall = Math.max(0, Number((requiredDeposit - carriedDeposit).toFixed(2)));
    const depositAccepted = carriedDeposit >= MINIMUM_SECURITY_DEPOSIT;
    const bookingId = await nextBookingId("BK", session);
    const refunds = await Refund.find(depositRefundFilter(previousId)).session(session);
    if (refunds.some(r => ["PROCESSING", "REFUNDED"].includes(r.refundStatus) || r.razorpayRefundId || r.razorpayRefunds?.length || r.processedAt))
      throw new Error("The previous deposit refund is already being processed or completed.");
    for (const refund of refunds) {
      if (["PENDING", "APPROVED"].includes(refund.refundStatus)) {
        refund.refundStatus = "REJECTED";
        refund.remarks = `Deposit carried to ${bookingId}; no refund issued.`;
        refund.updatedBy = "Deposit carry-forward";
        await refund.save({ session });
      }
    }
    const vehicle = await Vehicle.findOneAndUpdate({ vehicleId: previous.vehicleId,
      vehicleStatus: { $in: ["Available", "available"] }, currentBookingId: { $in: ["", null] },
      assignedRider: { $in: ["", null] }, isActive: { $ne: false }, isDeleted: { $ne: true },
    }, { $set: { vehicleStatus: depositAccepted ? "Ready For Pickup" : "Booked", assignedRider: rider.riderId, currentRiderId: rider.riderId, currentBookingId: bookingId } }, { new: true, session });
    if (!vehicle) throw new Error("The previous scooter is no longer available at the yard.");
    const riderClaim = await Rider.updateOne({ _id: rider._id, activeRide: { $ne: true }, currentBookingId: { $in: ["", null] }, bookingEnabled: true },
      { $set: { currentBookingId: bookingId } }, { session });
    if (!riderClaim.modifiedCount) throw new Error("The rider already has a booking or cannot book.");
    const wallet = await Wallet.findOne({ riderId: rider.riderId, isDeleted: { $ne: true } }).session(session);
    if (!wallet) throw new Error("The deposit wallet record needs staff review.");
    if (previous.securityDepositHoldReleased) wallet.securityDepositHold = Number(wallet.securityDepositHold || 0) + deposit;
    else if (Number(wallet.securityDepositHold || 0) + 0.009 < deposit) throw new Error("The deposit hold needs staff review.");
    await wallet.save({ session });
    const now = new Date();
    const end = rentalEndAtStart(now, quote.mode, undefined, undefined, quote.units)!;
    const deferredPaymentMode = quote.mode === "Daily" ? "DAILY" : "PERIOD_END";
    const pickupOTP = depositAccepted ? generateSixDigitOtp() : "";
    const payable = money(quote.rentalTotal + (depositAccepted ? 0 : requiredDeposit));
    await Booking.create([{
      bookingId, bookingRequestId: crypto.randomUUID(), riderId: rider.riderId, userId: rider._id,
      userName: rider.fullName, userPhone: rider.phone, userEmail: rider.email,
      bookingDate: now, bookingTime: now, vehicleId: vehicle.vehicleId, vehicleNumber: vehicle.registrationNumber,
      vehicleStickerCode: previous.vehicleStickerCode, chassisNumber: vehicle.chassisNumber,
      vehicleType: vehicle.vehicleType || "Electric Scooter", vehicleModel: vehicle.vehicleModel,
      batteryPercentage: vehicle.batteryPercentage, batteryType: vehicle.batteryType || "Chargeable",
      registrationType: vehicle.registrationType || "RTO", currentHub: vehicle.currentHub,
      startHub: vehicle.currentHub, pickupHubName: vehicle.currentHub, pickupCity: previous.pickupCity,
      rentalMode: quote.mode, rentalPaymentMode: deferredPaymentMode, rentalUnits: quote.units,
      rentalPlanId: quote.plan.id, rentalPlanName: quote.plan.name,
      batterySwapsIncluded: quote.plan.includedBatterySwaps, batterySwapsUnlimited: quote.plan.unlimitedBatterySwaps,
      rentalServiceLevel: quote.plan.serviceLabel, dailyRate: quote.plan.rates.Daily,
      weeklyRate: quote.plan.rates.Weekly, monthlyRate: quote.plan.rates.Monthly,
      rentalStartDate: now, rentalEndDate: end, rateApplied: quote.tax.taxableAmount,
      totalAmount: quote.tax.taxableAmount, gstAmount: quote.tax.gstAmount, cgstAmount: quote.tax.cgstAmount,
      sgstAmount: quote.tax.sgstAmount, paymentDue: payable, pendingAmount: payable,
      receivedAmount: 0, paymentStatus: "Pending", rideStatus: depositAccepted ? "Ready For Pickup" : "Booked", firstRideFree: false,
      pickupOTP, pickupOTPExpiry: pickupOTP ? pickupOtpExpiry(now) : null, pickupOTPVerified: false,
      securityDeposit: requiredDeposit, securityDepositRequired: requiredDeposit, securityDepositHeld: carriedDeposit,
      securityDepositCollected: carriedDeposit, securityDepositCarried: carriedDeposit, securityDepositShortfall: depositShortfall,
      securityDepositAccepted: depositAccepted,
      depositOriginBookingId: previous.depositOriginBookingId || previousId, renewedFromBookingId: previousId,
      securityDepositHoldReleased: false,
    }], { session });
    previous.securityDepositHeld = 0;
    previous.securityDepositHoldReleased = true;
    previous.depositTransferredToBookingId = bookingId;
    previous.refundAmount = 0;
    await previous.save({ session });
    await WalletTransaction.create([{
      transactionId: `WTX-${crypto.randomUUID().replace(/-/g, "").slice(0, 24).toUpperCase()}`,
      riderId: rider.riderId, userId: rider._id, userName: rider.fullName, bookingId,
      amount: deposit, paymentMethod: "Wallet", transactionType: "Security Deposit Hold",
      balanceAfter: wallet.balance, status: "Success", remarks: `Existing deposit carried from ${previousId}; no new payment.`,
    }], { session });
    await session.commitTransaction();
    await session.endSession();
    session = null;
    return NextResponse.json({ success: true, bookingId, pickupOTP: pickupOTP || undefined,
      message: !depositAccepted
        ? `Renewal reserved. Collect the refundable deposit before pickup; rent is due at the selected period end.`
        : "Renewal reserved. The existing deposit is carried forward; rent is due at the selected period end." });
  } catch (error) {
    if (session) { try { await session.abortTransaction(); } catch {} await session.endSession(); }
    return conflict(error instanceof Error ? error.message : "Unable to renew this rental.");
  }
}
