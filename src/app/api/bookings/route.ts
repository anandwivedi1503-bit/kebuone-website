import Rider from "@/models/Rider";
import Vehicle from "@/models/Vehicle";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { isAdminAuthenticated, requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { resolveBookingActor } from "@/lib/bookingActor";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/mongodb";
import Booking from "@/models/Booking";
import ReferralRewardLedger from "@/models/ReferralRewardLedger";
import Wallet from "@/models/Wallet";
import Transaction from "@/models/Transaction";
import {
  firebaseUserOwnsRider,
  firebasePhoneMatches,
  getVerifiedFirebaseUser,
  normalizeIndianPhone,
} from "@/lib/requestAuth";
import { ensureRiderWallet } from "@/lib/ensureRiderWallet";
import { gstBreakdownInclusive, money } from "@/lib/gst";
import {
  COMPANY_SECURITY_DEPOSIT,
  MINIMUM_SECURITY_DEPOSIT,
  rtoContractDays,
  rtoDailyRate,
  rtoInstallment,
  rtoTenureMonths,
  type RentalTierDuration,
} from "@/lib/rentalPlans";
import { getManagedRentalCatalog, resolveRentalPlans } from "@/lib/managedRentalCatalog";
import { rtoDailyPayable } from "@/lib/rtoInstallmentCycle";
import { publicApiError } from "@/lib/publicError";
import { applyCreatedCursor, applyOpsListFilters, listResponseFromPage, parseListQuery, redactBookingOtps, withNextCursor } from "@/lib/listQuery";
import { applyHubScope, resolveHubScope } from "@/lib/staffHubScope";
import { REVENUE_TRANSACTION_TYPES } from "@/lib/opsRevenue";
import { BOOKING_DESK_FILTER, REAL_OPS_BOOKING_FILTER } from "@/lib/realOpsBookings";
import { writeAudit } from "@/lib/writeAudit";
import { nextBookingId } from "@/lib/nextBookingId";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { maybeSweepUnpaidBookings } from "@/lib/jobs/releaseUnpaidBookings";
import { getVehicleStickerCode } from "@/lib/vehicleStickerCode";
import { riderQualifiesForFirstRideFree } from "@/lib/firstRide";
import { rentalUnitLimit } from "@/lib/rentalSchedule";
import { batterySwapDayKey } from "@/lib/batterySwapEntitlement";
import { RENTAL_PAYMENT_MODES, rentalPaymentMode, rentalPaymentSnapshot } from "@/lib/rentalPaymentSchedule";
import { cancelUnpaidPrePaymentReserveInSession } from "@/lib/cancelUnpaidPrePaymentReserve";
import {
  hasCashAtYardRequest,
  isUnpaidPrePaymentReserve,
} from "@/lib/unpaidPrePaymentReserve";
import {
  hasPickupPaymentMinimum,
  isPickupOtpTestRider,
  pickupPaymentTopUp,
} from "@/lib/pickupPaymentRule";


const nameRegex = /^[A-Za-z][A-Za-z\s'.-]{2,79}$/;
const phoneRegex = /^[6-9]\d{9}$/;
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const idRegex = /^[A-Za-z0-9_-]{3,60}$/;
const rtoRelations = [
  "Spouse",
  "Father",
  "Mother",
  "Son",
  "Daughter",
  "Brother",
  "Sister",
  "Other",
];

const rentalModes = [
  "Hourly",
  "Daily",
  "Weekly",
  "Monthly",
  "Rent To Own",
];
 function clean(value: unknown) {
  return String(value || "").trim();
}

function bookingClientPayload(booking: {
  _id?: unknown;
  bookingId?: string;
  paymentDue?: number;
  pendingAmount?: number;
  receivedAmount?: number;
  paymentStatus?: string;
  vehicleId?: string;
  vehicleStickerCode?: string;
  chassisNumber?: string;
  vehicleModel?: string;
  rtoCertificateNumber?: string;
  pickupOTP?: string;
  rentalMode?: string;
  rentalPaymentMode?: string;
  rentalConfirmedThrough?: Date | string | null;
  rentalPlanId?: string;
  rentalUnits?: number;
  rateApplied?: number;
  totalAmount?: number;
  gstAmount?: number;
  firstRideFree?: boolean;
  referralRewardDaysApplied?: number;
  referralRentalDiscountAmount?: number;
  securityDeposit?: number;
  securityDepositRequired?: number;
  securityDepositHeld?: number;
  securityDepositCollected?: number;
  securityDepositCarried?: number;
  securityDepositPending?: number;
  securityDepositAccepted?: boolean;
  securityDepositShortfall?: number;
  rideStatus?: string;
  pickupOTPVerified?: boolean;
  handoverIdentityVerifiedAt?: Date | string;
  handoverIdentityVerifiedBy?: string;
  riderCustodyConfirmedAt?: Date | string;
  riderCustodyConfirmedBy?: string;
  actualRideStart?: Date | string;
  actualRideEnd?: Date | string;
  batteryStartSnapshot?: Record<string, unknown>;
  batteryEndSnapshot?: Record<string, unknown>;
  batteryDropPercentagePoints?: number | null;
  batteryRapidDropAlerts?: Record<string, unknown>[];
  batterySwapsUsed?: number;
  batterySwapsIncluded?: number;
  batterySwapsUnlimited?: boolean;
  batterySwapUsageDay?: string;
  userPhone?: string;
}) {
  return {
    _id: booking._id,
    bookingId: booking.bookingId,
    paymentDue: booking.paymentDue,
    pendingAmount: booking.pendingAmount,
    receivedAmount: booking.receivedAmount,
    paymentStatus: booking.paymentStatus,
    vehicleId: booking.vehicleId,
    vehicleStickerCode: getVehicleStickerCode(booking),
    vehicleModel: booking.vehicleModel,
    rtoCertificateNumber: booking.rtoCertificateNumber,
    pickupOTP: booking.pickupOTP,
    rentalMode: booking.rentalMode,
    rentalPaymentMode: booking.rentalPaymentMode || "UPFRONT",
    rentalPayment: rentalPaymentSnapshot(booking),
    rentalPlanId: booking.rentalPlanId,
    rentalUnits: booking.rentalUnits,
    rateApplied: booking.rateApplied,
    totalAmount: booking.totalAmount,
    gstAmount: booking.gstAmount,
    firstRideFree: booking.firstRideFree,
    referralRewardDaysApplied: booking.referralRewardDaysApplied || 0,
    referralRentalDiscountAmount: booking.referralRentalDiscountAmount || 0,
    securityDeposit: booking.securityDeposit,
    securityDepositRequired: booking.securityDepositRequired,
    securityDepositHeld: booking.securityDepositHeld,
    securityDepositCollected: booking.securityDepositCollected,
    securityDepositAccepted: booking.securityDepositAccepted === true || Math.max(
      Number(booking.securityDepositHeld || 0), Number(booking.securityDepositCarried || 0), Number(booking.securityDepositCollected || 0)
    ) + 0.009 >= Math.min(Number(booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT), MINIMUM_SECURITY_DEPOSIT),
    securityDepositShortfall: Math.max(Number(booking.securityDepositShortfall || 0), Math.max(
      0,
      Number(booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT) -
        Math.max(Number(booking.securityDepositHeld || 0), Number(booking.securityDepositCarried || 0), Number(booking.securityDepositCollected || 0))
    )),
    securityDepositPending: Math.max(
      0,
      Math.min(Number(booking.securityDepositRequired ?? booking.securityDeposit ?? COMPANY_SECURITY_DEPOSIT), MINIMUM_SECURITY_DEPOSIT) -
        Math.max(Number(booking.securityDepositHeld || 0), Number(booking.securityDepositCarried || 0), Number(booking.securityDepositCollected || 0))
    ),
    rideStatus: booking.rideStatus,
    pickupOTPVerified: booking.pickupOTPVerified,
    handoverIdentityVerifiedAt: booking.handoverIdentityVerifiedAt,
    handoverIdentityVerifiedBy: booking.handoverIdentityVerifiedBy,
    riderCustodyConfirmedAt: booking.riderCustodyConfirmedAt,
    riderCustodyConfirmedBy: booking.riderCustodyConfirmedBy,
    actualRideStart: booking.actualRideStart,
    actualRideEnd: booking.actualRideEnd,
    batteryStartSnapshot: booking.batteryStartSnapshot,
    batteryEndSnapshot: booking.batteryEndSnapshot,
    batteryDropPercentagePoints: booking.batteryDropPercentagePoints,
    batteryRapidDropAlerts: booking.batteryRapidDropAlerts,
    batterySwapsUsed: booking.batterySwapUsageDay === batterySwapDayKey()
      ? booking.batterySwapsUsed
      : 0,
    batterySwapUsageDay: booking.batterySwapUsageDay || "",
    batterySwapsIncluded: ({ lite: 2, plus: 3, pro: 4 } as Record<string, number>)[String(booking.rentalPlanId || "").trim().toLowerCase()]
      ?? booking.batterySwapsIncluded,
    batterySwapsUnlimited: false,
    pickupOtpTestMode: isPickupOtpTestRider({ userPhone: booking.userPhone }),
  };
}

const NOT_DELETED_FILTER = {
  isDeleted: { $ne: true },
};

async function findActiveRider(
  filters: Record<string, unknown>[],
  session: mongoose.ClientSession
) {
  for (const filter of filters) {
    const rider = await Rider.findOne(
      {
        ...filter,
        ...NOT_DELETED_FILTER,
      },
      null,
      { session }
    );

    if (rider) {
      return rider;
    }
  }

  return null;
}



export async function GET(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.bookingsRead);
    if (gate.error) return gate.error;
    await connectDB();
    await maybeSweepUnpaidBookings();

    const parsed = parseListQuery(req);
    const { page, limit, skip, cursor, q, rideStatus, paymentStatus, rentalMode } = parsed;
    const filter: Record<string, unknown> = {
      ...NOT_DELETED_FILTER,
      ...BOOKING_DESK_FILTER,
    };
    if (rideStatus) filter.rideStatus = rideStatus;
    if (paymentStatus) filter.paymentStatus = paymentStatus;
    if (rentalMode) filter.rentalMode = rentalMode;
    applyOpsListFilters(filter, parsed, {
      hub: ["currentHub", "startHub"],
      city: "pickupCity",
    });
    applyHubScope(filter, await resolveHubScope(gate.session), ["currentHub", "startHub"]);
    const summaryFilter: Record<string, unknown> = {
      ...filter,
      ...(Array.isArray(filter.$and) ? { $and: [...filter.$and] } : {}),
    };
    delete summaryFilter.rideStatus;
    delete summaryFilter.paymentStatus;
    delete summaryFilter.rentalMode;
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const and = (filter.$and as unknown[]) || [];
      if (filter.$or) and.unshift({ $or: filter.$or });
      and.push({
          $or: [
            { bookingId: new RegExp(escaped, "i") },
            { userName: new RegExp(escaped, "i") },
            { userPhone: new RegExp(escaped, "i") },
            { vehicleId: new RegExp(escaped, "i") },
          ],
      });
      filter.$and = and;
      delete filter.$or;
    }

    applyCreatedCursor(filter, cursor);

    const summaryBookingIds = await Booking.distinct("bookingId", summaryFilter);

    const now = new Date();
    const indiaNow = new Date(now.getTime() + 330 * 60 * 1000);
    const todayStartUtc = new Date(
      Date.UTC(indiaNow.getUTCFullYear(), indiaNow.getUTCMonth(), indiaNow.getUTCDate()) -
        330 * 60 * 1000
    );
    const [bookings, summaryRows, revenueRows] = await Promise.all([
      Booking.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(cursor ? 0 : skip)
        .limit(limit + 1)
        .lean(),
      cursor ? Promise.resolve([]) : Booking.aggregate([
        { $match: summaryFilter },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            active: {
              $sum: {
                $cond: [
                  { $in: ["$rideStatus", ["Booked", "Reserved", "Payment Pending", "Ready For Pickup", "In Ride"]] },
                  1,
                  0,
                ],
              },
            },
            completed: { $sum: { $cond: [{ $eq: ["$rideStatus", "Completed"] }, 1, 0] } },
            cancelled: { $sum: { $cond: [{ $eq: ["$rideStatus", "Cancelled"] }, 1, 0] } },
            today: { $sum: { $cond: [{ $gte: ["$createdAt", todayStartUtc] }, 1, 0] } },
            readyForPickup: { $sum: { $cond: [{ $eq: ["$rideStatus", "Ready For Pickup"] }, 1, 0] } },
            pendingPayments: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Pending"] }, 1, 0] } },
            partialPayments: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Partial"] }, 1, 0] } },
          },
        },
      ]),
      cursor ? Promise.resolve([]) : Transaction.aggregate([
        {
          $match: {
            ...NOT_DELETED_FILTER,
            bookingId: { $in: summaryBookingIds },
            status: "Success",
            transactionType: { $in: [...REVENUE_TRANSACTION_TYPES] },
          },
        },
        { $group: { _id: null, revenue: { $sum: { $ifNull: ["$amount", 0] } } } },
      ]).option({ maxTimeMS: 8000 }),
    ]);
    const summary = summaryRows[0] || {};
    const revenue = Number(revenueRows[0]?.revenue || 0);

    const riderIds = Array.from(
      new Set(
        bookings
          .map((booking) => String(booking.riderId || "").trim())
          .filter(Boolean)
      )
    );
    const riderPhones = riderIds.length
      ? await Rider.find({
          $and: [NOT_DELETED_FILTER, { riderId: { $in: riderIds } }],
        })
          .select("riderId phone")
          .lean()
      : [];
    const phoneByRiderId = new Map(
      riderPhones.map((rider) => [String(rider.riderId || ""), String(rider.phone || "")])
    );

    const payload = listResponseFromPage(
        bookings.map((row) => {
          const booking = row as Record<string, unknown>;
          const paymentBooking: Record<string, unknown> = {
            ...booking,
            userPhone:
              booking.userPhone || phoneByRiderId.get(String(booking.riderId || "")) || "",
          };
          return {
            ...redactBookingOtps(booking),
            securityDepositPending: Math.max(0,
              Math.min(
                Number(paymentBooking.securityDepositRequired ?? paymentBooking.securityDeposit ?? 2500),
                MINIMUM_SECURITY_DEPOSIT
              ) - Math.max(
                Number(paymentBooking.securityDepositHeld || 0),
                Number(paymentBooking.securityDepositCarried || 0),
                Number(paymentBooking.securityDepositCollected || 0)
              )),
            securityDepositAccepted: paymentBooking.securityDepositAccepted === true || Math.max(
              Number(paymentBooking.securityDepositHeld || 0), Number(paymentBooking.securityDepositCarried || 0), Number(paymentBooking.securityDepositCollected || 0)
            ) + 0.009 >= MINIMUM_SECURITY_DEPOSIT,
            vehicleStickerCode: getVehicleStickerCode(booking),
            pickupOtpTestMode: isPickupOtpTestRider(paymentBooking),
            pickupPaymentMinimumMet: hasPickupPaymentMinimum(paymentBooking),
            pickupPaymentTopUp: pickupPaymentTopUp(paymentBooking),
            scheduledDue: rentalPaymentSnapshot(
              paymentBooking as Parameters<typeof rentalPaymentSnapshot>[0]
            ).dueNow,
          };
        }),
        cursor ? 1 : page,
        limit
      );
    const last = payload.data[payload.data.length - 1] as
      | { createdAt?: unknown; _id?: unknown }
      | undefined;
    return NextResponse.json({
      ...withNextCursor(payload, last),
      ...(cursor ? {} : { summary: { ...summary, revenue } }),
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: "Failed to fetch bookings",
        error: publicApiError(error, "Failed to fetch bookings"),
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;
   let booking: any = null;

   try {
    await connectDB();
    await maybeSweepUnpaidBookings();
    const managedRentalCatalog = await getManagedRentalCatalog();
    const managedRentalPlans = resolveRentalPlans(managedRentalCatalog);
    const runtimeRate = (mode: "Hourly" | RentalTierDuration, planId?: string) => {
      if (mode === "Hourly") return managedRentalCatalog.hourlyRate;
      const selected = managedRentalPlans.find((plan) => plan.id === planId) || managedRentalPlans[0];
      return selected?.rates[mode] ?? 0;
    };

    session = await mongoose.startSession();
    session.startTransaction();

    const body = await req.json();
    const clientCapabilities = String(req.headers.get("x-evuddy-client-capabilities") || "").toLowerCase();
    const submittedName = clean(body.userName);
    let userName = submittedName;
    const userPhone = normalizeIndianPhone(body.userPhone);
    const bodyRiderId = clean(body.riderId);
    const vehicleId = clean(body.vehicleId);
    const startHub = clean(body.startHub);
    const pickupHubName = clean(body.pickupHubName);
    const pickupCity = clean(body.city).replace(/\s+/g, " ");
const hubAliases = Array.from(
  new Set(
    [startHub, pickupHubName, ...(Array.isArray(body.hubAliases) ? body.hubAliases : [])]
      .map(clean)
      .filter(Boolean)
  )
);
    const rentalMode = clean(body.rentalMode);
    const requestedPaymentMode = clean(body.rentalPaymentMode).toUpperCase() || "UPFRONT";
    const selectedPaymentMode = rentalPaymentMode(requestedPaymentMode);
    const requestedRentalPlanId = clean(body.rentalPlanId).toLowerCase();
    const requestedRentalPlan = managedRentalPlans.find((plan) => plan.id === requestedRentalPlanId);
    const rentalHoursRaw = Number(body.rentalHours);
    const rentalHours =
      rentalMode === "Hourly"
        ? Math.min(72, Math.max(1, Math.round(rentalHoursRaw) || 1))
        : 1;
    const requestedRentalUnits = Number(body.rentalUnits ?? 1);
    const maxRentalUnits = rentalUnitLimit(rentalMode);
    const rentalUnits = rentalMode === "Hourly" || rentalMode === "Rent To Own"
      ? 1
      : Math.min(maxRentalUnits, Math.max(1, Math.round(Number(body.rentalUnits)) || 1));
    const referenceBy = clean(body.referenceBy).slice(0, 80);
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
    const actor = resolveBookingActor({
      hasAdminSession,
      adminCanWriteBookings,
      riderAuthenticated: firebasePhoneMatches(firebaseUser, userPhone),
    });
    const isAdminRequest = actor.actor === "admin";

    const errors: string[] = [];
    if (!(RENTAL_PAYMENT_MODES as readonly string[]).includes(requestedPaymentMode) ||
      (selectedPaymentMode !== "UPFRONT" && (!clientCapabilities.includes("rentalpostpaid") ||
        !["Daily", "Weekly", "Monthly"].includes(rentalMode)))) {
      errors.push("This rental payment schedule is unavailable for this booking.");
    }
    if (
      ["Daily", "Weekly", "Monthly"].includes(rentalMode) &&
      (!Number.isFinite(requestedRentalUnits) ||
        !Number.isInteger(requestedRentalUnits) ||
        requestedRentalUnits < 1 ||
        requestedRentalUnits > maxRentalUnits)
    ) {
      errors.push(`Choose between 1 and ${maxRentalUnits} ${rentalMode.toLowerCase()} rental units.`);
    }
    if (
      actor.actor === null
    ) {
      await session.abortTransaction();
      await session.endSession();

      return actor.error === "forbidden"
        ? adminAccessError ?? unauthorizedResponse()
        : unauthorizedResponse();
    }

    const riderLookupFilters: Record<string, unknown>[] = [];

    if (firebaseUser?.uid) {
      riderLookupFilters.push({ firebaseUid: firebaseUser.uid });
    }

    if (bodyRiderId) {
      riderLookupFilters.push({ riderId: bodyRiderId });
    }

    if (userPhone) {
      riderLookupFilters.push({ phone: userPhone });
    }

    const rider = await findActiveRider(
      riderLookupFilters,
      session
    );

if (!rider) {
  await session.abortTransaction();
await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["Rider is not registered. Please complete registration first."],
    },
    { status: 404 }
  );
}

if (!isAdminRequest && !firebaseUserOwnsRider(firebaseUser, rider)) {
  await session.abortTransaction();
  await session.endSession();

  return unauthorizedResponse();
}

if (!rider.phoneVerified) {

  await session.abortTransaction();
await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["Phone number is not verified."],
    },
    { status: 403 }
  );
}

