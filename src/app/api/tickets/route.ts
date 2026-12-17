import mongoose from "mongoose";
import { NextResponse } from "next/server";

import {
  isAdminAuthenticated,
  requireAdminDashboards,
  unauthorizedResponse,
} from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { connectDB } from "@/lib/mongodb";
import { publicApiError } from "@/lib/publicError";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import {
  firebaseUserOwnsRider,
  getVerifiedFirebaseUser,
} from "@/lib/requestAuth";
import { applyCreatedCursor, applyOpsListFilters, listResponseFromPage, parseListQuery, withNextCursor } from "@/lib/listQuery";
import { nextSeqId } from "@/lib/nextSeqId";
import { NOT_DELETED_FILTER } from "@/lib/notDeleted";
import { OPEN_TICKET_STATUSES } from "@/lib/opsTruth";
import {
  idInScopeOrWebsiteFilter,
  mergeFilters,
  scopedBookingIds,
} from "@/lib/staffHubScope";
import { writeAudit } from "@/lib/writeAudit";
import { queueDepositRefundIfEligible } from "@/lib/queueDepositRefund";
import Booking from "@/models/Booking";
import { findBookingRider } from "@/lib/findBookingRider";
import Ticket from "@/models/Ticket";

const idRegex = /^[A-Za-z0-9_-]{3,100}$/;
const phoneRegex = /^[6-9]\d{9}$/;

const allowedCategories = [
  "UNLOCK_ISSUE",
  "OVERCHARGING",
  "VEHICLE_BREAKDOWN",
  "BATTERY_ISSUE",
  "PAYMENT_ISSUE",
  "REFUND_REQUEST",
  "BOOKING_ISSUE",
  "OTHER",
];

const allowedStatuses = [
  "OPEN",
  "IN-PROGRESS",
  "RESOLVED",
  "CLOSED",
];

const allowedPriorities = [
  "Low",
  "Medium",
  "High",
  "Critical",
];

function clean(value: unknown) {
  return String(value || "").trim();
}

function normalizeCategory(value: unknown) {
  return clean(value).toUpperCase().replace(/\s+/g, "_");
}

function normalizeStatus(value: unknown) {
  return clean(value).toUpperCase().replace("_", "-");
}

function inferCategory(description: string) {
  const text = description.toLowerCase();
  if (/unlock|otp|pickup|lock/.test(text)) return "UNLOCK_ISSUE";
  if (/refund|deposit/.test(text)) return "REFUND_REQUEST";
  if (/pay|razorpay|wallet|cash|gst/.test(text)) return "PAYMENT_ISSUE";
  if (/break|puncture|damage|accident|not start/.test(text)) {
    return "VEHICLE_BREAKDOWN";
  }
  if (/battery|range|charge|swap/.test(text)) return "BATTERY_ISSUE";
  return "BOOKING_ISSUE";
}

function normalizePriority(value: unknown) {
  const priority = clean(value || "Medium").toLowerCase();

  return priority.charAt(0).toUpperCase() + priority.slice(1);
}

async function rollback(session: mongoose.ClientSession | null) {
  if (!session) return;

  try {
    await session.abortTransaction();
  } catch {}

  await session.endSession();
}

