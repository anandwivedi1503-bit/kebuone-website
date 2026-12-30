import { validateRiderPaymentAmount } from "@/lib/bookingReserveTimeout";
import { CGST_RATE, SGST_RATE, getBookingRemainingAmount } from "@/lib/gst";
import { gstForRentalPayment, isDeferredRental, isPeriodicRental } from "@/lib/rentalPaymentSchedule";
import { appendBoundedText } from "@/lib/listQuery";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import Transaction from "@/models/Transaction";
import Vehicle from "@/models/Vehicle";
import Wallet from "@/models/Wallet";
import WalletTransaction from "@/models/WalletTransaction";
import { writeAudit } from "@/lib/writeAudit";
import { notifyBookingPayment } from "@/lib/notify/bookingNotify";
import {
  bookingPaymentApplyFilter,
  isBookingStillPayable,
  nextPaymentProgress,
} from "@/lib/bookingPaymentProgress";
import { queueDepositRefundIfEligible } from "@/lib/queueDepositRefund";
import { queueCancellationRefundIfPaid } from "@/lib/queueCancellationRefund";
import { settleSecurityDepositAfterPayment } from "@/lib/securityDepositPolicy";
import { pickupPaymentTopUp } from "@/lib/pickupPaymentRule";
import {
  gstOnRtoDailyPayment,
  isRentToOwnBooking,
  openDueRtoInstallment,
  rtoCycleAfterInstallment,
} from "@/lib/rtoInstallmentCycle";
import { findBookingRider, syncBookingRiderId } from "@/lib/findBookingRider";
import { retireOwnedRtoAssets } from "@/lib/rtoOwnership";
import { normalizeIndianPhone } from "@/lib/requestAuth";
import { nextSeqId } from "@/lib/nextSeqId";
import {
  isMongoReplicaRequiredError,
  MONEY_REPLICA_MESSAGE,
  runMongoTransaction,
} from "@/lib/mongoTransaction";

function razorpayIdVariants(value: string) {
  const id = String(value || "").trim();
  return Array.from(new Set([id, id.toUpperCase(), id.toLowerCase()].filter(Boolean)));
}

function isDuplicateKeyError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    Number((error as { code?: unknown }).code) === 11000
  );
}

function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) {
    return error.message.slice(0, 180);
  }
  return "Payment verification failed.";
}

async function findExistingRazorpayTransaction(razorpayPaymentId: string) {
  const ids = razorpayIdVariants(razorpayPaymentId);
  return Transaction.findOne({
    $or: [{ transactionId: { $in: ids } }, { razorpayPaymentId: { $in: ids } }],
  });
}

export type ApplyCapturedPaymentInput = {
  bookingMongoId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  paidAmount: number;
};

export type ApplyCapturedPaymentResult =
  | {
      ok: true;
      alreadyVerified: boolean;
      booking: Record<string, unknown> | null;
      paidAmount: number;
      pendingAmount: number;
      paymentStatus: string;
      pickupOTP?: string;
      rideEndOTP?: string;
      message: string;
    }
  | {
      ok: false;
      status: number;
      message: string;
    };

