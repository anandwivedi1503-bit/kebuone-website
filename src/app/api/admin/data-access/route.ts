import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import AuditLog from "@/models/AuditLog";
import ExternalDataAccess, { EXTERNAL_DATA_SCOPES } from "@/models/ExternalDataAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireSuperAdmin() {
  const gate = await requireAdminDashboards("admin");
  if (gate.error) return { error: gate.error };
  if (!gate.session || gate.session.role !== "super") {
    return {
      error: NextResponse.json(
        { success: false, message: "Only the EVUDDY super admin can manage vendor data access." },
        { status: 403 }
      ),
    };
  }
  return { session: gate.session };
}

export async function GET() {
  const gate = await requireSuperAdmin();
  if (gate.error) return gate.error;
  try {
    await connectDB();
    const rows = await ExternalDataAccess.find({})
      .select("vendorName contactEmail purpose requestedScopes grantedScopes status requestedBy reviewedBy reviewedAt expiresAt tokenPrefix lastUsedAt useCount createdAt")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return NextResponse.json({ success: true, data: rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("EXTERNAL DATA ACCESS LIST:", error);
    return NextResponse.json({ success: false, message: "Could not load vendor data access requests." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const gate = await requireSuperAdmin();
  if (gate.error) return gate.error;
  try {
    const body = await req.json();
    const vendorName = String(body.vendorName || "").trim().slice(0, 120);
    const contactEmail = String(body.contactEmail || "").trim().toLowerCase().slice(0, 160);
    const purpose = String(body.purpose || "").trim().slice(0, 500);
    const requestedScopes: string[] = Array.from(new Set<string>(
      (Array.isArray(body.scopes) ? body.scopes : []).map((scope: unknown) => String(scope))
    ));
    const days = Number(body.expiresInDays);

    if (!vendorName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) || purpose.length < 10) {
      return NextResponse.json(
        { success: false, message: "Enter the vendor, a valid business email, and a clear purpose (at least 10 characters)." },
        { status: 400 }
      );
    }
    if (!requestedScopes.length || requestedScopes.some((scope) => !(EXTERNAL_DATA_SCOPES as readonly string[]).includes(scope))) {
      return NextResponse.json({ success: false, message: "Choose one or more supported data scopes." }, { status: 400 });
    }
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      return NextResponse.json({ success: false, message: "Access expiry must be between 1 and 90 days." }, { status: 400 });
    }

    await connectDB();
    const grant = await ExternalDataAccess.create({
      vendorName,
      contactEmail,
      purpose,
      requestedScopes,
      grantedScopes: [],
      status: "Pending",
      requestedBy: gate.session!.username,
      expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
    });

    try {
      await AuditLog.create({
        actor: gate.session!.username,
        action: "EXTERNAL_DATA_ACCESS_REQUESTED",
        entity: "ExternalDataAccess",
        entityId: String(grant._id),
        detail: `${vendorName}; requested scopes: ${requestedScopes.join(", ")}`,
      });
    } catch (auditError) {
      await ExternalDataAccess.deleteOne({ _id: grant._id });
      throw auditError;
    }

    return NextResponse.json({ success: true, data: grant }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("EXTERNAL DATA ACCESS REQUEST:", error);
    return NextResponse.json({ success: false, message: "Could not record the data access request." }, { status: 500 });
  }
}