if (rider.approvalStatus !== "Approved") {
  await session.abortTransaction();
await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["Your account is still under review. Please wait for admin approval."],
    },
    { status: 403 }
  );
}

if (rider.kycStatus !== "Approved") {
  await session.abortTransaction();
await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["Your KYC has not been approved yet."],
    },
    { status: 403 }
  );
}

if (rider.blacklisted) {
  await session.abortTransaction();
await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["Your account has been blocked. Please contact support."],
    },
    { status: 403 }
  );
}

userName = clean(rider.fullName);

if (rider.activeRide) {
  await session.abortTransaction();
await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["You already have an active ride."],
    },
    { status: 409 }
  );
}

if (rider.currentBookingId && String(rider.currentBookingId).trim()) {
      const heldBooking = await Booking.findOne(
        {
          bookingId: rider.currentBookingId,
          riderId: rider.riderId,
        },
        null,
        { session }
      );
      if (
        heldBooking &&
        isUnpaidPrePaymentReserve(heldBooking.toObject()) &&
        (await cancelUnpaidPrePaymentReserveInSession(
          heldBooking,
          session,
          "Replaced by a new booking after an unpaid reserve",
          "Rider"
        ))
      ) {
        rider.currentBookingId = "";
      } else {
        await session.abortTransaction();
        await session.endSession();
        return NextResponse.json(
          {
            success: false,
            errors: ["You already have an active booking."],
          },
          { status: 409 }
        );
      }
    }

    if (
      !(await rateLimitAllowed(`booking:${rider.riderId}`, 12, 10 * 60 * 1000)) ||
      !(await rateLimitAllowed(`booking-ip:${clientIp(req)}`, 40, 10 * 60 * 1000))
    ) {
      await session.abortTransaction();
      await session.endSession();
      return NextResponse.json(
        {
          success: false,
          errors: ["Too many booking attempts. Please wait a moment."],
        },
        { status: 429 }
      );
    }

