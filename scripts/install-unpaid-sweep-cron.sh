#!/bin/sh
set -eu

APP_DIR="${1:-$HOME/kebuone-website}"
NODE_BIN="$(command -v node || true)"

if ! command -v crontab >/dev/null 2>&1 || [ -z "$NODE_BIN" ]; then
  echo "Host cron unavailable; GitHub Actions remains the scheduled sweep fallback."
  exit 0
fi

if [ ! -f "$APP_DIR/.env.local" ] || ! grep -Eq '^CRON_SECRET=.+$' "$APP_DIR/.env.local"; then
  echo "CRON_SECRET missing; host cron was not installed. GitHub Actions remains the fallback."
  exit 0
fi

CRON_LINE="*/10 * * * * cd '$APP_DIR' && '$NODE_BIN' '$APP_DIR/scripts/run-unpaid-sweep.mjs' >/dev/null 2>&1 # EVUDDY_UNPAID_SWEEP"
{ crontab -l 2>/dev/null | grep -v 'EVUDDY_UNPAID_SWEEP' || true; printf '%s\n' "$CRON_LINE"; } | crontab -
echo "Installed the idempotent ten-minute unpaid booking sweep on the host."
