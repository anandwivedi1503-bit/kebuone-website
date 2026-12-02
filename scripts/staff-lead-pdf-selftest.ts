import assert from "node:assert/strict";
import { Readable } from "node:stream";

import { createStaffLeadPdfStreamFromCursor } from "../src/lib/staffLeadPdf";

async function* leadRecords() {
  yield {
    leadId: "GW-TEST-001",
    workerName: "Test Rider",
    phone: "9000000000",
    platform: "Blinkit",
    vehicleType: "EV Scooter",
    workerLocation: "Lucknow",
    area: "Gomti Nagar",
    interested: "Yes",
    budgetPreference: "Daily",
    status: "New",
    createdBy: "sales.test",
    createdAt: new Date("2026-12-02T10:00:00+05:30"),
  };
}

async function main() {
  const document = createStaffLeadPdfStreamFromCursor({
    title: "EVUDDY Gig-worker Leads",
    employeeName: "Sales Test",
    leadCount: 1,
  }, leadRecords());
  const pdf = Buffer.from(await new Response(Readable.toWeb(document) as unknown as BodyInit).arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(pdf.length > 1000, "PDF output should include a rendered report body");
  console.log("staff-lead-pdf-selftest: ok");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
