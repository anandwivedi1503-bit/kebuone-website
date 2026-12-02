import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const envPath = join(homedir(), "kebuone-website", ".env.local");
const envText = await readFile(envPath, "utf8");
const rawSecret = envText.match(/^CRON_SECRET=(.*)$/m)?.[1]?.trim() ?? "";
const cronSecret = rawSecret.replace(/^(["'])(.*)\1$/, "$2");

if (!cronSecret) {
  console.error("Unpaid sweep skipped: CRON_SECRET is missing from .env.local.");
  process.exit(1);
}

const response = await fetch("https://www.evuddy.com/api/jobs/release-unpaid", {
  method: "POST",
  headers: { "x-cron-secret": cronSecret },
  signal: AbortSignal.timeout(25_000),
});

if (!response.ok) {
  console.error(`Unpaid sweep endpoint returned HTTP ${response.status}.`);
  process.exit(1);
}
