import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const envPath = process.argv[2] || join(homedir(), "kebuone-website", ".env.local");
const envText = await readFile(envPath, "utf8");
const rawSecret = envText.match(/^CRON_SECRET=(.*)$/m)?.[1]?.trim() ?? "";
const cronSecret = rawSecret.replace(/^(\"|')(.*)\1$/, "$2");

if (!cronSecret) {
  console.error("Nexular sync failed: CRON_SECRET is missing from .env.local.");
  process.exit(1);
}

const response = await fetch("https://www.evuddy.com/api/jobs/sync-nexular-iot", {
  method: "POST",
  headers: { "x-cron-secret": cronSecret },
  signal: AbortSignal.timeout(7 * 60_000),
});

let payload = null;
try {
  payload = await response.json();
} catch {
  // Do not log response bodies that may contain provider or device details.
}

if (!response.ok || payload?.success !== true) {
  const detail = typeof payload?.message === "string" ? ` ${payload.message}` : "";
  console.error(`Nexular sync failed with HTTP ${response.status}.${detail}`);
  process.exit(1);
}

console.log(JSON.stringify({
  at: new Date().toISOString(),
  attempted: Number(payload.attempted || 0),
  synced: Number(payload.synced || 0),
  failed: Number(payload.failed || 0),
  considered: Number(payload.considered || 0),
  remainingMayNeedNextRun: Boolean(payload.remainingMayNeedNextRun),
  durationMs: Number(payload.durationMs || 0),
}));
