import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

import { connectDB } from "@/lib/mongodb";
import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import StaffLead from "@/models/StaffLead";
import AdminStaff from "@/models/AdminStaff";
import { istDateRange } from "@/lib/staffLeadPeriod";

export const runtime = "nodejs";

const LEAD_STATUSES = ["NEW", "CONTACTED", "FOLLOW_UP", "CONVERTED", "NOT_INTERESTED"];
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function clean(value: unknown, max: number) {
  return String(value ?? "").trim().slice(0, max);
}

function normalizePhone(value: unknown) {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  return digits;
}

export async function GET(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session) && !isSalesStaff(gate.session)) {
    return NextResponse.json({ success: false, message: "Gig-worker leads are limited to Sales and Helpdesk/admin accounts." }, { status: 403 });
  }

  const url = new URL(req.url);
  const page = Math.max(1, Math.floor(Number(url.searchParams.get("page")) || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || 25)));
  const query: Record<string, unknown> = { isDeleted: { $ne: true } };
  if (isSalesStaff(gate.session) && !canManageStaffOperations(gate.session)) query.createdBy = gate.session.username;
  else if (url.searchParams.get("owner")) query.createdBy = clean(url.searchParams.get("owner"), 40);

  const status = clean(url.searchParams.get("status"), 32).toUpperCase();
  if (LEAD_STATUSES.includes(status)) query.status = status;
  const summaryMode = url.searchParams.get("summary") === "period";
  if (summaryMode) {
    if (!isSalesStaff(gate.session) || !query.createdBy) {
      return NextResponse.json({ success: false, message: "Period lead totals are available to Sales employees for their own records." }, { status: 403 });
    }
    const range = istDateRange(clean(url.searchParams.get("from"), 10), clean(url.searchParams.get("to"), 10));
    if (!range) return NextResponse.json({ success: false, message: "Choose a valid report date range." }, { status: 400 });
    await connectDB();
    const count = await StaffLead.countDocuments({ ...query, createdAt: range });
    return NextResponse.json({ success: true, data: { count } });
  }
  const search = clean(url.searchParams.get("q"), 100);
  if (search) {
    const safe = new RegExp(escapeRegex(search), "i");
    query.$or = [{ workerName: safe }, { phone: safe }, { area: safe }, { workerLocation: safe }, { platform: safe }];
  }

  await connectDB();
  const rows = await StaffLead.find(query)
    .select("leadId workerName phone platform vehicleType interested budgetPreference workerLocation area capturedForDate followUpAt remarks status createdBy createdByName createdAt")
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit + 1)
    .lean();
  const hasMore = rows.length > limit;

  return NextResponse.json({
    success: true,
    data: hasMore ? rows.slice(0, limit) : rows,
    pagination: { page, limit, hasMore },
  });
}

export async function POST(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!isSalesStaff(gate.session)) {
    return NextResponse.json({ success: false, message: "Only Sales employees can add gig-worker leads." }, { status: 403 });
  }

  const parsedBody = await req.json().catch(() => ({}));
  const body = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody)
    ? parsedBody as Record<string, unknown>
    : {};
  const workerName = clean(body.workerName, 80);
  const phone = normalizePhone(body.phone);
  const platform = clean(body.platform, 40);
  const vehicleType = "EV Scooter";
  const workerLocation = clean(body.workerLocation, 120);
  const interested = clean(body.interested, 8);
  const budgetPreference = clean(body.budgetPreference, 120);
  const remarks = clean(body.remarks, 1000);
  const followUpInput = clean(body.followUpAt, 40);
  const followUpAt = followUpInput ? new Date(followUpInput) : null;

  if (!workerName || !/^[6-9]\d{9}$/.test(phone) || !platform || !workerLocation || !["Yes", "No"].includes(interested)) {
    return NextResponse.json(
      { success: false, message: "Enter a name, valid Indian mobile number, platform, gig-worker location, and interest choice." },
      { status: 400 }
    );
  }
  if (followUpInput && (!followUpAt || !Number.isFinite(followUpAt.getTime()))) {
    return NextResponse.json({ success: false, message: "Enter a valid follow-up date." }, { status: 400 });
  }

  await connectDB();
  const owner = await AdminStaff.findOne({ username: gate.session.username, isActive: true })
    .select("workArea")
    .lean() as { workArea?: string } | null;
  if (!owner) return NextResponse.json({ success: false, message: "Sales profile not found." }, { status: 403 });
  const assignedArea = clean(owner.workArea, 120);
  if (!assignedArea) return NextResponse.json({ success: false, message: "Ask Helpdesk to assign your work area before adding gig-worker leads." }, { status: 409 });
  const existing = await StaffLead.findOne({ phone, isDeleted: { $ne: true } })
    .select("leadId createdBy status")
    .lean();
  if (existing) {
    return NextResponse.json(
      {
        success: false,
        duplicate: true,
        message: "A lead with this mobile number already exists. Ask an admin to review the existing record before adding it again.",
      },
      { status: 409 }
    );
  }

  let lead;
  try {
    lead = await StaffLead.create({
      leadId: `GW-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 6).toUpperCase()}`,
      workerName,
      phone,
      platform,
      vehicleType,
      interested,
      workerLocation,
      area: assignedArea,
      capturedForDate: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()),
      budgetPreference,
      followUpAt,
      remarks,
      createdBy: gate.session.username,
      createdByName: gate.session.displayName || gate.session.username,
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return NextResponse.json({ success: false, duplicate: true, message: "This mobile number has already been registered." }, { status: 409 });
    }
    throw error;
  }

  return NextResponse.json({ success: true, data: { leadId: lead.leadId } }, { status: 201 });
}
