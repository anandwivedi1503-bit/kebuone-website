import { NextResponse } from "next/server";

import cloudinary from "@/lib/cloudinary";
import { adminAuth } from "@/lib/firebaseAdmin";
import { clientIp, rateLimitAllowed } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const MAX_BASE64_LENGTH =
  Math.ceil((MAX_FILE_SIZE * 4) / 3) + 1000;

const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
];

function normalizeMimeType(value: string): string {
  const mimeType = value.toLowerCase();

  if (mimeType === "image/jpg") {
    return "image/jpeg";
  }

  if (mimeType === "image/heif") {
    return "image/heic";
  }

  return mimeType;
}

function detectFileType(
  buffer: Buffer
): string | null {
  if (
    buffer.length >= 4 &&
    buffer.subarray(0, 4).toString() === "%PDF"
  ) {
    return "application/pdf";
  }

  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }

  if (
    buffer.length >= 8 &&
    buffer
      .subarray(0, 8)
      .equals(
        Buffer.from([
          0x89,
          0x50,
          0x4e,
          0x47,
          0x0d,
          0x0a,
          0x1a,
          0x0a,
        ])
      )
  ) {
    return "image/png";
  }

  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString() === "RIFF" &&
    buffer.subarray(8, 12).toString() === "WEBP"
  ) {
    return "image/webp";
  }

  if (buffer.length >= 12 && buffer.subarray(4, 8).toString() === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii").toLowerCase();
    if (
      brand.startsWith("heic") ||
      brand.startsWith("heix") ||
      brand.startsWith("hevc") ||
      brand.startsWith("hevx") ||
      brand.startsWith("mif1") ||
      brand.startsWith("msf1")
    ) {
      return "image/heic";
    }
  }

  return null;
}

export async function POST(req: Request) {
  try {
    if (!(await rateLimitAllowed(`upload:${clientIp(req)}`, 20, 10 * 60 * 1000))) {
      return NextResponse.json(
        { success: false, error: "Too many uploads. Please try again later." },
        { status: 429 }
      );
    }

    const contentType = req.headers.get("content-type") || "";
    let firebaseIdToken = "";
    let purpose = "kyc-document";
    let buffer: Buffer | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      firebaseIdToken = String(form.get("firebaseIdToken") || "").trim();
      purpose = String(form.get("purpose") || "kyc-document").trim();
      const uploaded = form.get("file");

      if (!(uploaded instanceof File) || uploaded.size < 1) {
        return NextResponse.json(
          { success: false, error: "No file received." },
          { status: 400 }
        );
      }

      if (uploaded.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { success: false, error: "File size exceeds 5 MB." },
          { status: 413 }
        );
      }

      buffer = Buffer.from(await uploaded.arrayBuffer());
    } else {
      const body = await req.json();
      firebaseIdToken = String(body.firebaseIdToken || "").trim();
      purpose = String(body.purpose || "kyc-document").trim();
      const file = body.file;

      if (
        typeof file !== "string" ||
        !file.startsWith("data:")
      ) {
        return NextResponse.json(
          { success: false, error: "Invalid file format." },
          { status: 400 }
        );
      }

      const matches = file.match(/^data:([^;]+);base64,(.+)$/);

      if (!matches) {
        return NextResponse.json(
          { success: false, error: "Invalid Base64 data." },
          { status: 400 }
        );
      }

      const base64Data = matches[2];

      if (base64Data.length > MAX_BASE64_LENGTH) {
        return NextResponse.json(
          { success: false, error: "File size exceeds 5 MB." },
          { status: 413 }
        );
      }

      buffer = Buffer.from(base64Data, "base64");
    }

    if (!firebaseIdToken) {
      return NextResponse.json(
        {
          success: false,
          error: "Phone verification required.",
        },
        { status: 401 }
      );
    }

    await adminAuth.verifyIdToken(firebaseIdToken);

    if (!buffer) {
      return NextResponse.json(
        { success: false, error: "No file received." },
        { status: 400 }
      );
    }

    if (buffer.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Empty file.",
        },
        { status: 400 }
      );
    }

    if (buffer.length > MAX_FILE_SIZE) {
      return NextResponse.json(
        {
          success: false,
          error: "File size exceeds 5 MB.",
        },
        { status: 413 }
      );
    }

    const detectedMimeType = detectFileType(buffer);

    if (!detectedMimeType || !ALLOWED_TYPES.includes(detectedMimeType)) {
      return NextResponse.json(
        {
          success: false,
          error: "Unsupported file type.",
        },
        { status: 400 }
      );
    }

    const finalMime = detectedMimeType;
    const isReferenceDocument = purpose === "reference-document";
    if (isReferenceDocument && finalMime === "application/pdf") {
      return NextResponse.json(
        { success: false, error: "Upload a clear image of the reference document (JPG, PNG, WebP, or HEIC)." },
        { status: 400 }
      );
    }
    const folder = isReferenceDocument
      ? "kebuone/kyc/reference-documents"
      : finalMime === "application/pdf"
        ? "kebuone/kyc/documents"
        : "kebuone/kyc/images";

    const upload = await new Promise<{
      secure_url?: string;
      public_id?: string;
    }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: finalMime === "application/pdf" ? "raw" : "image",
          ...(isReferenceDocument ? { type: "authenticated" } : {}),
          overwrite: false,
          unique_filename: true,
          use_filename: false,
        },
        (error, result) => {
          if (error || !result) {
            reject(error || new Error("Upload failed."));
            return;
          }
          resolve(result);
        }
      );
      stream.end(buffer);
    });

    return NextResponse.json(
      isReferenceDocument
        ? { success: true, referenceDocumentPublicId: upload.public_id }
        : {
            success: true,
            url: upload.secure_url,
            publicId: upload.public_id,
          },
      { status: 201 }
    );
  } catch (error: unknown) {
    console.error(
      "========== CLOUDINARY UPLOAD ERROR =========="
    );
    console.error(error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to upload file.",
      },
      { status: 500 }
    );
  }
}
