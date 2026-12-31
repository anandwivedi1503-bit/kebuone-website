import crypto from "crypto";
import mongoose from "mongoose";
import { isMongoTransactionUnsupported } from "@/lib/mongoTransaction";

import { validateRiderPaymentAmount } from "@/lib/bookingReserveTimeout";
import { CGST_RATE, SGST_RATE, getBookingRemainingAmount } from "@/lib/gst";
import { gstForRentalPayment, isPeriodicRental } from "@/lib/rentalPaymentSchedule";
import { writeAudit } from "@/lib/writeAudit";
import { notifyBookingPayment } from "@/lib/notify/bookingNotify";
import { findBookingRider, syncBookingRiderId } from "@/lib/findBookingRider";
import {
  bookingPaymentApplyFilter,
  isBookingStillPayable,
  nextPaymentProgress,
} from "@/lib/bookingPaymentProgress";
import { queueDepositRefundIfEligible } from "@/lib/queueDepositRefund";
import { settleSecurityDepositAfterPayment } from "@/lib/securityDepositPolicy";
import {
  gstOnRtoDailyPayment,
  isRentToOwnBooking,
  openDueRtoInstallment,
  rtoCycleAfterInstallment,
} from "@/lib/rtoInstallmentCycle";
import { retireOwnedRtoAssets } from "@/lib/rtoOwnership";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import Transaction from "@/models/Transaction";
import Vehicle from "@/models/Vehicle";
import Wallet from "@/models/Wallet";
import WalletTransaction from "@/models/WalletTransaction";

function generateCashTransactionId() {
  return `CASH-${crypto.randomUUID().toUpperCase()}`;
}

function generateWalletTransactionId() {
  return `WTX-${crypto.randomUUID().toUpperCase()}`;
}

async function rollback(session: mongoose.ClientSession | null) {
  if (!session) return;
  try {
    await session.abortTransaction();
  } catch {}
  await session.endSession();
}