if (!rider.bookingEnabled) {
  await session.abortTransaction();
  await session.endSession();

  return NextResponse.json(
    {
      success: false,
      errors: [
        "Booking is not enabled for your account.",
      ],
    },
    { status: 403 }
  );
}

if (rider.status !== "Active") {
  await session.abortTransaction();
  await session.endSession();

  return NextResponse.json(
    {
      success: false,
      errors: [
        "Your account is not active.",
      ],
    },
    { status: 403 }
  );
}

try {
  await ensureRiderWallet(
    {
      riderId: rider.riderId,
      _id: rider._id,
      fullName: rider.fullName,
      phone: rider.phone,
      bookingEnabled: rider.bookingEnabled,
      status: rider.status,
    },
    "Booking System"
  );
} catch (walletError) {
  await session.abortTransaction();
  await session.endSession();
  session = null;

  console.error("BOOKING WALLET SYNC ERROR:", walletError);

  return NextResponse.json(
    {
      success: false,
      errors: [
        "Your wallet could not be prepared for booking. Please contact support.",
      ],
    },
    { status: 500 }
  );
}

    if (!nameRegex.test(userName)) errors.push("Valid rider name is required.");
    if (!phoneRegex.test(userPhone)) errors.push("Valid Indian mobile number is required.");
    if (!idRegex.test(vehicleId)) errors.push("Valid vehicle ID is required.");
    if (!/^lucknow\b/i.test(pickupCity)) {
      errors.push("EVUDDY currently accepts scooter pickups in Lucknow only.");
    }
    const hasValidHub = hubAliases.some(
  (alias) => alias.trim().length >= 1
);

