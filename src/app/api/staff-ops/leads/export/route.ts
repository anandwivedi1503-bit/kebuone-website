import { NextResponse } from "next/server";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import StaffLead from "@/models/StaffLead";

export const runtime = "nodejs";

function csvCell(value: unknown) {
  let text = String(value ?? "");
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export async function GET() {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session) && !isSalesStaff(gate.session)) {
    return NextResponse.json({ success: false, message: "Gig-worker lead exports are limited to Sales and Helpdesk/admin accounts." }, { status: 403 });
  }

  await connectDB();
  const query: Record<string, unknown> = { isDeleted: { $ne: true } };
  if (isSalesStaff(gate.session) && !canManageStaffOperations(gate.session)) query.createdBy = gate.session.username;
  const cursor = StaffLead.find(query)
    .select("leadId workerName phone platform vehicleType interested budgetPreference area capturedForDate followUpAt remarks status createdBy createdByName createdAt")
    .sort({ createdAt: 1, _id: 1 })
    .lean()
    .cursor({ batchSize: 500 });
  const encoder = new TextEncoder();
  let headerPending = true;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (headerPending) {
          headerPending = false;
          controller.enqueue(encoder.encode("\uFEFF" + [
            "Lead ID", "Date (IST)", "Submitted at", "Employee name", "Employee login", "Gig worker", "Mobile", "Platform", "Vehicle type",
            "Interested", "Area", "Budget / rental preference", "Follow-up date", "Status", "Remarks",
          ].map(csvCell).join(",") + "\r\n"));
          return;
        }
        const row = await cursor.next();
        if (!row) {
          controller.close();
          await cursor.close().catch(() => undefined);
          return;
        }
        const line = [row.leadId, row.capturedForDate, row.createdAt, row.createdByName || row.createdBy, row.createdBy, row.workerName, row.phone, row.platform, row.vehicleType, row.interested, row.area, row.budgetPreference, row.followUpAt, row.status, row.remarks]
          .map(csvCell).join(",") + "\r\n";
        controller.enqueue(encoder.encode(line));
      } catch (error) {
        console.error("STAFF LEAD EXPORT ERROR:", error);
        controller.error(error);
        await cursor.close().catch(() => undefined);
      }
    },
    async cancel() { await cursor.close().catch(() => undefined); },
  });
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="evuddy-gig-worker-leads.csv"',
      "Cache-Control": "no-store",
    },
  });
}
