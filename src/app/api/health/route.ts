import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { ensureScaleIndexes } from "@/lib/ensureScaleIndexes";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";
import { readJobHeartbeat } from "@/lib/jobHeartbeat";

export async function GET(req: Request) {
  try {
    if (!(await rateLimitAllowed(`health:${clientIp(req)}`, 120, 60 * 1000))) {
      return NextResponse.json(
        {
          success: false,
          database: false,
          message: "Too many health checks.",
        },
        { status: 429 }
      );
    }

    await connectDB();
    const scaleIndexes = await ensureScaleIndexes();
    const unpaidJob = await readJobHeartbeat("unpaidSweep").catch(() => null);

    return NextResponse.json({
      success: true,
      database: mongoose.connection.readyState === 1,
      scaleIndexes,
      timestamp: new Date(),
      unpaidJob,
    });
  } catch {
    return NextResponse.json(
      {
        success: false,
        database: false,
      },
      { status: 500 }
    );
  }
}