if (!hasValidHub) {
  errors.push("Pickup hub is required.");
}
    if (!rentalModes.includes(rentalMode)) errors.push("Valid rental mode is required.");
    if (
      requestedRentalPlanId &&
      rentalMode !== "Hourly" &&
      rentalMode !== "Rent To Own" &&
      !requestedRentalPlan
    ) {
      errors.push("Choose a valid EVUDDY rental plan.");
    }

    const rtoNomineeName = clean(body.rtoNomineeName).slice(0, 80);
    const rtoNomineeRelation = clean(body.rtoNomineeRelation).slice(0, 40);
    const rtoPermanentAddress = clean(body.rtoPermanentAddress).slice(0, 240);
    const rtoOccupation = clean(body.rtoOccupation).slice(0, 80);
    const rtoGuardianName = clean(body.rtoGuardianName).slice(0, 80);
    const rtoEmergencyPhone = clean(body.rtoEmergencyPhone).replace(/\D/g, "").slice(0, 10);
    const rtoEmail = clean(body.rtoEmail).toLowerCase().slice(0, 120);
    const rtoAgreementAccepted = Boolean(body.rtoAgreementAccepted);

    if (rentalMode === "Rent To Own") {
      if (!nameRegex.test(rtoNomineeName)) {
        errors.push("Nominee name is required for Rent to Own.");
      }
      if (!rtoRelations.includes(rtoNomineeRelation)) {
        errors.push("Nominee relation is required for Rent to Own.");
      }
      if (!nameRegex.test(rtoGuardianName)) {
        errors.push("Father / guardian name is required for Rent to Own.");
      }
      if (!phoneRegex.test(rtoEmergencyPhone)) {
        errors.push("Valid emergency contact number is required for Rent to Own.");
      }
      if (!emailRegex.test(rtoEmail)) {
        errors.push("Valid email is required for Rent to Own.");
      }
      if (rtoPermanentAddress.length < 12) {
        errors.push("Permanent address is required for Rent to Own.");
      }
      if (rtoOccupation.length < 2) {
        errors.push("Occupation is required for Rent to Own.");
      }
      if (!rtoAgreementAccepted) {
        errors.push("You must accept the Rent to Own ownership agreement.");
      }
    }

    if (errors.length > 0) {
      await session.abortTransaction();
await session.endSession();
      return NextResponse.json({ success: false, errors }, { status: 400 });
    }

    

