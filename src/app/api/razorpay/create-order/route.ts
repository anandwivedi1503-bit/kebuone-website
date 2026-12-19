import { NextResponse } from "next/server";
import { isAdminAuthenticated, requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { resolveBookingActor } from "@/lib/bookingActor";
import { getRazorpayClient, getRazorpayConfig } from "@/lib/razorpay/config";
import { connectDB } from "@/lib/mongodb";
import {
  firebaseUserOwnsRider,
  getVerifiedFirebaseUser,
  riderPayUnauthorizedResponse,
} from "@/lib/requestAuth";
import Booking from "@/models/Booking";
import Rider from "@/models/Rider";
import {
  getBookingPayableAmount,
  getBookingRemainingAmount,
} from "@/lib/gst";
import { maybeSweepUnpaidBookings, runUnpaidBookingSweep } from "@/lib/jobs/releaseUnpaidBookings";
import { openDueRtoInstallment } from "@/lib/rtoInstallmentCycle";
import { isDeferredRental, isPeriodicRental, rentalPaymentSnapshot } from "@/lib/rentalPaymentSchedule";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { applyWalletBookingPayment } from "@/lib/applyWalletBookingPayment";
import { applyCapturedRazorpayPayment } from "@/lib/razorpay/applyCapturedPayment";
import {
  isUnpaidReserveTimedOut as isTimedOutUnpaidReserve,
  minRiderPaymentInr,
  validateRiderPaymentAmount,
} from "@/lib/bookingReserveTimeout";
import { isPickupOtpTestRider } from "@/lib/pickupPaymentRule";
import { normalizePayAmountInr, paiseToInr } from "@/lib/razorpay/moneyAmount";

function clean(value: unknown) {
  return String(value || "").trim();
}

function parseAmount(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Number(amount.toFixed(2)) : 0;
}

function getRazorpayErrorMessage(error: unknown) {
  if (
    typeof error === "object" &&
    error !== null &&
    "error" in error &&
    typeof (error as { error?: { description?: unknown } }).error
      ?.description === "string"
  ) {
    return (error as { error: { description: string } }).error.description;
  }

  return error instanceof Error ? error.message : "";
}

async function withTimeout<T>(promise: Promise<T>, ms = 6000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("RAZORPAY_LOOKUP_TIMEOUT")), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (!(await rateLimitAllowed(`razorpay-order:${clientIp(req)}`, 120, 10 * 60 * 1000))) {
      return NextResponse.json(
        { success: false, message: "Too many tries. Please wait a minute." },
        { status: 429 }
      );
    }
    const bookingMongoId = clean(body.bookingMongoId);
    const requestedAmount = parseAmount(body.amount);
    const wantsWallet =
      body.useWallet === true ||
      clean(body.paymentMethod).toLowerCase() === "wallet";

    if (!bookingMongoId) {
      return NextResponse.json(
        {
          success: false,
          message: "Booking ID is required.",
        },
        { status: 400 }
      );
    }

    await connectDB();
    await maybeSweepUnpaidBookings();

    const booking = await Booking.findById(bookingMongoId);

    if (!booking) {
      return NextResponse.json(
        {
          success: false,
          message: "Booking not found.",
        },
        { status: 404 }
      );
    }

    if (
      (booking.rideStatus === "Cancelled" &&
        String(booking.cancellationReason || "").toLowerCase() === "unpaid reservation expired") ||
      isTimedOutUnpaidReserve(booking.toObject())
    ) {
      await runUnpaidBookingSweep("expired-checkout").catch((error) => {
        console.error("EXPIRED CHECKOUT RELEASE ERROR:", error);
      });
      return NextResponse.json(
        {
          success: false,
          message: "This scooter hold expired after four minutes. Choose an available scooter to continue.",
        },
        { status: 410 }
      );
    }

    const rider = await Rider.findOne({
      riderId: booking.riderId,
      $or: [
        { isDeleted: false },
        { isDeleted: { $exists: false } },
      ],
    });

    if (!rider) {
      return NextResponse.json(
        {
          success: false,
          message: "Rider not found.",
        },
        { status: 404 }
      );
    }

    const hasAdminSession = await isAdminAuthenticated().catch(() => false);
    let adminCanWriteBookings = false;
    let adminAccessError: Response | null = null;
    if (hasAdminSession) {
      const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsWrite);
      adminCanWriteBookings = !gate.error;
      adminAccessError = gate.error;
    }

    const firebaseUser = adminCanWriteBookings
      ? null
      : await getVerifiedFirebaseUser(req, body.firebaseIdToken);
    const riderAuthenticated = firebaseUserOwnsRider(firebaseUser, {
      firebaseUid: rider.firebaseUid,
      phone: rider.phone,
      userPhone: booking.userPhone,
    });
    const actor = resolveBookingActor({
      hasAdminSession,
      adminCanWriteBookings,
      riderAuthenticated,
    });
    const isAdminRequest = actor.actor === "admin";

    if (actor.actor === null) {
      return actor.error === "forbidden"
        ? adminAccessError ?? riderPayUnauthorizedResponse()
        : riderPayUnauthorizedResponse();
    }

    if (!isAdminRequest) {
      if (firebaseUser?.uid && !rider.firebaseUid) {
        rider.firebaseUid = firebaseUser.uid;
        await rider.save();
      }
    }

    if (
      !isAdminRequest &&
      !(await rateLimitAllowed(`razorpay-order-rider:${rider.riderId}`, 30, 10 * 60 * 1000))
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Too many tries. Please wait a minute.",
        },
        { status: 429 }
      );
    }

    if (!rider.bookingEnabled) {
      return NextResponse.json(
        {
          success: false,
          message: "Booking is not enabled for this rider.",
        },
        { status: 403 }
      );
    }

    if (rider.status !== "Active") {
      return NextResponse.json(
        {
          success: false,
          message: "Rider account is not active.",
        },
        { status: 403 }
      );
    }

    if (
      !(booking.rideStatus === "Completed" && isPeriodicRental(booking)) && rider.currentBookingId &&
      rider.currentBookingId !== booking.bookingId
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Rider already has another active booking.",
        },
        { status: 400 }
      );
    }

    if (booking.paymentStatus === "Paid") {
      return NextResponse.json(
        {
          success: false,
          message: "Booking already paid.",
        },
        { status: 400 }
      );
    }

    if (booking.rideStatus === "Cancelled") {
      return NextResponse.json(
        {
          success: false,
          message: "Payment cannot be made for this booking.",
        },
        { status: 400 }
      );
    }

    const { isUnpaidReserveTimedOut, reserveExpiredMessage } = await import(
      "@/lib/bookingReserveTimeout"
    );
    if (isUnpaidReserveTimedOut(booking.toObject())) {
      return NextResponse.json(
        { success: false, message: reserveExpiredMessage() },
        { status: 410 }
      );
    }

    await openDueRtoInstallment(booking);

    const payableAmount = getBookingPayableAmount(booking);
    const remainingAmount = getBookingRemainingAmount(booking);

    if (remainingAmount <= 0) {
      return NextResponse.json(
        {
          success: false,
          message: "This booking has already been fully paid.",
        },
        { status: 400 }
      );
    }

    const bookingRecord = {
      ...booking.toObject(),
      userPhone: booking.userPhone || rider.phone,
    } as Record<string, unknown>;
    // Apply the server's payment floor to every client build. Legacy app builds
    // still request ₹1; raise that request to the configured pickup threshold
    // so the amount shown by Razorpay and the amount required for OTP agree.
    const pickupOtpTestMode = isPickupOtpTestRider(bookingRecord);
    const minimumPayment = minRiderPaymentInr(bookingRecord, {
      pickupOtpTestMode,
    }).min;
    const requestedCheckoutAmount = normalizePayAmountInr(
      requestedAmount || remainingAmount,
      remainingAmount
    );
    const capabilities = String(req.headers.get("x-evuddy-client-capabilities") || "")
      .split(",")
      .map((item) => item.trim());
    // New clients send the amount selected by the rider. Older app builds
    // without this capability still get the server's safe pickup minimum.
    const deferredRiderPayment = !isAdminRequest && isDeferredRental(bookingRecord);
    const scheduledAmount = deferredRiderPayment
      ? rentalPaymentSnapshot(bookingRecord).dueNow
      : 0;
    if (deferredRiderPayment && scheduledAmount <= 0.009) {
      return NextResponse.json(
        { success: false, message: "No rental payment is due yet. Pay when your selected daily or plan-period due date arrives." },
        { status: 400 }
      );
    }
    // Postpaid riders can pay only the installment currently due. The server
    // computes it from the saved plan and ride timeline; a client cannot
    // prepay an arbitrary amount or change the selected billing schedule.
    const amountInr = deferredRiderPayment
      ? Math.min(remainingAmount, scheduledAmount)
      : capabilities.includes("firstPaymentHalfRental")
        ? requestedCheckoutAmount
        : Math.max(minimumPayment, requestedCheckoutAmount);
    const amountPaise = Math.round(amountInr * 100);

    const payCheck = validateRiderPaymentAmount(bookingRecord, amountInr, {
      pickupOtpTestMode,
    });
    if (!payCheck.ok) {
      return NextResponse.json(
        { success: false, message: payCheck.message },
        { status: 400 }
      );
    }

    if (amountInr < 1 || amountInr > remainingAmount + 0.001) {
      return NextResponse.json(
        {
          success: false,
          message: `Enter a valid amount between INR ${payCheck.ok ? amountInr : 1} and INR ${remainingAmount.toFixed(2)}.`,
        },
        { status: 400 }
      );
    }

    if (
      booking.rentalMode === "Rent To Own" &&
      amountInr !== normalizePayAmountInr(remainingAmount, remainingAmount)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Rent to Own needs today’s full GST-included amount in one charge.",
        },
        { status: 400 }
      );
    }

    if (booking.riderId !== rider.riderId) {
      return NextResponse.json(
        {
          success: false,
          message: "Booking rider mismatch.",
        },
        { status: 400 }
      );
    }

    if (wantsWallet) {
      if (!isAdminRequest) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Wallet is for returned deposit hold only. Pay the fare in checkout or as cash at the yard.",
          },
          { status: 400 }
        );
      }

      const walletResult = await applyWalletBookingPayment({
        bookingMongoId,
        paidAmount: amountInr,
      });

      if (!walletResult.ok) {
        return NextResponse.json(
          { success: false, message: walletResult.message },
          { status: walletResult.status }
        );
      }

      const walletBooking = (walletResult.booking || {}) as {
        receivedAmount?: number;
        paymentDue?: number;
      };

      return NextResponse.json({
        success: true,
        paidWithWallet: true,
        payableAmount,
        remainingAmount: walletResult.pendingAmount,
        pendingAmount: walletResult.pendingAmount,
        receivedAmount: Number(walletBooking.receivedAmount || 0),
        paymentDue: Number(walletBooking.paymentDue || payableAmount),
        paymentStatus: walletResult.paymentStatus,
        pickupOTP: walletResult.pickupOTP,
        rideEndOTP: walletResult.ok ? walletResult.rideEndOTP : undefined,
        booking: walletResult.booking,
        data: walletResult.booking,
        message: walletResult.message,
      });
    }

    const loaded = getRazorpayConfig();
    if (!loaded.ok) {
      return NextResponse.json(
        { success: false, message: loaded.message },
        { status: 500 }
      );
    }
    const { keyId, checkoutImage, isLive } = loaded.config;

    const razorpay = getRazorpayClient();

    const amountPaiseForOrder = amountPaise;
    const existingOrderId = clean(booking.razorpayOrderId);
    if (existingOrderId) {
      try {
        const existing = (await withTimeout(
          razorpay.orders.fetch(existingOrderId) as Promise<{
            id?: string;
            status?: string;
            amount?: number;
            currency?: string;
          }>
        )) as {
          id?: string;
          status?: string;
          amount?: number;
          currency?: string;
        };
        const existingAmount = Number(existing.amount || 0);
        const status = String(existing.status || "");

        if (
          existingAmount === amountPaiseForOrder &&
          (status === "created" || status === "attempted")
        ) {
          return NextResponse.json({
            success: true,
            keyId,
            live: isLive,
            image: checkoutImage,
            name: "Evuddy",
            orderId: existing.id || existingOrderId,
            amount: existing.amount,
            currency: existing.currency || "INR",
            payableAmount,
            remainingAmount,
          });
        }

        if (existingAmount === amountPaiseForOrder) {
          const payments = (await withTimeout(
            razorpay.orders.fetchPayments(existingOrderId) as Promise<{
              items?: Array<{ id?: string; status?: string; amount?: number }>;
            }>
          )) as {
            items?: Array<{ id?: string; status?: string; amount?: number }>;
          };
          const captured = (payments.items || []).find((item) => item.status === "captured");
          if (captured?.id) {
            const paidAmount = Number(captured.amount || existing.amount || amountPaiseForOrder) / 100;
            const applied = await applyCapturedRazorpayPayment({
              bookingMongoId,
              razorpayOrderId: existingOrderId,
              razorpayPaymentId: String(captured.id),
              paidAmount,
            });
            if (!applied.ok) {
              return NextResponse.json(
                { success: false, message: applied.message },
                { status: applied.status }
              );
            }
            if (Number(applied.pendingAmount || 0) <= 0.009) {
              const walletBooking = (applied.booking || {}) as {
                receivedAmount?: number;
                paymentDue?: number;
              };
              return NextResponse.json({
                success: true,
                alreadyCaptured: true,
                payableAmount,
                remainingAmount: applied.pendingAmount,
                pendingAmount: applied.pendingAmount,
                receivedAmount: Number(walletBooking.receivedAmount || 0),
                paymentDue: Number(walletBooking.paymentDue || payableAmount),
                paymentStatus: applied.paymentStatus,
                pickupOTP: applied.pickupOTP,
                rideEndOTP: applied.rideEndOTP,
                booking: applied.booking,
                data: applied.booking,
                message: applied.message,
              });
            }
          }
        }

        if (status === "created" || status === "attempted") {
          try {
            const orders = razorpay.orders as typeof razorpay.orders & {
              cancel?: (id: string) => Promise<unknown>;
            };
            if (typeof orders.cancel === "function") {
              await withTimeout(orders.cancel(existingOrderId) as Promise<unknown>, 4000);
            }
          } catch (cancelError) {
            console.error("RAZORPAY CANCEL SUPERSEDED ORDER:", cancelError);
          }
        }
      } catch (existingOrderError) {
        console.error("RAZORPAY EXISTING ORDER LOOKUP:", existingOrderError);
      }
    }

    const order = await razorpay.orders.create({
      amount: amountPaiseForOrder,
      currency: "INR",
      payment_capture: true,
      receipt: String(`booking_${booking.bookingId}_${Date.now()}`).slice(
        0,
        40
      ),
      notes: {
        bookingMongoId,
        bookingId: booking.bookingId,
        vehicleId: booking.vehicleId || "",
        riderPhone: rider.phone || "",
        payableAmount: String(payableAmount),
        remainingAmount: String(remainingAmount),
      },
    });

    booking.razorpayOrderId = order.id;
    await booking.save();

    return NextResponse.json({
      success: true,
      keyId,
      live: isLive,
      image: checkoutImage,
      name: "Evuddy",
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      payableAmount,
      remainingAmount,
    });
  } catch (error: unknown) {
    console.error("RAZORPAY CREATE ORDER ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          getRazorpayErrorMessage(error) ||
          "Could not start checkout. Try again in a moment.",
      },
      { status: 500 }
    );
  }
}
