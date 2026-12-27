import { createHash } from "node:crypto";

export function normalizeSwapAuthorizationCode(value: unknown) {
  return String(value || "").trim().toUpperCase().replace(/[^A-F0-9]/g, "");
}

export function hashSwapAuthorizationCode(value: unknown) {
  const code = normalizeSwapAuthorizationCode(value);
  return code ? createHash("sha256").update(code).digest("hex") : "";
}

export function validSwapAuthorizationCode(value: unknown) {
  return /^[A-F0-9]{24}$/.test(normalizeSwapAuthorizationCode(value));
}