const existingRide = await Booking.findOne({
  riderId: rider.riderId,
  rideStatus: {
    $in: [
      "Booked",
      "Reserved",
      "Payment Pending",
      "Ready For Pickup",
      "In Ride",
    ],
  },
},
null,
{ session }
);

if (existingRide) {
  if (
    isUnpaidPrePaymentReserve(existingRide.toObject()) &&
    !hasCashAtYardRequest(existingRide.toObject()) &&
    (await cancelUnpaidPrePaymentReserveInSession(
      existingRide,
      session,
      "Replaced by a new booking after an unpaid reserve",
      "Rider"
    ))
  ) {
    // Continue — unpaid reserve cleared.
  } else {
    await session.abortTransaction();
    await session.endSession();
    return NextResponse.json(
      {
        success: false,
        errors: ["You already have an active booking."],
      },
      { status: 409 }
    );
  }
}

const existingPendingBooking = await Booking.findOne(
{
    riderId: rider.riderId,
    paymentStatus: {
        $in: ["Pending", "Partial"],
    },
    rideStatus: {
        $nin: ["Cancelled"],
    },
},
null,
{ session }
);

if (existingPendingBooking) {
  if (
    isUnpaidPrePaymentReserve(existingPendingBooking.toObject()) &&
    !hasCashAtYardRequest(existingPendingBooking.toObject()) &&
    (await cancelUnpaidPrePaymentReserveInSession(
      existingPendingBooking,
      session,
      "Replaced by a new booking after an unpaid reserve",
      "Rider"
    ))
  ) {
    // Continue — unpaid reserve cleared.
  } else {
    await session.abortTransaction();
    await session.endSession();

    return NextResponse.json(
      {
        success: false,
        errors: [
          "Previous booking payment is still pending. Pay the remaining amount on Book EV first.",
        ],
      },
      { status: 409 }
    );
  }
}

