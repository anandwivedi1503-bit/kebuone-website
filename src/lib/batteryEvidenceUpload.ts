import cloudinary from "@/lib/cloudinary";

export const BATTERY_EVIDENCE_MAX_FILE_SIZE = 5 * 1024 * 1024;

function detectImageMime(buffer: Buffer): string | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP") {
    return "image/webp";
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString() === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii").toLowerCase();
    if (["heic", "heix", "hevc", "hevx", "mif1", "msf1"].some((value) => brand.startsWith(value))) {
      return "image/heic";
    }
  }
  return null;
}
export async function uploadBatteryEvidenceImage(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size < 1) throw new Error("Select a battery or meter photo.");
  if (file.size > BATTERY_EVIDENCE_MAX_FILE_SIZE) throw new Error("Each evidence photo must be 5 MB or smaller.");

  const buffer = Buffer.from(await file.arrayBuffer());
  const mime = detectImageMime(buffer);
  if (!mime) throw new Error("Use a clear JPG, PNG, WebP, or HEIC photo.");

  return new Promise<{ url: string; publicId: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "kebuone/battery-evidence",
        resource_type: "image",
        overwrite: false,
        unique_filename: true,
        use_filename: false,
      },
      (error, result) => {
        if (error || !result?.secure_url) {
          reject(error || new Error("The photo upload did not complete."));
          return;
        }
        resolve({ url: result.secure_url, publicId: result.public_id || "" });
      }
    );
    stream.end(buffer);
  });
}

