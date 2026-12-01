import { NextResponse } from "next/server";
import mongoose from "mongoose";

import cloudinary from "@/lib/cloudinary";
import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import StaffMessage from "@/models/StaffMessage";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session) && !isSalesStaff(gate.session)) return NextResponse.json({ success: false, message: "Messages are available only to Sales employees and Helpdesk/admin." }, { status: 403 });
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, message: "Voice note not found." }, { status: 404 });
  await connectDB();
  const query = canManageStaffOperations(gate.session)
    ? { _id: id, fromUsername: gate.session.username }
    : { _id: id, toUsername: gate.session.username };
  const message = await StaffMessage.findOne(query).select("audioPublicId").lean() as { audioPublicId?: string } | null;
  if (!message?.audioPublicId) return NextResponse.json({ success: false, message: "Voice note not found." }, { status: 404 });
  const url = cloudinary.url(message.audioPublicId, { resource_type: "video", type: "authenticated", sign_url: true, secure: true, format: "webm" });
  try {
    const audio = await fetch(url, { cache: "no-store" });
    if (!audio.ok || !audio.body) return NextResponse.json({ success: false, message: "Voice note is temporarily unavailable." }, { status: 502 });
    return new NextResponse(audio.body, { status: 200, headers: {
      "Content-Type": audio.headers.get("content-type") || "audio/webm",
      "Content-Disposition": "inline; filename=evuddy-voice-note.webm",
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      ...(audio.headers.get("content-length") ? { "Content-Length": audio.headers.get("content-length")! } : {}),
    } });
  } catch (error) {
    console.error("STAFF VOICE DELIVERY ERROR:", error);
    return NextResponse.json({ success: false, message: "Voice note is temporarily unavailable." }, { status: 502 });
  }
}
