import { NextResponse } from "next/server";

import cloudinary from "@/lib/cloudinary";
import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { canManageStaffOperations } from "@/lib/staffOpsAccess";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const ALLOWED_AUDIO = new Set(["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg", "audio/wav", "audio/x-m4a"]);

export async function POST(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session)) return NextResponse.json({ success: false, message: "Only Helpdesk or super admin can upload voice messages." }, { status: 403 });
  if (!(await rateLimitAllowed(`staff-audio:${gate.session.username}:${clientIp(req)}`, 20, 60 * 60 * 1000))) return NextResponse.json({ success: false, message: "Voice upload limit reached. Try again later." }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size < 1 || file.size > MAX_AUDIO_BYTES) return NextResponse.json({ success: false, message: "Choose a voice recording under 5 MB." }, { status: 400 });
  const mime = file.type.toLowerCase().split(";")[0];
  if (!ALLOWED_AUDIO.has(mime)) return NextResponse.json({ success: false, message: "Use a supported audio recording format." }, { status: 415 });
  const buffer = Buffer.from(await file.arrayBuffer());
  const signatureOkay = (mime === "audio/webm" && buffer.length > 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    || (mime === "audio/ogg" && buffer.subarray(0, 4).toString() === "OggS")
    || ((mime === "audio/mp4" || mime === "audio/x-m4a") && buffer.length > 12 && buffer.subarray(4, 8).toString() === "ftyp")
    || ((mime === "audio/mpeg" && buffer.length > 2 && buffer[0] === 0xff) || (mime === "audio/wav" && buffer.length > 12 && buffer.subarray(0, 4).toString() === "RIFF"));
  if (!signatureOkay) return NextResponse.json({ success: false, message: "The recording file could not be verified. Record again and retry." }, { status: 400 });
  try {
    const upload = await new Promise<{ public_id: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({ folder: "staff-messages", resource_type: "video", format: "webm", type: "authenticated" }, (error, result) => {
        if (error || !result?.public_id) reject(error || new Error("Upload failed"));
        else resolve({ public_id: result.public_id });
      });
      stream.end(buffer);
    });
    return NextResponse.json({ success: true, data: { publicId: upload.public_id } }, { status: 201 });
  } catch (error) {
    console.error("STAFF VOICE UPLOAD ERROR:", error);
    return NextResponse.json({ success: false, message: "Voice upload failed. Check storage configuration and try again." }, { status: 502 });
  }
}
