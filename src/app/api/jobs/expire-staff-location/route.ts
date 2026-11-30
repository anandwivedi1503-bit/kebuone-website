import { NextResponse } from "next/server";

import { connectDB } from "@/lib/mongodb";
import { providedSecretMatches } from "@/lib/timingSafe";
import StaffShift from "@/models/StaffShift";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!providedSecretMatches(process.env.CRON_SECRET || "", req.headers.get("x-cron-secret") || "")) {
    return NextResponse.json({ success: false, message: "Unauthorized." }, { status: 401 });
  }
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  await connectDB();
  const [start, end] = await Promise.all([
    StaffShift.updateMany(
      { startLocationStatus: "CAPTURED", "startLocation.capturedAt": { $lt: cutoff } },
      { $unset: { "startLocation.latitude": 1, "startLocation.longitude": 1, "startLocation.accuracyMeters": 1, "startLocation.capturedAt": 1 }, $set: { startLocationStatus: "EXPIRED" } }
    ),
    StaffShift.updateMany(
      { endLocationStatus: "CAPTURED", "endLocation.capturedAt": { $lt: cutoff } },
      { $unset: { "endLocation.latitude": 1, "endLocation.longitude": 1, "endLocation.accuracyMeters": 1, "endLocation.capturedAt": 1 }, $set: { endLocationStatus: "EXPIRED" } }
    ),
  ]);
  return NextResponse.json({ success: true, startLocationsExpired: start.modifiedCount, endLocationsExpired: end.modifiedCount });
}
