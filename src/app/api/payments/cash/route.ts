import { NextResponse } from "next/server";

import { getAdminSession, requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { applyStaffBookingPayment } from "@/lib/applyStaffBookingPayment";
import cloudinary from "@/lib/cloudinary";
import {
  CASH_EVIDENCE_TYPES,
  cashEvidenceBufferIsValid,
  MAX_CASH_EVIDENCE_BYTES,
  uploadCashEvidence,
} from "@/lib/cashEvidence";
import { connectDB } from "@/lib/mongodb";
import Booking from "@/models/Booking";

export const runtime = "nodejs";
export const maxDuration = 60;

import {
  hubForbiddenResponse,
  staffCanAccessBooking,
} from "@/lib/staffHubScope";

export async function POST(req: Request) {
  let uploadedPublicId = "";
  let paymentRecorded = false;
  let failureStage = "request validation";
  try {
    const session = await getAdminSession();
    if (!session) {
      return unauthorizedResponse();
    }
    const gate = await requireAdminDashboards(
      ...API_DASHBOARDS.cashCollect,
      ...API_DASHBOARDS.transactions
    );
    if (gate.error) return gate.error;

    const form = await req.formData();
    const bookingId = String(form.get("bookingId") || "").trim().toUpperCase();
    const amount = Number(form.get("amount"));
    const notes = String(form.get("notes") || "").trim();
    const rawAllocation = String(form.get("paymentAllocation") || "AUTO").toUpperCase();
    const paymentAllocation = ["AUTO", "DEPOSIT", "RENT"].includes(rawAllocation)
      ? rawAllocation as "AUTO" | "DEPOSIT" | "RENT" : "AUTO";
    const yardManagerConfirmed = String(form.get("yardManagerConfirmed") || "") === "true";
    const photoField = form.get("photo");
    const photo = photoField instanceof File && photoField.size > 0 ? photoField : null;
    if (!yardManagerConfirmed) {
      return NextResponse.json(
        { success: false, message: "The authorized yard manager must confirm cash was physically received before recording payment." },
        { status: 400 }
      );
    }
    let photoBuffer: Buffer | null = null;
    if (photo) {
      if (photo.size > MAX_CASH_EVIDENCE_BYTES) {
        return NextResponse.json(
          { success: false, message: "Cash evidence photo must be 5 MB or smaller." },
          { status: 413 }
        );
      }
      if (!(CASH_EVIDENCE_TYPES as readonly string[]).includes(photo.type.toLowerCase())) {
        return NextResponse.json(
          { success: false, message: "Use a JPEG, PNG, or WebP camera photo." },
          { status: 400 }
        );
      }
      photoBuffer = Buffer.from(await photo.arrayBuffer());
      if (!cashEvidenceBufferIsValid(photoBuffer)) {
        return NextResponse.json(
          { success: false, message: "The selected file is not a supported image." },
          { status: 400 }
        );
      }
      if (
        !process.env.CLOUDINARY_CLOUD_NAME ||
        !process.env.CLOUDINARY_API_KEY ||
        !process.env.CLOUDINARY_API_SECRET
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "Cash photo storage is not configured. Remove the optional photo or ask an administrator to check storage settings.",
          },
          { status: 503 }
        );
      }
    }

    failureStage = "database lookup";
    await connectDB();
    const booking = (await Booking.findOne({ bookingId })
      .select("currentHub startHub")
      .lean()) as { currentHub?: unknown; startHub?: unknown } | null;
    if (booking && !staffCanAccessBooking(session, booking)) {
      return hubForbiddenResponse();
    }

    let upload: Awaited<ReturnType<typeof uploadCashEvidence>> | null = null;
    if (photoBuffer) {
      failureStage = "cash photo upload";
      upload = await uploadCashEvidence(photoBuffer);
      uploadedPublicId = upload.publicId;
    }

    failureStage = "cash transaction";
    const result = await applyStaffBookingPayment({
      bookingId,
      paidAmount: amount,
      collectedBy: session.username,
      paymentAllocation,
      rentalExtensionId: String(form.get("rentalExtensionId") || ""),
      notes: `Yard cash receipt confirmed by ${session.username}.${notes ? ` ${notes}` : ""}`,
      ...(upload ? {
        cashHandoverPhotoPublicId: upload.publicId,
        cashHandoverPhotoVersion: upload.version,
      } : {}),
    });

    if (!result.ok) {
      if (uploadedPublicId) {
        await cloudinary.uploader.destroy(uploadedPublicId, {
          resource_type: "image",
          type: "authenticated",
        });
        uploadedPublicId = "";
      }
      return NextResponse.json(
        { success: false, message: result.message },
        { status: result.status }
      );
    }
    paymentRecorded = true;

    return NextResponse.json({
      success: true,
      data: result,
      message: result.message,
    });
  } catch (error) {
    if (uploadedPublicId && !paymentRecorded) {
      try {
        await cloudinary.uploader.destroy(uploadedPublicId, {
          resource_type: "image",
          type: "authenticated",
        });
      } catch {
        /* Any orphan can be cleaned from the cash-evidence folder. */
      }
    }
    const reference = `CASH-${Date.now().toString(36).toUpperCase()}`;
    console.error("CASH COLLECT ERROR:", { reference, failureStage, error });
    const message = failureStage === "cash photo upload"
      ? `Cash photo could not be saved. No cash was recorded. Please retry or contact support with reference ${reference}.`
      : failureStage === "cash transaction"
        ? `Cash could not be recorded. Check this booking's Transactions before retrying. Reference ${reference}.`
        : `Unable to record cash. Please contact support with reference ${reference}.`;
    return NextResponse.json(
      { success: false, message },
      { status: 500 }
    );
  }
}
