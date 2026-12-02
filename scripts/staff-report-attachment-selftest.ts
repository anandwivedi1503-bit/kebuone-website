import assert from "node:assert/strict";

import cloudinary from "../src/lib/cloudinary";
import { readStaffReportPdf } from "../src/lib/staffReportAttachment";

const originalFetch = globalThis.fetch;
const originalPrivateDownload = cloudinary.utils.private_download_url;
const originalUrl = cloudinary.url;
const requestedUrls: string[] = [];
const expectedPdf = Buffer.from("%PDF-1.4\nEVUDDY staff report self-test\n%%EOF\n");

async function main() {
  try {
    cloudinary.utils.private_download_url = (() => "https://cloudinary.example/private-download") as typeof cloudinary.utils.private_download_url;
    cloudinary.url = (() => "https://cloudinary.example/signed-delivery") as typeof cloudinary.url;
    globalThis.fetch = async (input) => {
      requestedUrls.push(String(input));
      return new Response(expectedPdf, { status: 200, headers: { "content-type": "application/pdf" } });
    };

    const result = await readStaffReportPdf("staff-reports/saima/123e4567-e89b-12d3-a456-426614174000.pdf");
    assert.deepEqual(result, expectedPdf);
    assert.deepEqual(requestedUrls, ["https://cloudinary.example/private-download"]);
    console.log("staff-report-attachment-selftest: ok");
  } finally {
    globalThis.fetch = originalFetch;
    cloudinary.utils.private_download_url = originalPrivateDownload;
    cloudinary.url = originalUrl;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
