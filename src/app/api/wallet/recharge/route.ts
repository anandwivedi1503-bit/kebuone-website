import { NextResponse } from "next/server";

import { requireAdminDashboards } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";

export async function POST() {
  const gate = await requireAdminDashboards(...API_DASHBOARDS.walletWrite);
  if (gate.error) return gate.error;

  return NextResponse.json(
    {
      success: false,
      message:
        "Wallet tracks refundable security-deposit holds. Do not recharge. Refund deposits and cancelled/failed bookings from Refunds via Razorpay.",
    },
    { status: 400 }
  );
}
