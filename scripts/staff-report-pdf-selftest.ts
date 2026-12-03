import assert from "node:assert/strict";

import { createStaffReportPdf, staffReportPdfFileName } from "../src/lib/staffReportPdf";

async function main() {
  const report = {
    reportType: "DAILY",
    periodStart: new Date("2026-12-02T00:00:00+05:30"),
    periodEnd: new Date("2026-12-02T23:59:59+05:30"),
    submittedAt: new Date("2026-12-02T17:45:39+05:30"),
    username: "sales.one",
    department: "Sales",
    summary: "Completed the daily field visits. कार्य रिपोर्ट तैयार है.",
    blockers: "Fhtg\u0000\u0001 📍",
    gigWorkerLeadCount: 28,
    reviewStatus: "SUBMITTED",
  };
  const pdf = await createStaffReportPdf(report, "Sanjay Kumar");
  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(pdf.length > 1000, "staff report PDF should contain a rendered report body");
  assert.equal(staffReportPdfFileName(report), "evuddy-daily-report-sales_one-2026-12-02.pdf");
  assert.match(staffReportPdfFileName({ ...report, periodStart: "invalid" }), /undated\.pdf$/);
  console.log("staff-report-pdf-selftest: ok");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
