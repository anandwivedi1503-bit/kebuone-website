import { randomUUID } from "node:crypto";

import cloudinary from "@/lib/cloudinary";

const MAX_REPORT_PDF_BYTES = 4 * 1024 * 1024;
const PDF_SIGNATURE = Buffer.from("%PDF-");

export type StoredStaffReportAttachment = {
  publicId: string;
  fileName: string;
  sizeBytes: number;
  contentBase64: string;
};

function safeFileName(value: string) {
  const base = value.split(/[\\/]/).pop()?.trim() || "employee-report.pdf";
  const safe = base.replace(/[^a-zA-Z0-9._ -]+/g, "_").replace(/\s+/g, " ").slice(0, 160);
  return safe.toLowerCase().endsWith(".pdf") ? safe : `${safe || "employee-report"}.pdf`;
}

function isPdf(buffer: Buffer) {
  return buffer.length >= PDF_SIGNATURE.length && buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE);
}

export async function storeStaffReportPdfBuffer(input: { buffer: Buffer; fileName: string; username: string }): Promise<StoredStaffReportAttachment> {
  const { buffer, fileName, username } = input;
  if (buffer.length < 1 || buffer.length > MAX_REPORT_PDF_BYTES) {
    throw new Error("Attach a PDF smaller than 4 MB.");
  }
  if (!isPdf(buffer)) {
    throw new Error("The uploaded file is not a valid PDF.");
  }

  const owner = username.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40) || "staff";
  const publicId = `${randomUUID()}.pdf`;
  await new Promise<void>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      folder: `staff-reports/${owner}`,
      public_id: publicId,
      resource_type: "raw",
      type: "authenticated",
      overwrite: false,
      use_filename: false,
      unique_filename: false,
    }, (error) => error ? reject(error) : resolve());
    stream.end(buffer);
  });

  return {
    publicId: `staff-reports/${owner}/${publicId}`,
    fileName: safeFileName(fileName),
    sizeBytes: buffer.length,
    contentBase64: buffer.toString("base64"),
  };
}

export async function storeStaffReportPdf(file: File, username: string): Promise<StoredStaffReportAttachment> {
  if (file.size < 1 || file.size > MAX_REPORT_PDF_BYTES) {
    throw new Error("Attach a PDF smaller than 4 MB.");
  }
  if (file.type && file.type !== "application/pdf") {
    throw new Error("Only PDF report attachments are accepted.");
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length !== file.size) {
    throw new Error("The uploaded file is not a valid PDF.");
  }
  return storeStaffReportPdfBuffer({ buffer, fileName: file.name, username });
}

export async function readStaffReportPdf(publicId: string) {
  if (!/^staff-reports\/[a-z0-9_-]{1,40}\/[a-f0-9-]{36}\.pdf$/i.test(publicId)) {
    throw new Error("Report attachment not found.");
  }
  const urls = [
    cloudinary.utils.private_download_url(publicId, "pdf", {
      resource_type: "raw",
      type: "authenticated",
      expires_at: Math.floor(Date.now() / 1000) + 60,
    }),
    cloudinary.url(publicId, {
      resource_type: "raw",
      type: "authenticated",
      secure: true,
      sign_url: true,
    }),
  ];
  for (const url of urls) {
    try {
      const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (!response.ok || !response.body) continue;
      const declaredSize = Number(response.headers.get("content-length"));
      if (Number.isFinite(declaredSize) && declaredSize > MAX_REPORT_PDF_BYTES) {
        throw new Error("Stored report attachment exceeds the allowed size.");
      }
      const reader = response.body.getReader();
      const chunks: Buffer[] = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_REPORT_PDF_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new Error("Stored report attachment exceeds the allowed size.");
        }
        chunks.push(Buffer.from(value));
      }
      const buffer = Buffer.concat(chunks, size);
      if (isPdf(buffer)) return buffer;
    } catch (error) {
      if (error instanceof Error && error.message.includes("exceeds the allowed size")) throw error;
      console.error("STAFF REPORT PDF PROVIDER READ ATTEMPT FAILED:", error);
    }
  }
  throw new Error("Report attachment could not be loaded from secure object storage.");
}

export async function deleteStaffReportPdf(publicId: string) {
  if (!/^staff-reports\/[a-z0-9_-]{1,40}\/[a-f0-9-]{36}\.pdf$/i.test(publicId)) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "raw", type: "authenticated" });
  } catch (error) {
    console.error("STAFF REPORT ATTACHMENT CLEANUP FAILED:", error);
  }
}