export async function applyStaffBookingPayment(
  input: {
    bookingId: string;
    rentalExtensionId?: string;
    paidAmount: number;
    collectedBy: string;
    paymentChannel?: "Cash" | "UPI";
    bankReference?: string;
  allowUnreferencedUpi?: boolean;
  paymentAllocation?: "AUTO" | "DEPOSIT" | "RENT";
    notes?: string;
    cashHandoverPhotoUrl?: string;
    cashHandoverPhotoPublicId?: string;
    cashHandoverPhotoVersion?: number;
  },
  useTxn = true
) {
  const bookingId = String(input.bookingId || "").trim().toUpperCase();
  const paidAmount = Number(Number(input.paidAmount).toFixed(2));
  const collectedBy = String(input.collectedBy || "yard").trim().slice(0, 80) || "yard";
  const channel = input.paymentChannel || "Cash";
  const bankReference = String(input.bankReference || "").trim().toUpperCase();
  const allowUnreferencedUpi = channel === "UPI" && input.allowUnreferencedUpi === true;
  if (channel === "UPI" && !allowUnreferencedUpi && !/^[A-Z0-9]{8,40}$/.test(bankReference)) {
    return { ok: false as const, status: 400, message: "Enter the bank transaction reference, or confirm that the bank did not provide one." };
  }
  if (channel === "UPI" && bankReference && !/^[A-Z0-9]{8,40}$/.test(bankReference)) {
    return { ok: false as const, status: 400, message: "Bank reference must be 8–40 letters or digits." };
  }
  const notes = String(input.notes || "").trim().slice(0, 200);
  const cashHandoverPhotoUrl = String(input.cashHandoverPhotoUrl || "").trim();
  const cashHandoverPhotoPublicId = String(input.cashHandoverPhotoPublicId || "").trim();
  const cashHandoverPhotoVersion = Number(input.cashHandoverPhotoVersion || 0);
  let session: mongoose.ClientSession | null = null;

  if (!bookingId) {
    return { ok: false as const, status: 400, message: "Booking ID is required." };
  }
  if (!Number.isFinite(paidAmount) || paidAmount < 1) {
    return { ok: false as const, status: 400, message: "Payment amount must be at least ₹1." };
  }

  try {
    if (useTxn) {
      session = await mongoose.startSession();
      session.startTransaction();
    }

    const bookingQuery = Booking.findOne({
      bookingId,
      $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
    });
    const booking = session ? await bookingQuery.session(session) : await bookingQuery;

    if (!booking) {
      await rollback(session);
      return { ok: false as const, status: 404, message: "Booking not found." };
    }

    const extensionId = String(input.rentalExtensionId || "").trim().toUpperCase();
    if (extensionId) {
      const extension = (booking.rentalExtensions || []).find((item: { extensionId?: string }) => String(item.extensionId || "").toUpperCase() === extensionId);
      if (!extension || input.paymentAllocation !== "RENT") {
        await rollback(session);
        return { ok: false as const, status: 400, message: "Choose a valid extension and apply the payment to rent." };
      }
      const allocated = await Transaction.aggregate([
        { $match: { bookingId, status: "Success", isDeleted: { $ne: true } } },
        { $unwind: "$rentalExtensionAllocations" },
        { $match: { "rentalExtensionAllocations.extensionId": extensionId } },
        { $group: { _id: null, amount: { $sum: "$rentalExtensionAllocations.amount" } } },
      ]).session(session);
      const remaining = Number(extension.rentalAmount || 0) - Number(allocated[0]?.amount || 0);
      if (paidAmount > remaining + 0.009) {
        await rollback(session);
        return { ok: false as const, status: 400, message: "Payment exceeds the remaining extension rent." };
      }
    }

    const rider = await findBookingRider(booking, session);

    if (!rider) {
      await rollback(session);
      return { ok: false as const, status: 404, message: "Rider not found." };
    }
    syncBookingRiderId(booking, rider);

    if (String(booking.rideStatus || "") === "Cancelled") {
      await rollback(session);
      return { ok: false as const, status: 400, message: "This booking is no longer payable." };
    }

    await openDueRtoInstallment(booking);

    if (!isBookingStillPayable(booking)) {
      await rollback(session);
      return { ok: false as const, status: 400, message: "This booking has already been fully paid." };
    }

    const oldReceivedAmount = Number(booking.receivedAmount || 0);
    const remainingAmount = getBookingRemainingAmount(booking);

    if (paidAmount > remainingAmount) {
      await rollback(session);
      return {
        ok: false as const,
        status: 400,
        message: `Payment cannot exceed remaining ₹${remainingAmount.toFixed(2)}.`,
      };
    }

    const pickupPaymentBooking = {
      ...booking.toObject(),
      userPhone: booking.userPhone || rider.phone,
    };
    const payCheck = validateRiderPaymentAmount(
      pickupPaymentBooking as Record<string, unknown>,
      paidAmount,
      { allowAdminPartialDeposit: true, allowBelowDepositForRent: input.paymentAllocation === "RENT" }
    );
    if (!payCheck.ok) {
      await rollback(session);
      return { ok: false as const, status: 400, message: payCheck.message };
    }

    if (
      booking.rentalMode === "Rent To Own" &&
      Number(paidAmount.toFixed(2)) !== Number(remainingAmount.toFixed(2))
    ) {
      await rollback(session);
      return {
        ok: false as const,
        status: 400,
        message: "Rent to Own requires today’s full GST-included amount in one payment.",
      };
    }

    const newReceivedAmount = Number((oldReceivedAmount + paidAmount).toFixed(2));
    const depositSettlement = settleSecurityDepositAfterPayment(
      booking.toObject() as Record<string, unknown>,
      newReceivedAmount,
      { allowAdminPartialDeposit: true, paymentAmount: paidAmount, paymentAllocation: input.paymentAllocation || "AUTO" }
    );
    const pendingAmount = depositSettlement.pendingAmount;
    const settledBooking = {
      ...pickupPaymentBooking,
      paymentDue: depositSettlement.paymentDue,
      securityDepositHeld: depositSettlement.securityDepositHeld,
      securityDepositShortfall: depositSettlement.securityDepositShortfall,
      securityDepositAccepted: depositSettlement.securityDepositAccepted,
    };
    const progress = nextPaymentProgress(
      settledBooking,
      newReceivedAmount,
      pendingAmount
    );
    const { paymentStatus, pickupOTP } = progress;
    const transactionId = channel === "UPI"
      ? bankReference ? `UPI-${bankReference}` : `UPI-MANUAL-${crypto.randomUUID().toUpperCase()}`
      : generateCashTransactionId();
    const invoiceNumber = `INV-${new Date().getFullYear()}-${booking.bookingId}-${channel}-${transactionId.slice(-8)}`;
    const collectedAt = new Date();
    const taxOnPayment = isRentToOwnBooking(booking)
      ? gstOnRtoDailyPayment(paidAmount)
      : gstForRentalPayment(booking, oldReceivedAmount, paidAmount, input.paymentAllocation || "AUTO");

    const cashTxn = {
      transactionId,
      bookingId: booking.bookingId,
      userId: String(booking.userId || booking.userPhone || "Rider"),
      userName: booking.userName || "Rider",
      amount: paidAmount,
      securityDepositAmount: depositSettlement.depositPaymentAmount,
      rentalAmount: depositSettlement.rentalPaymentAmount,
      ...(extensionId ? { rentalExtensionAllocations: [{ extensionId, amount: depositSettlement.rentalPaymentAmount }] } : {}),
      paymentAllocation: input.paymentAllocation || "AUTO",
      gstAmount: taxOnPayment.gstAmount,
      cgstAmount: taxOnPayment.cgstAmount,
      sgstAmount: taxOnPayment.sgstAmount,
      cgstRate: CGST_RATE,
      sgstRate: SGST_RATE,
      paymentMethod: channel,
      cashHandoverPhotoUrl,
      cashHandoverPhotoPublicId,
      cashHandoverPhotoVersion,
      transactionSource: "Admin Panel",
      transactionType: extensionId ? "Extension Payment" : "Booking Payment",
      invoiceNumber,
      invoiceGenerated: true,
      status: "Success",
      remarks: (notes
        ? notes
        : booking.rentalMode === "Rent To Own"
          ? `RTO daily receipt · day ${Number(booking.rtoInstallmentsPaid || 0) + 1} · cash at yard by ${collectedBy}`
          : `Cash collected at yard by ${collectedBy}`
      ).concat(channel === "UPI" && allowUnreferencedUpi ? " · bank reference unavailable; staff confirmed receipt" : "").slice(0, 500),
      collectedBy,
      collectedAt,
      ...(channel === "Cash" ? { cashHandoverStatus: "DueToCompany" } : bankReference ? { gatewayResponseCode: bankReference } : {}),
      updatedBy: collectedBy,
    };
    if (session) {
      await Transaction.create([cashTxn], { session });
    } else {
      await Transaction.create(cashTxn);
    }

    const walletQuery = Wallet.findOne({
      riderId: rider.riderId,
      $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
    });
    const wallet = session ? await walletQuery.session(session) : await walletQuery;

    const priorDepositHeld = Number(booking.securityDepositHeld ?? booking.securityDepositCarried ?? 0);
    const additionalDepositHeld = Number((depositSettlement.securityDepositHeld - priorDepositHeld).toFixed(2));
    if (wallet && additionalDepositHeld > 0.009) {
      wallet.securityDepositHold = Number(wallet.securityDepositHold || 0) + additionalDepositHeld;
      await wallet.save(session ? { session } : {});
      const holdTxn = {
          transactionId: generateWalletTransactionId(),
          riderId: booking.riderId,
          userId: booking.userId,
          userName: booking.userName,
          amount: additionalDepositHeld,
          transactionType: "Security Deposit Hold",
          paymentMethod: channel,
          bookingId: booking.bookingId,
          balanceAfter: Number(wallet.balance || 0),
          remarks: `Additional security deposit held after ${channel} collection.`,
          status: "Success",
        };
      if (session) {
        await WalletTransaction.create([holdTxn], { session });
      } else {
        await WalletTransaction.create(holdTxn);
      }
    }

    const rtoPatch = rtoCycleAfterInstallment(booking, pendingAmount, newReceivedAmount);
    const ownershipDone = Boolean(rtoPatch.ownershipTransferred);

    const updatedBooking = await Booking.findOneAndUpdate(
      bookingPaymentApplyFilter(booking._id, oldReceivedAmount, paidAmount, booking.rideStatus === "Completed" && isPeriodicRental(booking)),
      {
        $set: {
          ...progress.bookingPatch,
          paymentDue: depositSettlement.paymentDue,
          securityDepositRequired: Number(booking.securityDepositRequired || booking.securityDeposit || 2500),
          securityDepositHeld: depositSettlement.securityDepositHeld,
          securityDepositCollected: Number(booking.securityDepositCarried || 0) > 0 ? Number(depositSettlement.securityDepositCollected || 0) : Math.max(Number(booking.securityDepositCollected || 0), depositSettlement.securityDepositHeld),
          securityDepositShortfall: depositSettlement.securityDepositShortfall,
          securityDepositAccepted: depositSettlement.securityDepositAccepted,
          paymentMode: channel,
          paymentDate: new Date(),
          paymentVerifiedAt: new Date(),
          invoiceNumber,
          invoiceGenerated: true,
          cashHandoverPhotoUrl,
          cashHandoverPhotoPublicId,
          cashHandoverPhotoVersion,
          ...rtoPatch,
        },
      },
      { new: true, ...(session ? { session } : {}) }
    );

    if (!updatedBooking) {
      await rollback(session);
      return { ok: false as const, status: 409, message: "Booking was already paid or updated." };
    }

    if (ownershipDone) {
      await retireOwnedRtoAssets(
        {
          bookingId: booking.bookingId,
          riderId: booking.riderId,
          vehicleId: booking.vehicleId,
          ownershipTransferred: true,
        },
        session
      );
    } else {
      if (progress.updateVehicle && progress.vehicleStatus) {
        const updatedVehicle = await Vehicle.findOneAndUpdate(
          {
            vehicleId: booking.vehicleId,
            $or: [
              { currentBookingId: "" },
              { currentBookingId: booking.bookingId },
              { currentBookingId: null },
            ],
          },
          {
            $set: {
              vehicleStatus: progress.vehicleStatus,
              currentBookingId: booking.bookingId,
              currentRiderId: booking.riderId,
              assignedRider: booking.riderId,
              lockStatus: progress.vehicleLockStatus,
            },
          },
          session ? { session } : {}
        );

        if (!updatedVehicle) {
          await rollback(session);
          return {
            ok: false as const,
            status: 409,
            message: "Vehicle has already been assigned to another booking.",
          };
        }
      }

      if (progress.updateRiderLock) {
        await Rider.findOneAndUpdate(
          { riderId: booking.riderId },
          {
            $set: {
              activeRide: false,
              currentBookingId: booking.bookingId,
            },
          },
          session ? { session } : {}
        );
      }
    }

    await queueDepositRefundIfEligible(updatedBooking, session);

    if (session) {
      await session.commitTransaction();
      await session.endSession();
      session = null;
    }

    const nextPending = Number(updatedBooking.pendingAmount || 0);
    const nextPaymentStatus = String(updatedBooking.paymentStatus || paymentStatus);
    const issuedPickupOtp =
      updatedBooking.pickupOTPVerified
        ? undefined
        : pickupOTP || String(updatedBooking.pickupOTP || "") || undefined;

    void writeAudit({
      actor: collectedBy,
      action: channel === "Cash" ? "CASH_PAYMENT" : "UPI_PAYMENT",
      entity: "Booking",
      entityId: booking.bookingId,
      riderId: booking.riderId,
      bookingId: booking.bookingId,
      detail: `INR ${paidAmount} · ${paymentStatus} · ${channel}`,
    });

    try {
      await notifyBookingPayment({
        bookingId: booking.bookingId,
        riderName: String(booking.userName || ""),
        riderPhone: String(booking.userPhone || rider.phone || ""),
        riderEmail: String(booking.userEmail || ""),
        amount: paidAmount,
        pendingAmount: nextPending,
        paymentStatus: nextPaymentStatus,
        pickupOTP: issuedPickupOtp,
        paymentMethod: channel,
        rideEndOTP: undefined,
        invoiceNumber,
        receiptDay: Number(updatedBooking.rtoInstallmentsPaid || 0) || undefined,
        rentalMode: String(updatedBooking.rentalMode || ""),
        gstAmount: taxOnPayment.gstAmount,
      });
    } catch (notifyError) {
      console.error("CASH PAYMENT NOTIFY ERROR:", notifyError);
    }

    return {
      ok: true as const,
      transactionId,
      paidAmount,
      invoiceNumber,
      collectedBy,
      collectedAt,
      receivedAmount: Number(updatedBooking.receivedAmount || 0),
      pendingAmount: nextPending,
      paymentStatus: nextPaymentStatus,
      cashHandoverStatus: channel === "Cash" ? "DueToCompany" as const : undefined,
      pickupOTP: issuedPickupOtp,
      message: channel === "UPI" ? "Bank payment recorded. Pickup eligibility has been updated." :
        isRentToOwnBooking(updatedBooking)
          ? `Rent to Own daily receipt recorded. Yard must handover this cash to the company.`
          : nextPaymentStatus === "Paid"
          ? "Cash received. Pending is ₹0. Yard must handover this cash to the company."
          : `Cash received. Remaining ₹${nextPending.toFixed(2)}. Yard must handover collected cash to the company.`,
    };
  } catch (error) {
    await rollback(session);
    if (useTxn && isMongoTransactionUnsupported(error)) {
      return {
        ok: false as const,
        status: 503,
        message:
          "Payments need a Mongo replica set. No money was taken. Enable replica set, then retry.",
      };
    }
    if (channel === "UPI" && !allowUnreferencedUpi && typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return { ok: false as const, status: 409, message: "This bank reference is already recorded. Check Transactions." };
    }
    console.error("STAFF BOOKING PAYMENT ERROR:", error);
    return { ok: false as const, status: 500, message: "Payment could not be recorded. Check Transactions before retrying." };
  }
}
