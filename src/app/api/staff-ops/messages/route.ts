import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import AdminStaff from "@/models/AdminStaff";
import StaffMessage from "@/models/StaffMessage";

export const runtime = "nodejs";

export async function GET() {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session) && !isSalesStaff(gate.session)) return NextResponse.json({ success: false, message: "Messages are available only to Sales employees and Helpdesk/admin." }, { status: 403 });
  await connectDB();
  const query = canManageStaffOperations(gate.session)
    ? { fromUsername: gate.session.username }
    : { toUsername: gate.session.username };
  const rows = await StaffMessage.find(query).sort({ createdAt: -1 }).limit(100).lean();
  const data = rows.map((row) => ({ ...row, audioUrl: row.audioPublicId ? `/api/staff-ops/messages/${row._id}/audio` : "" }));
  return NextResponse.json({ success: true, data });
}

export async function POST(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session)) return NextResponse.json({ success: false, message: "Only Helpdesk or super admin can message Sales employees." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const toUsername = String(body.toUsername || "").trim().toLowerCase().slice(0, 40);
  const messageText = String(body.text || "").trim().slice(0, 1500);
  const audioPublicId = String(body.audioPublicId || "").trim().slice(0, 300);
  if (!toUsername || (!messageText && !audioPublicId)) return NextResponse.json({ success: false, message: "Choose a Sales employee and enter text or attach a voice recording." }, { status: 400 });
  if (audioPublicId && (!audioPublicId.startsWith("staff-messages/") || audioPublicId.includes("..") || audioPublicId.includes("\\"))) return NextResponse.json({ success: false, message: "Voice messages must use the approved EVUDDY upload." }, { status: 400 });
  await connectDB();
  const [recipient, sender] = await Promise.all([
    AdminStaff.findOne({ username: toUsername, isActive: true, staffRole: "staff", department: { $regex: "(^|\\s)sales(\\s|$)", $options: "i" } }).select("username").lean(),
    AdminStaff.findOne({ username: gate.session.username }).select("displayName").lean() as Promise<{ displayName?: string } | null>,
  ]);
  if (!recipient) return NextResponse.json({ success: false, message: "Choose an active Sales employee." }, { status: 404 });
  const message = await StaffMessage.create({ fromUsername: gate.session.username, fromDisplayName: sender?.displayName || gate.session.displayName || gate.session.username, toUsername, text: messageText, audioPublicId });
  return NextResponse.json({ success: true, data: { id: message._id } }, { status: 201 });
}