export async function POST(req: Request) {
  let session: mongoose.ClientSession | null = null;

  try {
    if (!(await rateLimitAllowed(`tickets:${clientIp(req)}`, 12, 10 * 60 * 1000))) {
      return NextResponse.json(
        { success: false, errors: ["Too many requests. Please try again later."] },
        { status: 429 }
      );
    }

    await connectDB();

    const body = await req.json();
    const isAdminRequest = await isAdminAuthenticated();

    let ticketId = clean(body.ticketId).toUpperCase();
    const mintTicketId =
      !ticketId || !idRegex.test(ticketId) || /^(BK|CT|CR)-\d+$/.test(ticketId);
    const userId = clean(body.userId).slice(0, 120);
    const riderPhone = clean(body.riderPhone).replace(/\D/g, "").slice(-10);
    const tripId = clean(body.tripId);
    const bookingId = clean(body.bookingId).toUpperCase();
    let description = clean(body.description);
    const category = normalizeCategory(
      body.category || inferCategory(description)
    );
    let priority = normalizePriority(body.priority || "Medium");
    const status = isAdminRequest
      ? normalizeStatus(body.status || "OPEN")
      : "OPEN";
    const assignedTo = clean(body.assignedTo || "Admin");
    const clientTicketSource = clean(body.ticketSource).slice(0, 40);

    const errors: string[] = [];

    if (!mintTicketId && !idRegex.test(ticketId)) {
      errors.push("Valid ticket ID is required.");
    }

    if (userId.length < 2 || userId.length > 120) {
      errors.push("Valid contact identifier is required.");
    }

    if (tripId && !idRegex.test(tripId)) {
      errors.push("Valid trip ID is required.");
    }

    if (!allowedCategories.includes(category)) {
      errors.push("Invalid ticket category.");
    }

    if (description.length < 10) {
      description = `${description} — website enquiry`.slice(0, 500);
    }

    if (description.length < 10 || description.length > 500) {
      errors.push("Description must be between 10 and 500 characters.");
    }

    if (!allowedStatuses.includes(status)) {
      errors.push("Invalid ticket status.");
    }

    if (!allowedPriorities.includes(priority)) {
      errors.push("Invalid priority.");
    }

    if (assignedTo.length < 2 || assignedTo.length > 80) {
      errors.push("Assigned person is invalid.");
    }

    if (errors.length > 0) {
      return NextResponse.json(
        {
          success: false,
          errors,
        },
        { status: 400 }
      );
    }

    if (mintTicketId) {
      ticketId = await nextSeqId("TKT", "ticketSequence");
    }

    const existingTicket = await Ticket.findOne({
      ticketId,
    }).lean();

    if (existingTicket) {
      return NextResponse.json(
        {
          success: false,
          errors: ["Ticket ID already exists."],
        },
        { status: 409 }
      );
    }

    /*
     * Public website contact/enquiry ticket.
     *
     * Booking-linked tickets can be created by admin or by the rider
     * who owns that booking (Firebase token).
     */
    if (!bookingId) {
      const ticket = await Ticket.create({
        ticketId,
        bookingId: "",
        riderId: "",
        userId,
        tripId,
        vehicleId: "",
        riderPhone: phoneRegex.test(riderPhone) ? riderPhone : "",
        category,
        description,
        priority,
        status: "OPEN",
        assignedTo,
        ticketSource: "Website",
        refundRequired: false,
        adminRemarks: "",
      });

      void writeAudit({
        actor: "Website",
        action: "TICKET_CREATED",
        entity: "Ticket",
        entityId: ticketId,
        detail: category,
      });

      return NextResponse.json(
        {
          success: true,
          data: ticket,
        },
        { status: 201 }
      );
    }

    if (isAdminRequest) {
      const gate = await requireAdminDashboards(...API_DASHBOARDS.tickets);
      if (gate.error) return gate.error;
    }

    const firebaseUser = isAdminRequest
      ? null
      : await getVerifiedFirebaseUser(req, body.firebaseIdToken);

    if (!isAdminRequest && !firebaseUser) {
      return unauthorizedResponse();
    }

    session = await mongoose.startSession();
    session.startTransaction();

    const booking = await Booking.findOne({
      bookingId,
    }).session(session);

    if (!booking) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          errors: ["Booking not found."],
        },
        { status: 404 }
      );
    }

    const duplicateOpenTicket = await Ticket.findOne({
      bookingId,
      category,
      status: {
        $in: ["OPEN", "IN-PROGRESS"],
      },
    }).session(session);

    if (duplicateOpenTicket) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          errors: [
            "An active ticket of this type already exists for this booking. Wait for hub staff to resolve it, or send a different issue type.",
          ],
        },
        { status: 409 }
      );
    }

    const rider = await findBookingRider(booking, session);

    if (!rider) {
      await rollback(session);
      session = null;

      return NextResponse.json(
        {
          success: false,
          errors: ["Rider not found."],
        },
        { status: 404 }
      );
    }

    if (!isAdminRequest && (!firebaseUser || !firebaseUserOwnsRider(firebaseUser, rider))) {
      await rollback(session);
      session = null;
      return unauthorizedResponse();
    }

    const rideStatus = String(booking.rideStatus || "");
    if (
      rideStatus === "In Ride" &&
      !/^\[during ride/i.test(description)
    ) {
      description = `[During ride · ${booking.vehicleId || "scooter"}] ${description}`.slice(
        0,
        500
      );
    }
    if (!clean(body.priority)) {
      if (category === "VEHICLE_BREAKDOWN" || category === "BATTERY_ISSUE") {
        priority = rideStatus === "In Ride" ? "Critical" : "High";
      }
    }

    const [ticket] = await Ticket.create(
      [
        {
          ticketId,
          bookingId,
          riderId: booking.riderId,
          userId: String(booking.userId),
          tripId,
          vehicleId: String(booking.vehicleId || ""),
          riderPhone: booking.userPhone,
          category,
          description,
          priority,
          status,
          assignedTo,
          ticketSource: isAdminRequest
            ? "Admin Panel"
            : clientTicketSource === "Book EV Web"
              ? "Book EV Web"
              : "Mobile App",
          refundRequired: category === "REFUND_REQUEST",
          adminRemarks: "",
        },
      ],
      {
        session,
      }
    );

    await session.commitTransaction();
    await session.endSession();
    session = null;

    void writeAudit({
      actor: isAdminRequest ? "Admin" : "Rider",
      action: "TICKET_CREATED",
      entity: "Ticket",
      entityId: ticketId,
      riderId: booking.riderId,
      bookingId,
      detail: category,
    });

    if (category === "REFUND_REQUEST") {
      await queueDepositRefundIfEligible(booking);
    }

    return NextResponse.json(
      {
        success: true,
        data: ticket,
      },
      { status: 201 }
    );
  } catch (error) {
    if (session) {
      await rollback(session);
      session = null;
    }

    return NextResponse.json(
      {
        success: false,
        error: publicApiError(error, "Ticket request failed"),
      },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.tickets);
    if (gate.error) return gate.error;

    await connectDB();

    const parsed = parseListQuery(req);
    const { page, limit, skip, cursor, q } = parsed;
    const filter: Record<string, unknown> = { ...NOT_DELETED_FILTER };
    applyOpsListFilters(filter, parsed);
    const bookingIds = await scopedBookingIds(gate.session);
    let scoped = mergeFilters(
      filter,
      idInScopeOrWebsiteFilter("bookingId", bookingIds)
    );

    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(escaped, "i");
      scoped = mergeFilters(scoped, {
        $or: [
          { ticketId: rx },
          { bookingId: rx },
          { riderId: rx },
          { userId: rx },
          { category: rx },
          { description: rx },
        ],
      });
    }

    applyCreatedCursor(scoped, cursor);
    const tickets = await Ticket.find(scoped)
      .sort({ createdAt: -1, _id: -1 })
      .skip(cursor ? 0 : skip)
      .limit(limit + 1)
      .lean();

    const payload = listResponseFromPage(tickets, cursor ? 1 : page, limit);
    const countBase = mergeFilters(
      NOT_DELETED_FILTER,
      idInScopeOrWebsiteFilter("bookingId", bookingIds)
    );
    const activeBookingFilter = mergeFilters(
      NOT_DELETED_FILTER,
      { isLegacyDemo: { $ne: true }, rideStatus: { $in: ["Booked", "Reserved", "Payment Pending", "Ready For Pickup", "In Ride"] } },
      bookingIds ? { bookingId: { $in: bookingIds } } : {}
    );
    const activeBookingIds = cursor ? [] : await Booking.distinct("bookingId", activeBookingFilter);
    const activeRiderTicketBase = mergeFilters(
      NOT_DELETED_FILTER,
      { bookingId: { $in: activeBookingIds.length ? activeBookingIds : ["__none__"] } }
    );
    const websiteTicketBase = mergeFilters(
      NOT_DELETED_FILTER,
      { $or: [{ bookingId: { $in: ["", null] } }, { ticketSource: "Website" }] }
    );
    const countPipeline = (match: Record<string, unknown>) => Ticket.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          open: { $sum: { $cond: [{ $eq: ["$status", "OPEN"] }, 1, 0] } },
          inProgress: { $sum: { $cond: [{ $eq: ["$status", "IN-PROGRESS"] }, 1, 0] } },
          resolved: { $sum: { $cond: [{ $eq: ["$status", "RESOLVED"] }, 1, 0] } },
          closed: { $sum: { $cond: [{ $eq: ["$status", "CLOSED"] }, 1, 0] } },
          critical: { $sum: { $cond: [{ $and: [{ $eq: ["$priority", "Critical"] }, { $in: ["$status", [...OPEN_TICKET_STATUSES]] }] }, 1, 0] } },
        },
      },
    ]).option({ maxTimeMS: 4000 });
    const [allCountRows, activeCountRows, websiteCountRows] = cursor
      ? [[], [], []]
      : await Promise.all([
          countPipeline(countBase),
          countPipeline(activeRiderTicketBase),
          countPipeline(websiteTicketBase),
        ]);
    const countsPayload = (row: Record<string, unknown> | undefined) => ({
      open: Number(row?.open || 0),
      inProgress: Number(row?.inProgress || 0),
      resolved: Number(row?.resolved || 0),
      closed: Number(row?.closed || 0),
      critical: Number(row?.critical || 0),
    });
    return NextResponse.json({
      ...withNextCursor(payload, payload.data[payload.data.length - 1]),
      ...(!cursor ? {
        counts: countsPayload(allCountRows[0]),
        activeBookingCounts: countsPayload(activeCountRows[0]),
        websiteCounts: countsPayload(websiteCountRows[0]),
      } : {}),
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: publicApiError(error, "Ticket request failed"),
      },
      { status: 500 }
    );
  }
}
