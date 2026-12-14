import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import AuditLog from "@/models/AuditLog";
import ExternalDataAccess from "@/models/ExternalDataAccess";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function POST(req: Request, context: Context) {
  const gate = await requireAdminDashboards("admin");
  if (gate.error) return gate.error;
  if (!gate.session || gate.session.role !== "super") {
    return NextResponse.json({ success: false, message: "Only the EVUDDY super admin can manage vendor data access." }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const body = await req.json();
    const action = String(body.action || "").trim().toLowerCase();
    await connectDB();
    const grant = await ExternalDataAccess.findById(id);
    if (!grant) return NextResponse.json({ success: false, message: "Data access request not found." }, { status: 404 });

    let rawToken = "";
    if (action === "approve") {
      if (grant.status !== "Pending" || !grant.requestedScopes.length || grant.expiresAt <= new Date()) {
        return NextResponse.json({ success: false, message: "Only an unexpired pending request can be approved." }, { status: 409 });
      }
      rawToken = `evd_live_${randomBytes(32).toString("base64url")}`;
      grant.status = "Approved";
      grant.grantedScopes = [...grant.requestedScopes];
      grant.reviewedBy = gate.session.username;
      grant.reviewedAt = new Date();
      grant.tokenPrefix = rawToken.slice(0, 20);
      grant.tokenHash = createHash("sha256").update(rawToken).digest("hex");
    } else if (action === "reject") {
      if (grant.status !== "Pending") return NextResponse.json({ success: false, message: "Only pending requests can be rejected." }, { status: 409 });
      grant.status = "Rejected";
      grant.reviewedBy = gate.session.username;
      grant.reviewedAt = new Date();
    } else if (action === "revoke") {
      if (grant.status !== "Approved") return NextResponse.json({ success: false, message: "Only active access can be revoked." }, { status: 409 });
      grant.status = "Revoked";
      grant.reviewedBy = gate.session.username;
      grant.reviewedAt = new Date();
      grant.tokenHash = "";
      grant.tokenPrefix = "";
    } else {
      return NextResponse.json({ success: false, message: "Choose approve, reject, or revoke." }, { status: 400 });
    }

    await grant.save();
    try {
      await AuditLog.create({
        actor: gate.session.username,
        action: `EXTERNAL_DATA_ACCESS_${action.toUpperCase()}D`,
        entity: "ExternalDataAccess",
        entityId: String(grant._id),
        detail: `${grant.vendorName}; scopes: ${(grant.grantedScopes || grant.requestedScopes).join(", ")}`,
      });
    } catch (auditError) {
      if (action === "approve") {
        grant.status = "Pending";
        grant.grantedScopes = [];
        grant.reviewedBy = "";
        grant.reviewedAt = undefined;
        grant.tokenHash = "";
        grant.tokenPrefix = "";
        await grant.save();
      }
      throw auditError;
    }

    return NextResponse.json({
      success: true,
      data: {
        _id: String(grant._id),
        status: grant.status,
        vendorName: grant.vendorName,
        grantedScopes: grant.grantedScopes,
        expiresAt: grant.expiresAt,
        tokenPrefix: grant.tokenPrefix,
        ...(rawToken ? { token: rawToken } : {}),
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("EXTERNAL DATA ACCESS UPDATE:", error);
    return NextResponse.json({ success: false, message: "Could not update vendor data access." }, { status: 500 });
  }
}
