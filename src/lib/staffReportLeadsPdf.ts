import StaffLead from "@/models/StaffLead";
import { createStaffLeadPdfFromCursor, type StaffLeadPdfRecord } from "@/lib/staffLeadPdf";
import { istDateKey, istDateRange } from "@/lib/staffLeadPeriod";

export async function buildStaffReportLeadsPdf(input: {
  username: string;
  employeeName: string;
  periodStart: Date;
  periodEnd: Date;
}) {
  const from = istDateKey(input.periodStart);
  const to = istDateKey(input.periodEnd);
  const range = istDateRange(from, to);
  if (!range) throw new Error("The report has an invalid date range.");
  const query = { createdBy: input.username, isDeleted: { $ne: true }, createdAt: range };
  const count = await StaffLead.countDocuments(query);
  const cursor = StaffLead.find(query)
    .select("leadId workerName phone platform vehicleType workerLocation area interested budgetPreference followUpAt remarks status createdBy createdByName createdAt")
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  const pdf = await createStaffLeadPdfFromCursor({
    title: "EVUDDY Gig-worker Lead Report",
    employeeName: input.employeeName,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    leadCount: count,
  }, cursor.cursor({ batchSize: 500 }) as unknown as AsyncIterable<StaffLeadPdfRecord>);
  return {
    count,
    leadsPdf: {
      filename: `evuddy-gig-worker-leads-${input.username}-${from}-to-${to}.pdf`,
      contentBase64: pdf.toString("base64"),
    },
  };
}
