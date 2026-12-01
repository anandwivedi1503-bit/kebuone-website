import { NextResponse } from "next/server";
import { Readable } from "node:stream";

import { requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { connectDB } from "@/lib/mongodb";
import { canManageStaffOperations, isSalesStaff } from "@/lib/staffOpsAccess";
import StaffLead from "@/models/StaffLead";
import { createStaffLeadPdfStreamFromCursor, type StaffLeadPdfRecord } from "@/lib/staffLeadPdf";
import { istDateRange } from "@/lib/staffLeadPeriod";

export const runtime = "nodejs";

function csvCell(value: unknown) {
  let text = String(value ?? "");
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export async function GET(req: Request) {
  const gate = await requireAdminDashboards("staffops");
  if (gate.error) return gate.error;
  if (!gate.session) return unauthorizedResponse();
  if (!canManageStaffOperations(gate.session) && !isSalesStaff(gate.session)) {
    return NextResponse.json({ success: false, message: "Gig-worker lead exports are limited to Sales and Helpdesk/admin accounts." }, { status: 403 });
  }

  await connectDB();
  const url = new URL(req.url);
  const query: Record<string, unknown> = { isDeleted: { $ne: true } };
  if (isSalesStaff(gate.session) && !canManageStaffOperations(gate.session)) query.createdBy = gate.session.username;
  const from = String(url.searchParams.get("from") || "");
  const to = String(url.searchParams.get("to") || "");
  const hasPeriod = Boolean(from || to);
  const range = hasPeriod ? istDateRange(from, to) : null;
  if (hasPeriod && !range) return NextResponse.json({ success: false, message: "Choose a valid report date range." }, { status: 400 });
  if (range) query.createdAt = range;
  const format = url.searchParams.get("format")?.toLowerCase();
  if (format === "pdf") {
    const leadCount = await StaffLead.countDocuments(query);
    const cursor = StaffLead.find(query)
      .select("leadId workerName phone platform vehicleType workerLocation area interested budgetPreference followUpAt remarks status createdBy createdByName createdAt")
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .cursor({ batchSize: 500 });
    const doc = createStaffLeadPdfStreamFromCursor({
      title: hasPeriod ? "EVUDDY Gig-worker Leads" : "EVUDDY Gig-worker Leads — All Records",
      employeeName: gate.session.displayName || gate.session.username,
      periodStart: range ? new Date(`${from}T00:00:00+05:30`) : undefined,
      periodEnd: range ? new Date(`${to}T00:00:00+05:30`) : undefined,
      leadCount,
    }, cursor as unknown as AsyncIterable<StaffLeadPdfRecord>);
    return new NextResponse(Readable.toWeb(doc) as ReadableStream<Uint8Array>, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="evuddy-gig-worker-leads${hasPeriod ? `-${from}-to-${to}` : ""}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }
  const cursor = StaffLead.find(query)
    .select("leadId workerName phone platform vehicleType interested budgetPreference workerLocation area capturedForDate followUpAt remarks status createdBy createdByName createdAt")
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
            "Interested", "Gig-worker location", "Assigned sales area", "Budget / rental preference", "Follow-up date", "Status", "Remarks",
          ].map(csvCell).join(",") + "\r\n"));
          return;
        }
        const row = await cursor.next();
        if (!row) {
          controller.close();
          await cursor.close().catch(() => undefined);
          return;
        }
        const line = [row.leadId, row.capturedForDate, row.createdAt, row.createdByName || row.createdBy, row.createdBy, row.workerName, row.phone, row.platform, row.vehicleType, row.interested, row.workerLocation, row.area, row.budgetPreference, row.followUpAt, row.status, row.remarks]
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