export async function applyCapturedRazorpayPayment(
  input: ApplyCapturedPaymentInput
): Promise<ApplyCapturedPaymentResult> {
  const { bookingMongoId, razorpayOrderId, razorpayPaymentId, paidAmount } = input;

  try {
    const booking = await Booking.findById(bookingMongoId);
    if (!booking) {
      return { ok: false, status: 404, message: "Booking not found." };
    }
    if (booking.razorpayOrderId && booking.razorpayOrderId !== razorpayOrderId) {
      const remainingOnBooking = getBookingRemainingAmount(booking);
      if (remainingOnBooking <= 0.009) {
        return { ok: false, status: 400, message: "Booking payment order mismatch." };
      }
      booking.razorpayOrderId = razorpayOrderId;
    }

    const rider = await findBookingRider(booking);
    if (!rider) {
      return { ok: false, status: 404, message: "Rider not found." };
    }
    syncBookingRiderId(booking, rider);

    const paymentIds = razorpayIdVariants(razorpayPaymentId);
    const alreadyOnBooking = paymentIds.includes(String(booking.razorpayPaymentId || ""));

    if (alreadyOnBooking) {
      return {
        ok: true,
        alreadyVerified: true,
        booking: booking.toObject(),
        paidAmount: Number(booking.receivedAmount || paidAmount),
        pendingAmount: Number(booking.pendingAmount || 0),
        paymentStatus: String(booking.paymentStatus || "Paid"),
        pickupOTP: String(booking.pickupOTP || "") || undefined,
        rideEndOTP: String(booking.rideEndOTP || "") || undefined,
        message: "Payment already verified.",
      };
    }

    const existingTransaction = await findExistingRazorpayTransaction(razorpayPaymentId);
    if (existingTransaction) {
      return {
        ok: true,
        alreadyVerified: true,
        booking: booking.toObject(),
        paidAmount: Number(existingTransaction.amount || paidAmount),
        pendingAmount: Number(booking.pendingAmount || 0),
        paymentStatus: String(booking.paymentStatus || "Paid"),
        pickupOTP: String(booking.pickupOTP || "") || undefined,
        rideEndOTP: String(booking.rideEndOTP || "") || undefined,
        message: "Payment already verified.",
      };
    }

    if (rider.currentBookingId) {
      const current = String(rider.currentBookingId).trim().toUpperCase();
      const thisBooking = String(booking.bookingId).trim().toUpperCase();
      if (current && thisBooking && current !== thisBooking) {
        return { ok: false, status: 400, message: "Rider already has another booking." };
      }
    }

    if (!rider.bookingEnabled) {
      return { ok: false, status: 403, message: "Booking is disabled for this rider." };
    }

    if (rider.status !== "Active") {
      return { ok: false, status: 403, message: "Rider account is not active." };
    }

    if (booking.rideStatus === "Cancelled") {
      const expiredUnpaidReserve =
        booking.cancelledBy === "System" &&
        String(booking.cancellationReason || "").toLowerCase() === "unpaid reservation expired";
      if (!expiredUnpaidReserve) {
        return { ok: false, status: 400, message: "This booking is no longer payable." };
      }

      const amountDueAtExpiry = getBookingRemainingAmount(booking);
      if (paidAmount < 1 || paidAmount > amountDueAtExpiry + 0.001) {
        return { ok: false, status: 400, message: "Captured payment does not match the expired booking balance." };
      }

      try {
        await runMongoTransaction(async (session) => {
          const expiredBooking = await Booking.findOne({
            _id: bookingMongoId,
            rideStatus: "Cancelled",
            cancelledBy: "System",
            cancellationReason: "Unpaid reservation expired",
            razorpayOrderId,
          }).session(session);
          if (!expiredBooking || Number(expiredBooking.receivedAmount || 0) > 0.009) {
            throw new Error("EXPIRED_BOOKING_PAYMENT_CONFLICT");
          }

          const refundOnlyTransaction = {
            transactionId: razorpayPaymentId,
            bookingId: expiredBooking.bookingId,
            userId: String(expiredBooking.userId || expiredBooking.userPhone || "Rider"),
            userName: expiredBooking.userName || "Rider",
            amount: paidAmount,
            gstAmount: 0,
            cgstAmount: 0,
            sgstAmount: 0,
            cgstRate: CGST_RATE,
            sgstRate: SGST_RATE,
            paymentMethod: "Razorpay",
            razorpayOrderId,
            razorpayPaymentId,
            transactionType: "Booking Payment",
            invoiceGenerated: false,
            refundStatus: "Pending",
            refundAmount: paidAmount,
            refundReason: "Late capture after expired unpaid scooter reservation",
            status: "Success",
            remarks: "Captured after the scooter hold expired; queued for full admin-approved refund.",
          };
          await Transaction.create([refundOnlyTransaction], { session });

          expiredBooking.receivedAmount = paidAmount;
          expiredBooking.pendingAmount = Math.max(0, amountDueAtExpiry - paidAmount);
          expiredBooking.paymentStatus = expiredBooking.pendingAmount > 0.009 ? "Partial" : "Paid";
          expiredBooking.paymentMode = "Razorpay";
          expiredBooking.paymentDate = new Date();
          expiredBooking.paymentVerifiedAt = new Date();
          await expiredBooking.save({ session });
          await queueCancellationRefundIfPaid(expiredBooking, session);
        });
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          return { ok: false, status: 409, message: "Payment is already being recorded. Refresh the booking status." };
        }
        console.error("LATE CAPTURE REFUND QUEUE:", error);
        return { ok: false, status: 503, message: "Payment was captured after the hold expired. Contact EVUDDY support; the scooter remains released." };
      }

      return {
        ok: false,
        status: 410,
        message: "Payment completed after the scooter hold expired. The scooter remains released and the captured amount is queued for refund approval.",
      };
    }

    await openDueRtoInstallment(booking);

    if (!isBookingStillPayable(booking)) {
      return { ok: false, status: 400, message: "This booking has already been fully paid." };
    }

    const oldReceivedAmount = Number(booking.receivedAmount || 0);
    const remainingAmount = getBookingRemainingAmount(booking);

    // The order was already accepted for this client. Record the captured
    // amount, including ₹1 from the app build already on phones.
    const payCheck = validateRiderPaymentAmount(
      booking.toObject() as Record<string, unknown>,
      paidAmount,
      { allowLegacyCapturedPayment: true }
    );
    if (!payCheck.ok) {
      return { ok: false, status: 400, message: payCheck.message };
    }

    if (paidAmount < 1 || paidAmount > remainingAmount + 0.001) {
      return {
        ok: false,
        status: 400,
        message: "Payment amount does not match booking balance.",
      };
    }

    if (
      booking.rentalMode === "Rent To Own" &&
      Number(paidAmount.toFixed(2)) !== Number(remainingAmount.toFixed(2))
    ) {
      return {
        ok: false,
        status: 400,
        message: "Rent to Own requires today’s full GST-included amount in one payment.",
      };
    }

    const newReceivedAmount = Number((oldReceivedAmount + paidAmount).toFixed(2));
    const pickupPaymentBooking = {
      ...booking.toObject(),
      userPhone: booking.userPhone || rider.phone,
    };
    const depositSettlement = settleSecurityDepositAfterPayment(
      pickupPaymentBooking as Record<string, unknown>,
      newReceivedAmount,
      { paymentAmount: paidAmount, paymentAllocation: "AUTO" }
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
    const { paymentStatus, rideStatus, pickupOTP } = progress;
    const invoiceNumber = `INV-${new Date().getFullYear()}-${booking.bookingId}-${paymentIds[0].slice(-8)}`;
    const taxOnPayment = isRentToOwnBooking(booking)
      ? gstOnRtoDailyPayment(paidAmount)
      : gstForRentalPayment(booking, oldReceivedAmount, paidAmount, "AUTO");

    // Atomic money ledger + booking balance (OTP-on-partial stays via nextPaymentProgress).
    let updatedBooking: typeof booking | null = null;
    try {
      updatedBooking = await runMongoTransaction(async (mongoSession) => {
        const sessionOpt = { session: mongoSession };
        try {
            const row = {
              transactionId: razorpayPaymentId,
              bookingId: booking.bookingId,
              userId: String(booking.userId || booking.userPhone || "Rider"),
              userName: booking.userName || "Rider",
              amount: paidAmount,
              securityDepositAmount: depositSettlement.depositPaymentAmount,
              rentalAmount: depositSettlement.rentalPaymentAmount,
              paymentAllocation: "AUTO",
              gstAmount: taxOnPayment.gstAmount,
              cgstAmount: taxOnPayment.cgstAmount,
              sgstAmount: taxOnPayment.sgstAmount,
              cgstRate: CGST_RATE,
              sgstRate: SGST_RATE,
              paymentMethod: "Razorpay",
              razorpayOrderId,
              razorpayPaymentId,
              transactionType: "Booking Payment",
              invoiceNumber,
              invoiceGenerated: true,
              status: "Success",
              remarks:
                booking.rentalMode === "Rent To Own"
                  ? `RTO daily receipt · day ${Number(booking.rtoInstallmentsPaid || 0) + 1}`
                  : "",
            };
            await Transaction.create([row], { session: mongoSession });
          } catch (error) {
            if (!isDuplicateKeyError(error)) throw error;
            const conflict = new Error("BOOKING_PAYMENT_CONFLICT");
            (conflict as Error & { code?: string }).code = "BOOKING_PAYMENT_CONFLICT";
            throw conflict;
          }

        const rtoPatch = rtoCycleAfterInstallment(booking, pendingAmount, newReceivedAmount);
        const ownershipDone = Boolean(rtoPatch.ownershipTransferred);

        const nextBooking = await Booking.findOneAndUpdate(
      bookingPaymentApplyFilter(bookingMongoId, oldReceivedAmount, paidAmount, booking.rideStatus === "Completed" && isPeriodicRental(booking)),
          {
            $set: {
              ...progress.bookingPatch,
              paymentDue: depositSettlement.paymentDue,
              securityDepositRequired: Number(booking.securityDepositRequired || booking.securityDeposit || 2500),
              securityDepositHeld: depositSettlement.securityDepositHeld,
              securityDepositCollected: Number(booking.securityDepositCarried || 0) > 0 ? Number(depositSettlement.securityDepositCollected || 0) : Math.max(Number(booking.securityDepositCollected || 0), depositSettlement.securityDepositHeld),
              securityDepositShortfall: depositSettlement.securityDepositShortfall,
              securityDepositAccepted: depositSettlement.securityDepositAccepted,
              paymentMode: "Razorpay",
              paymentDate: new Date(),
              paymentVerifiedAt: new Date(),
              invoiceNumber,
              invoiceGenerated: true,
              razorpayOrderId,
              razorpayPaymentId,
              remarks: appendBoundedText(
                booking.remarks,
                `Payment verified INR ${paidAmount} ${razorpayPaymentId}`,
                500
              ),
              ...rtoPatch,
            },
          },
          { new: true, ...sessionOpt }
        );

        if (!nextBooking) {
          const conflict = new Error("BOOKING_PAYMENT_CONFLICT");
          (conflict as Error & { code?: string }).code = "BOOKING_PAYMENT_CONFLICT";
          throw conflict;
        }

        if (ownershipDone) {
          await retireOwnedRtoAssets(
            {
              bookingId: booking.bookingId,
              riderId: booking.riderId,
              vehicleId: booking.vehicleId,
              ownershipTransferred: true,
            },
            mongoSession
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
              sessionOpt
            );
            if (!updatedVehicle) {
              const conflict = new Error("BOOKING_PAYMENT_CONFLICT");
              (conflict as Error & { code?: string }).code = "BOOKING_PAYMENT_CONFLICT";
              throw conflict;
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
              sessionOpt
            );
          }
        }

        return nextBooking as typeof booking;
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error &&
        "code" in error &&
        (error as { code?: string }).code === "BOOKING_PAYMENT_CONFLICT"
      ) {
        return {
          ok: false,
          status: 409,
          message:
            "This booking was updated by another payment. Do not charge again until Book EV refreshes.",
        };
      }
      if (isMongoReplicaRequiredError(error)) {
        return { ok: false, status: 503, message: MONEY_REPLICA_MESSAGE };
      }
      throw error;
    }

    if (!updatedBooking) {
      return {
        ok: false,
        status: 409,
        message:
          "This booking was updated by another payment. Do not charge again until Book EV refreshes.",
      };
    }

    try {
      let wallet = await Wallet.findOne({
        riderId: rider.riderId,
        $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
      });
      const walletPhone = normalizeIndianPhone(rider.phone);
      if (!wallet && /^[6-9]\d{9}$/.test(walletPhone)) {
        try {
          wallet = await Wallet.create({
            riderId: rider.riderId,
            userId: rider._id,
            userName: rider.fullName,
            phone: walletPhone,
            balance: 0,
            securityDepositHold: 0,
            freezeAmount: 0,
            totalRecharge: 0,
            totalSpent: 0,
            totalRefund: 0,
            status: rider.bookingEnabled ? "Active" : "Blocked",
            adminBlocked: false,
            isDeleted: false,
            updatedBy: "System",
          });
        } catch (walletError) {
          if (!isDuplicateKeyError(walletError)) {
            console.error("WALLET CREATE AFTER RAZORPAY CAPTURE:", walletError);
          }
          wallet = await Wallet.findOne({ riderId: rider.riderId });
        }
      }

      const previousHeld = Number(booking.securityDepositHeld ?? booking.securityDepositCarried ?? 0);
      const holdAmount = Number((depositSettlement.securityDepositHeld - previousHeld).toFixed(2));
      if (wallet && holdAmount > 0.009) {
        const held = await Wallet.findOneAndUpdate(
          { _id: wallet._id },
          { $inc: { securityDepositHold: holdAmount } },
          { new: true }
        );
        await WalletTransaction.create({
          transactionId: await nextSeqId("WTX", "walletTxnSequence", 10),
          riderId: booking.riderId,
          userId: rider._id,
          userName: booking.userName,
          amount: holdAmount,
          transactionType: "Security Deposit Hold",
          paymentMethod: "Razorpay",
          bookingId: booking.bookingId,
          razorpayOrderId,
          razorpayPaymentId,
          balanceAfter: Number(held?.balance || wallet.balance || 0),
          remarks: "Security deposit held for bike booking.",
          status: "Success",
        });
      }
    } catch (error) {
      console.error("WALLET UPDATE AFTER RAZORPAY CAPTURE:", error);
    }

    try {
      await queueDepositRefundIfEligible(updatedBooking);
    } catch (error) {
      console.error("DEPOSIT REFUND QUEUE AFTER RAZORPAY CAPTURE:", error);
    }

    const nextPending = Number(updatedBooking.pendingAmount || 0);
    const nextPaymentStatus = String(updatedBooking.paymentStatus || paymentStatus);
    const nextRideStatus = String(updatedBooking.rideStatus || rideStatus);
    const isRto = String(updatedBooking.rentalMode || "") === "Rent To Own";

    const issuedPickupOtp = updatedBooking.pickupOTPVerified
      ? undefined
      : pickupOTP || String(updatedBooking.pickupOTP || "") || undefined;
    const pickupOtpReady = Boolean(
      issuedPickupOtp || updatedBooking.pickupOTPVerified
    );
    const pickupTopUp = pickupPaymentTopUp({
      ...updatedBooking.toObject(),
      userPhone: updatedBooking.userPhone || rider.phone,
    });

    void writeAudit({
      actor: "System",
      action: "RAZORPAY_CAPTURED",
      entity: "Booking",
      entityId: booking.bookingId,
      riderId: booking.riderId,
      bookingId: booking.bookingId,
      detail: `INR ${paidAmount} · ${paymentStatus} · ${razorpayPaymentId}`,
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
        paymentMethod: "Razorpay",
        rideEndOTP: undefined,
        invoiceNumber,
        receiptDay: Number(updatedBooking.rtoInstallmentsPaid || 0) || undefined,
        rentalMode: String(updatedBooking.rentalMode || ""),
        gstAmount: taxOnPayment.gstAmount,
      });
    } catch (notifyError) {
      console.error("BOOKING PAYMENT NOTIFY ERROR:", notifyError);
    }

    return {
      ok: true,
      alreadyVerified: Boolean(existingTransaction),
      booking: updatedBooking.toObject(),
      paidAmount,
      pendingAmount: nextPending,
      paymentStatus: nextPaymentStatus,
      pickupOTP: issuedPickupOtp,
      rideEndOTP: undefined,
      message:
        isRto && Boolean(updatedBooking.ownershipTransferred)
          ? "Final daily payment received. This scooter is now yours. Thank you for riding with EVUDDY."
          : isRto
          ? "Daily Rent to Own received. Pickup OTP is ready if you have not collected yet. Tomorrow’s GST-included Rent to Own fare opens when due. Keep the scooter."
          : nextRideStatus === "In Ride"
          ? nextPending <= 0.009
            ? "Remaining is ₹0. Return to the yard and swipe Ride end on Book EV to generate the ride-end OTP."
            : `Payment verified. Remaining ₹${nextPending.toFixed(2)} must be paid before ride-end OTP is issued.`
          : nextRideStatus === "Completed"
          ? "Payment complete. Thank you for riding with EVUDDY."
          : pickupOtpReady
          ? nextPaymentStatus === "Paid"
            ? "Payment verified. Pickup OTP is ready."
            : "Partial payment verified. Pickup OTP is ready. The remaining balance can be paid during the ride and must be ₹0 before ride-end OTP."
          : `Payment verified. Pay at least ₹${pickupTopUp.toFixed(2)} more to get pickup OTP. The rest can be paid during the ride.`,
    };
  } catch (error) {
    console.error("APPLY CAPTURED PAYMENT ERROR:", error);
    const { notifyOpsAlert } = await import("@/lib/notify/opsAlert");
    void notifyOpsAlert(
      "Payment apply failed",
      `${razorpayPaymentId || "payment"} — ${errorMessage(error)}`
    );
    return { ok: false, status: 500, message: errorMessage(error) };
  }
}