/*
|--------------------------------------------------------------------------
| Duplicate Booking Request Protection
|--------------------------------------------------------------------------
*/

if (body.bookingRequestId) {

    const duplicateRequest = await Booking.findOne(
        {
            bookingRequestId: body.bookingRequestId,
        },
        null,
        { session }
    );

    if (duplicateRequest) {

        await session.abortTransaction();
        await session.endSession();

        return NextResponse.json(
            {
                success: true,
                duplicate: true,
                bookingId: duplicateRequest.bookingId,
                data: bookingClientPayload(duplicateRequest),
                message: "Booking request already processed.",
            },
            {
                status: 200,
            }
        );
    }

}

const bookingId = await nextBookingId(
  rentalMode === "Rent To Own" ? "RTO" : "BK",
  session
);

const riderLock = await Rider.findOneAndUpdate(
  {
    _id: rider._id,
    $or: [
      { currentBookingId: "" },
      { currentBookingId: null },
      { currentBookingId: { $exists: false } },
    ],
  },
  {
    $set: {
      currentBookingId: bookingId,
    },
  },
  {
    new: true,
    session,
  }
);

if (!riderLock) {
  await session.abortTransaction();
  await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["You already have an active booking."],
    },
    { status: 409 }
  );
}

const vehicle = await Vehicle.findOneAndUpdate(
  {
    vehicleId,
    vehicleStatus: { $in: ["Available", "available"] },
    $or: [{ isActive: true }, { isActive: { $exists: false } }],
    currentBookingId: { $in: ["", null] },
    assignedRider: { $in: ["", null] },
    // Yard readiness is authoritative. BatterySmart supplies battery state;
    // missing or stale telemetry must not prevent a physically ready scooter
    // from being reserved.
    ...NOT_DELETED_FILTER,
  },
  {
    $set: {
      vehicleStatus: "Booked",
      assignedRider: rider.riderId,
      currentBookingId: bookingId,
      currentRiderId: rider.riderId,
      lockStatus: "Locked",
    },
  },
  {
    new: true,
    session,
  }
);

if (!vehicle) {
  await session.abortTransaction();
await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["Selected bike is not available."],
    },
    { status: 404 }
  );
}
 
const vehicleHub = clean(vehicle.currentHub).toLowerCase();

const hubsMatch = (alias: string) => {
  const key = clean(alias).toLowerCase();
  if (!key || !vehicleHub) return false;
  if (key === vehicleHub) return true;
  if (/^\d+$/.test(key) && /^\d+$/.test(vehicleHub)) {
    return Number(key) === Number(vehicleHub);
  }
  return key.includes(vehicleHub) || vehicleHub.includes(key);
};

const matched = hubAliases.some(hubsMatch);

if (!matched) {
  await session.abortTransaction();
await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["Selected bike does not belong to this hub."],
    },
    { status: 400 }
  );
}

  

     if (!vehicle.isActive) {
      await session.abortTransaction();
await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: ["This vehicle has been deactivated by the administrator."],
    },
    { status: 403 }
  );
}


    const rentalStartDate = new Date();

const rentalPlan =
  rentalMode !== "Hourly" && rentalMode !== "Rent To Own"
    ? requestedRentalPlan
    : undefined;

const requestedDeposit =
  body.securityDeposit === undefined ||
  body.securityDeposit === null ||
  body.securityDeposit === ""
    ? null
    : Number(body.securityDeposit);
if (
  requestedDeposit !== null &&
  (!Number.isFinite(requestedDeposit) ||
    requestedDeposit < MINIMUM_SECURITY_DEPOSIT ||
    requestedDeposit > COMPANY_SECURITY_DEPOSIT)
) {
  await session.abortTransaction();
  await session.endSession();
  return NextResponse.json(
    {
      success: false,
      errors: [
        "The security deposit amount is invalid. Refresh Book EV and try again.",
      ],
    },
    { status: 400 }
  );
}

const listedRental =
  rentalMode === "Hourly"
    ? money(runtimeRate("Hourly") * rentalHours)
    : rentalMode === "Daily"
    ? money(runtimeRate("Daily", rentalPlan?.id) * rentalUnits)
    : rentalMode === "Weekly"
    ? money(runtimeRate("Weekly", rentalPlan?.id) * rentalUnits)
    : rentalMode === "Monthly"
    ? money(runtimeRate("Monthly", rentalPlan?.id) * rentalUnits)
    : rentalMode === "Rent To Own"
    ? rtoInstallment(vehicle.rentToOwnDailyRate)
    : 0;
const firstRideFree =
  ["Daily", "Weekly", "Monthly"].includes(rentalMode) &&
  (await riderQualifiesForFirstRideFree(rider.riderId, session));
