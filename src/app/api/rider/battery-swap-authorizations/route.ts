import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import {
  batterySwapDayRange,
  batterySwapDayRecordFilter,
  batterySwapEntitlement,
  batterySwapUsageCount,
} from "@/lib/batterySwapEntitlement";
import { connectDB } from "@/lib/mongodb";
import { getOwnedActiveBooking } from "@/lib/ownedActiveBooking";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { getVehicleStickerCode } from "@/lib/vehicleStickerCode";
import { writeAudit } from "@/lib/writeAudit";
import BatterySwap from "@/models/BatterySwap";
import BatterySwapAuthorization from "@/models/BatterySwapAuthorization";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    if (!(await rateLimitAllowed(`rider-swap-authorization:${clientIp(req)}`, 8, 10 * 60 * 1000))) {
      return NextResponse.json({ success: false, message: "Please wait a few minutes before requesting another swap code." }, { status: 429 });
    }
    await connectDB();
    const owned = await getOwnedActiveBooking(req);
    if (!owned.ok) return NextResponse.json({ success: false, message: owned.message }, { status: owned.status });

    const { booking, rider } = owned;
    if (booking.rideStatus !== "In Ride" || !booking.actualRideStart || !booking.pickupOTPVerified) {
      return NextResponse.json({ success: false, message: "A station code is available only for a currently active ride." }, { status: 409 });
    }
    const now = new Date();
    const { dayKey } = batterySwapDayRange(now);
    const bookingId = String(booking.bookingId || "").trim().toUpperCase();
    await BatterySwapAuthorization.updateMany(
      { bookingId, dayKey, status: "ISSUED", expiresAt: { $lte: now }, activeSlot: "ACTIVE" },
      { $set: { status: "EXPIRED" }, $unset: { activeSlot: "" } }
    );

    const open = await BatterySwapAuthorization.findOne({ bookingId, dayKey, activeSlot: "ACTIVE" })
      .select("authorizationId status expiresAt")
      .lean<{ authorizationId: string; status: string; expiresAt: Date } | null>();
    if (open?.status === "REDEEMED" || open?.status === "REDEEMING") {
      return NextResponse.json({
        success: false,
        code: "SWAP_ALREADY_AUTHORIZED",
        message: "A station has already authorized this swap. Finish the battery and meter evidence before requesting another code.",
        authorizationId: open.authorizationId,
        status: open.status,
      }, { status: 409 });
    }
    if (open?.status === "ISSUED") {
      await BatterySwapAuthorization.updateOne(
        { authorizationId: open.authorizationId, status: "ISSUED", activeSlot: "ACTIVE" },
        { $set: { status: "CANCELLED" }, $unset: { activeSlot: "" } }
      );
    }

    const recorded = await BatterySwap.countDocuments(batterySwapDayRecordFilter(bookingId, now));
    const used = batterySwapUsageCount(booking, recorded, dayKey);
    const entitlement = batterySwapEntitlement(booking, used, dayKey);
    if (entitlement.payPerUse) {
      return NextResponse.json({
        success: false,
        code: "SWAP_PAYMENT_REQUIRED",
        message: "This plan bills battery swaps separately. Ask the yard manager to confirm the swap payment before a station authorization can be issued.",
        usage: entitlement,
      }, { status: 409 });
    }
    if (!entitlement.allowed) {
      await writeAudit({
        actor: "Rider",
        action: "BATTERY_SWAP_AUTHORIZATION_DENIED",
        entity: "BatterySwapAuthorization",
        entityId: bookingId,
        riderId: rider.riderId,
        bookingId,
        detail: `${entitlement.planName || "Rental plan"} daily station-code limit reached: ${used}/${entitlement.included} on ${dayKey}.`,
      });
      return NextResponse.json({
        success: false,
        code: "SWAP_ALLOWANCE_EXHAUSTED",
        message: `Today's ${entitlement.included} included swaps for ${entitlement.planName || "this rental plan"} have been used. Contact EVUDDY to pay for an additional swap.`,
        usage: entitlement,
      }, { status: 409 });
    }

    const code = randomBytes(12).toString("hex").toUpperCase();
    const authorizationId = `SWA-${randomUUID()}`.toUpperCase();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);
    const vehicleStickerCode = getVehicleStickerCode({
      stickerCode: booking.vehicleStickerCode,
      chassisNumber: booking.chassisNumber,
      vehicleId: booking.vehicleId,
    });
    try {
      await BatterySwapAuthorization.create({
        authorizationId,
        tokenHash: createHashForCode(code),
        bookingId,
        riderId: String(rider.riderId || "").trim().toUpperCase(),
        vehicleId: String(booking.vehicleId || "").trim().toUpperCase(),
        vehicleStickerCode,
        dayKey,
        planId: entitlement.planId,
        planName: entitlement.planName,
        includedSwaps: entitlement.included,
        usageNumber: used + 1,
        status: "ISSUED",
        activeSlot: "ACTIVE",
        expiresAt,
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && Number((error as { code?: number }).code) === 11000) {
        return NextResponse.json({ success: false, message: "A swap code was just created for this ride. Refresh the page and use the current code." }, { status: 409 });
      }
      throw error;
    }

    const origin = new URL(req.url).origin;
    void writeAudit({
      actor: "Rider",
      action: "BATTERY_SWAP_AUTHORIZATION_ISSUED",
      entity: "BatterySwapAuthorization",
      entityId: authorizationId,
      riderId: rider.riderId,
      bookingId,
      detail: `${entitlement.planName || "Rental plan"} swap ${used + 1}/${entitlement.included} issued; expires ${expiresAt.toISOString()}.`,
    });
    return NextResponse.json({
      success: true,
      message: "Show this one-time code to the station operator. The station must approve it before the battery is swapped.",
      data: {
        authorizationId,
        code,
        verifyUrl: `${origin}/swap/verify?code=${code}`,
        expiresAt: expiresAt.toISOString(),
        vehicleStickerCode,
        usageNumber: used + 1,
        included: entitlement.included,
        planName: entitlement.planName,
      },
      usage: entitlement,
    }, { status: 201 });
  } catch (error) {
    console.error("RIDER SWAP AUTHORIZATION ISSUE ERROR:", error);
    return NextResponse.json({ success: false, message: "Could not issue a battery swap code. Refresh and try again." }, { status: 500 });
  }
}

function createHashForCode(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

export async function GET(req: Request) {
  try {
    await connectDB();
    const owned = await getOwnedActiveBooking(req);
    if (!owned.ok) return NextResponse.json({ success: false, message: owned.message }, { status: owned.status });
    const authorizationId = String(new URL(req.url).searchParams.get("authorizationId") || "").trim().toUpperCase();
    if (!authorizationId) return NextResponse.json({ success: false, message: "Swap authorization ID is required." }, { status: 400 });
    const authorization = await BatterySwapAuthorization.findOne({
      authorizationId,
      bookingId: String(owned.booking.bookingId || "").trim().toUpperCase(),
      riderId: String(owned.rider.riderId || "").trim().toUpperCase(),
    }).select("authorizationId status expiresAt redeemedAt completedAt usageNumber includedSwaps planName vehicleStickerCode").lean();
    if (!authorization) return NextResponse.json({ success: false, message: "Swap authorization was not found for this ride." }, { status: 404 });
    return NextResponse.json({ success: true, data: authorization });
  } catch {
    return NextResponse.json({ success: false, message: "Could not check this station code right now." }, { status: 500 });
  }
}
