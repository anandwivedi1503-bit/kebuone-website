#!/bin/sh
set -eu

APP_DIR="${1:-$HOME/kebuone-website}"
NODE_BIN="$(command -v node || true)"
CRONTAB_BIN="$(command -v crontab || true)"
FLOCK_BIN="$(command -v flock || true)"

if [ -z "$CRONTAB_BIN" ] || [ -z "$NODE_BIN" ] || [ -z "$FLOCK_BIN" ]; then
  echo "Nexular IoT sync requires crontab, node, and flock on the EC2 host." >&2
  exit 1
fi

if [ ! -f "$APP_DIR/.env.local" ] || \
  ! grep -Eq '^CRON_SECRET=.+$' "$APP_DIR/.env.local" || \
  ! grep -Eq '^NEXULAR_API_KEY=.+$' "$APP_DIR/.env.local"; then
  echo "Nexular IoT sync requires CRON_SECRET and NEXULAR_API_KEY in .env.local." >&2
  exit 1
fi

if [ ! -f "$APP_DIR/scripts/run-nexular-iot-sync.mjs" ]; then
  echo "Nexular IoT sync runner is missing from $APP_DIR." >&2
  exit 1
fi

CRON_LINE="*/5 * * * * '$FLOCK_BIN' -n '$APP_DIR/.nexular-iot-sync.lock' '$NODE_BIN' '$APP_DIR/scripts/run-nexular-iot-sync.mjs' '$APP_DIR/.env.local' >> '$APP_DIR/nexular-iot-sync.log' 2>&1 # EVUDDY_NEXULAR_IOT_SYNC"
{
  "$CRONTAB_BIN" -l 2>/dev/null | grep -v 'EVUDDY_NEXULAR_IOT_SYNC' || true
  printf '%s\n' "$CRON_LINE"
} | "$CRONTAB_BIN" -

echo "Installed the idempotent five-minute Nexular IoT sync on the EC2 host."