const firstDayRate =
  runtimeRate("Daily", rentalPlan?.id);
let rentalAmount = firstRideFree
  ? money(Math.max(0, listedRental - firstDayRate))
  : listedRental;
const rentalAmountBeforeReferral = rentalAmount;
const rentalDurationDays = rentalMode === "Daily"
  ? rentalUnits
  : rentalMode === "Weekly"
    ? rentalUnits * 7
    : rentalMode === "Monthly"
      ? rentalUnits * 30
      : 0;
let referralRewardDaysApplied = 0;
let referralRentalDiscountAmount = 0;
if (rentalAmount > 0 && rentalDurationDays > 0) {
  const availableRewardDays = Math.max(0, Number(rider.referralFreeDaysBalance || 0));
  referralRewardDaysApplied = Number(Math.min(availableRewardDays, rentalDurationDays).toFixed(2));
  if (referralRewardDaysApplied > 0) {
    referralRentalDiscountAmount = money(
      Math.min(rentalAmount, rentalAmount * referralRewardDaysApplied / rentalDurationDays)
    );
    const rewardBalance = await Rider.findOneAndUpdate(
      { _id: rider._id, referralFreeDaysBalance: { $gte: referralRewardDaysApplied } },
      { $inc: {
        referralFreeDaysBalance: -referralRewardDaysApplied,
        referralFreeDaysRedeemed: referralRewardDaysApplied,
      } },
      { new: true, session }
    );
    if (!rewardBalance) {
      await session.abortTransaction();
      await session.endSession();
      return NextResponse.json(
        { success: false, errors: ["Your referral reward balance changed. Refresh and try booking again."] },
        { status: 409 }
      );
    }
    rentalAmount = money(Math.max(0, rentalAmount - referralRentalDiscountAmount));
  }
}

const rentalEndDate = new Date(rentalStartDate);

switch (rentalMode) {
  case "Hourly":
    rentalEndDate.setHours(
      rentalEndDate.getHours() + rentalHours
    );
    break;

  case "Daily":
    rentalEndDate.setDate(
      rentalEndDate.getDate() + rentalUnits
    );
    break;

  case "Weekly":
    rentalEndDate.setDate(
      rentalEndDate.getDate() + 7 * rentalUnits
    );
    break;

  case "Monthly":
    rentalEndDate.setDate(rentalEndDate.getDate() + 30 * rentalUnits);
    break;

  case "Rent To Own": {
    const months = rtoTenureMonths(vehicle.rentToOwnMonths);

    rentalEndDate.setMonth(
      rentalEndDate.getMonth() + months
    );

    break;
  }

  default:
    await session.abortTransaction();
    await session.endSession();

    return NextResponse.json(
      {
        success: false,
        errors: ["Invalid rental mode."],
      },
      { status: 400 }
    );
}

// Riders may choose a refundable deposit between the company minimum and
// standard target. The chosen amount, rather than the target, gates pickup.
const securityDeposit = requestedDeposit ?? COMPANY_SECURITY_DEPOSIT;
const tax = gstBreakdownInclusive(rentalAmount);
const payableAmount = money(tax.totalWithGst + securityDeposit);

