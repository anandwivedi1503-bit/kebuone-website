import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { listRiderSafetyForAdmin } from "@/lib/riderSafetyOps";
import { parseListQuery } from "@/lib/listQuery";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const gate = await requireAdminDashboards(...API_DASHBOARDS.iot);
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  const session = gate.session;

  if (!(await rateLimitAllowed(`admin-safety:${session.username}`, 60, 60 * 1000))) {
    return NextResponse.json(
      { success: false, message: "Please wait a moment." },
      { status: 429 }
    );
  }
  if (!(await rateLimitAllowed(`admin-safety-ip:${clientIp(req)}`, 120, 60 * 1000))) {
    return NextResponse.json(
      { success: false, message: "Please wait a moment." },
      { status: 429 }
    );
  }

  try {
    const payload = await listRiderSafetyForAdmin(session, parseListQuery(req));
    return NextResponse.json(payload);
  } catch (error) {
    console.error("ADMIN RIDER SAFETY:", error);
    return NextResponse.json(
      { success: false, message: "Rider safety feed unavailable." },
      { status: 500 }
    );
  }
}
