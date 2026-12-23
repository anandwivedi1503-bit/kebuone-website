import { NextResponse } from "next/server";

import { API_DASHBOARDS } from "@/lib/adminCan";
import { getAdminSession, sessionHasAnyDashboard, unauthorizedResponse } from "@/lib/adminAuth";
import cloudinary from "@/lib/cloudinary";
import { connectDB } from "@/lib/mongodb";
import { idInScopeFilter, scopedRiderIds } from "@/lib/staffHubScope";
import Rider from "@/models/Rider";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await getAdminSession();
  if (!sessionHasAnyDashboard(session, ...API_DASHBOARDS.ridersRead)) {
    return unauthorizedResponse();
  }

  const { searchParams } = new URL(req.url);
  const riderId = String(searchParams.get("riderId") || "").trim().toUpperCase();
  const slot = String(searchParams.get("slot") || "").trim();
  if (!riderId || !["1", "2"].includes(slot)) {
    return NextResponse.json({ success: false, message: "Reference document not found." }, { status: 404 });
  }

  try {
    await connectDB();
    const scopedRiders = await scopedRiderIds(session);
    const rider = await Rider.findOne({
      riderId,
      ...idInScopeFilter("riderId", scopedRiders),
      $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
    }).select(slot === "1" ? "reference1DocumentPublicId" : "reference2DocumentPublicId").lean<{
      reference1DocumentPublicId?: string;
      reference2DocumentPublicId?: string;
    } | null>();
    const publicId = slot === "1" ? rider?.reference1DocumentPublicId : rider?.reference2DocumentPublicId;
    if (!publicId || !publicId.startsWith("kebuone/kyc/reference-documents/")) {
      return NextResponse.json({ success: false, message: "Reference document not found." }, { status: 404 });
    }

    const signedUrl = cloudinary.url(publicId, {
      resource_type: "image",
      type: "authenticated",
      secure: true,
      sign_url: true,
    });
    const document = await fetch(signedUrl, { cache: "no-store" });
    if (!document.ok || !document.body) {
      return NextResponse.json({ success: false, message: "Reference document is temporarily unavailable." }, { status: 502 });
    }

    return new Response(document.body, {
      status: 200,
      headers: {
        "Content-Type": document.headers.get("content-type") || "application/octet-stream",
        "Content-Disposition": "inline; filename=reference-document",
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("REFERENCE DOCUMENT VIEW ERROR:", error);
    return NextResponse.json({ success: false, message: "Reference document is temporarily unavailable." }, { status: 500 });
  }
}