if (
  (!firstRideFree && rentalAmount <= 0 && referralRewardDaysApplied <= 0) ||
  payableAmount <= 0 ||
  rentalEndDate <= rentalStartDate
) {
  await session.abortTransaction();
  await session.endSession();

  return NextResponse.json(
    {
      success: false,
      errors: [
        "Selected rental plan does not have a valid server configuration.",
      ],
    },
    { status: 400 }
  );
}

    const bookingArray = await Booking.create(
  [
    {
      bookingId,
      bookingRequestId:
body.bookingRequestId ||
new mongoose.Types.ObjectId().toString(),
      riderId: rider.riderId,
      userId: rider._id,
      userEmail: rider.email,

      bookingDate: new Date(),
      bookingTime: new Date(),

      userName,
      userPhone,

      vehicleId: vehicle.vehicleId,
      vehicleNumber: vehicle.registrationNumber,
      vehicleStickerCode: getVehicleStickerCode(vehicle),
      chassisNumber: vehicle.chassisNumber,

      vehicleType:
        vehicle.vehicleType ||
        "Electric Scooter",

      vehicleModel:
        vehicle.vehicleModel,

      batteryPercentage:
        vehicle.batteryPercentage,

      currentHub:
        vehicle.currentHub,

      batteryType:
        vehicle.batteryType ||
        "Chargeable",

      registrationType:
        vehicle.registrationType ||
        "RTO",

      rentalMode,
      rentalPaymentMode: selectedPaymentMode,

      rentalPlanId:
        rentalPlan?.id ||
        (rentalMode === "Hourly" ? "hourly" : rentalMode === "Rent To Own" ? "rent-to-own" : "legacy-standard"),

      rentalPlanName:
        rentalPlan?.name ||
        (rentalMode === "Hourly" ? "Hourly rental" : rentalMode === "Rent To Own" ? "Rent to Own" : "Standard rental"),

      batterySwapsIncluded: rentalPlan?.includedBatterySwaps || 0,

      batterySwapsUnlimited: Boolean(rentalPlan?.unlimitedBatterySwaps),

      rentalServiceLevel: rentalPlan?.serviceLabel || "",

      rentalHours: rentalMode === "Hourly" ? rentalHours : undefined,
      rentalUnits,

dailyRate:
  rentalPlan?.rates.Daily ?? runtimeRate("Daily"),

weeklyRate:
  rentalPlan?.rates.Weekly ?? runtimeRate("Weekly"),

monthlyRate:
  rentalPlan?.rates.Monthly ?? runtimeRate("Monthly"),

hourlyRate:
  runtimeRate("Hourly"),

rentToOwnDailyRate:
  rtoDailyRate(vehicle.rentToOwnDailyRate),

rentToOwnMonths:
  rtoTenureMonths(vehicle.rentToOwnMonths),

rentToOwnCompletedDays: rentalMode === "Rent To Own" ? 0 : 0,

remainingRentToOwnDays:
  rentalMode === "Rent To Own"
    ? rtoContractDays(vehicle.rentToOwnMonths)
    : 0,

ownershipTransferred: false,

rtoNomineeName: rentalMode === "Rent To Own" ? rtoNomineeName : "",
rtoNomineeRelation: rentalMode === "Rent To Own" ? rtoNomineeRelation : "",
rtoGuardianName: rentalMode === "Rent To Own" ? rtoGuardianName : "",
rtoEmergencyPhone: rentalMode === "Rent To Own" ? rtoEmergencyPhone : "",
rtoEmail: rentalMode === "Rent To Own" ? rtoEmail : "",
rtoPermanentAddress:
  rentalMode === "Rent To Own" ? rtoPermanentAddress : "",
rtoOccupation: rentalMode === "Rent To Own" ? rtoOccupation : "",
rtoAgreementAccepted:
  rentalMode === "Rent To Own" ? rtoAgreementAccepted : false,
rtoAgreementAcceptedAt:
  rentalMode === "Rent To Own" ? new Date() : undefined,
rtoCertificateNumber:
  rentalMode === "Rent To Own"
    ? `RTO-${bookingId.replace(/[^A-Z0-9]/gi, "").slice(-10)}`
    : "",
rtoInstallmentsPaid: 0,
rtoNextInstallmentAmount:
  rentalMode === "Rent To Own" ? rtoDailyPayable() : 0,

rentalStartDate,

rentalEndDate,

      rateApplied: tax.taxableAmount,

startHub:
  startHub ||
  vehicle.currentHub,

pickupHubName:
  pickupHubName ||
  startHub ||
  vehicle.currentHub,

      pickupCity,

      securityDeposit,

      securityDepositRequired: securityDeposit,

      securityDepositHeld: 0,
      securityDepositCollected: 0,

      securityDepositShortfall: 0,

      firstRideFree,
      rentalAmountBeforeReferral,
      referralRewardDaysApplied,
      referralRentalDiscountAmount,
      referralRewardReturned: false,

      gstAmount: tax.gstAmount,
      cgstAmount: tax.cgstAmount,
      sgstAmount: tax.sgstAmount,
      cgstRate: tax.cgstRate,
      sgstRate: tax.sgstRate,

      paymentDue:
        payableAmount,

      advancePaid: 0,

      totalAmount:
        tax.taxableAmount,

      receivedAmount: 0,

      pendingAmount:
        payableAmount,

      paymentMode: "Razorpay",

      paymentStatus: "Pending",

      rideStatus: "Booked",

      referenceBy,
    },
  ],
  {
    session,
  }
);

 booking = bookingArray[0];

if (referralRewardDaysApplied > 0) {
  await ReferralRewardLedger.create([{
    idempotencyKey: `redeem:${booking.bookingId}`,
    riderId: rider.riderId,
    bookingId: booking.bookingId,
    type: "redeem",
    days: referralRewardDaysApplied,
    note: `Applied to rental charge only; discount ₹${referralRentalDiscountAmount.toFixed(2)}.`,
    actor: "System",
  }], { session });
}

  await Rider.findByIdAndUpdate(
  rider._id,
   {
    currentBookingId: booking.bookingId,
  },
  {
    session,
  }
);
await Vehicle.findByIdAndUpdate(
  vehicle._id,
  {
    currentBookingId: booking.bookingId,
  },
  {
    session,
  }
);
booking = booking.toObject();

await session.commitTransaction();
await session.endSession();
void writeAudit({
  actor: "Rider",
  action: "BOOKING_CREATED",
  entity: "Booking",
  entityId: booking.bookingId,
  riderId: booking.riderId,
  bookingId: booking.bookingId,
  detail: `${booking.vehicleId} · ${booking.pickupCity || ""} · ${booking.startHub || ""}`,
});
    return NextResponse.json({
  success: true,
  message: "Booking created successfully.",
  bookingId: booking.bookingId,
  pendingAmount: booking.pendingAmount,
  data: {
    ...booking,
    rentalPayment: rentalPaymentSnapshot(booking),
    pickupOtpTestMode: isPickupOtpTestRider({ userPhone: booking.userPhone }),
  },
});
      } catch (error) {
  if (session) {
    try {
      await session.abortTransaction();
    } catch (rollbackError) {
      console.error(
        "Transaction rollback failed:",
        rollbackError
      );
    }

    await session.endSession();
    session = null;
  }

  const errorMessage =
    error instanceof Error
      ? error.message
      : String(error);

  console.error(
    "BOOKING API ERROR:",
    error
  );

  const isReplicaSetError =
    errorMessage.includes("replica set") ||
    errorMessage.includes("Transaction numbers");

  return NextResponse.json(
    {
      success: false,
      message: isReplicaSetError
        ? "Database is not configured for booking transactions. Use MongoDB Atlas or a replica set."
        : "Failed to create booking.",
      details: publicApiError(error, "Failed to create booking."),
    },
    {
      status: 500,
    }
  );
}
}
