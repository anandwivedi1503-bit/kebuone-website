const MAX_RIDE_HANDOVER_READING_AGE_MS = 5 * 60 * 1000;

const BATTERY_SOURCES = new Set([
  "IOT_DEVICE",
  "BATTERYSMART_API",
  "STAFF_SWAP",
  "STAFF_INSPECTION",
  "RIDER_PHOTO",
]);

export function captureBatteryRideSnapshot(
  vehicle: {
    batteryPercentage?: unknown;
    batteryReadingAt?: unknown;
    batteryReadingSource?: unknown;
    currentBatteryId?: unknown;
  } | null | undefined,
  capturedAt = new Date()
) {
  const hasPercentage =
    vehicle?.batteryPercentage !== null &&
    vehicle?.batteryPercentage !== undefined &&
    vehicle?.batteryPercentage !== "";
  const percentage = Number(vehicle?.batteryPercentage);
  const observedAt = vehicle?.batteryReadingAt
    ? new Date(vehicle.batteryReadingAt as string | Date)
    : null;
  const source = String(vehicle?.batteryReadingSource || "").trim().toUpperCase();
  const ageMs = observedAt ? capturedAt.getTime() - observedAt.getTime() : Infinity;
  const fresh =
    hasPercentage &&
    Number.isFinite(percentage) &&
    percentage >= 0 &&
    percentage <= 100 &&
    Boolean(observedAt && Number.isFinite(observedAt.getTime())) &&
    ageMs >= -2 * 60 * 1000 &&
    ageMs <= MAX_RIDE_HANDOVER_READING_AGE_MS &&
    BATTERY_SOURCES.has(source);

  return {
    percentage: fresh ? Math.round(percentage * 10) / 10 : null,
    batteryId: String(vehicle?.currentBatteryId || "").trim().toUpperCase(),
    source: fresh ? source : "UNAVAILABLE",
    observedAt: fresh ? observedAt : undefined,
    capturedAt,
    fresh,
  };
}

export function batterySourceLabel(source: unknown) {
  switch (String(source || "").trim().toUpperCase()) {
    case "IOT_DEVICE": return "Authenticated device feed";
    case "BATTERYSMART_API": return "BatterySmart feed";
    case "STAFF_SWAP": return "Staff-entered during swap";
    case "STAFF_INSPECTION": return "Staff inspection";
    case "RIDER_PHOTO": return "Rider photo evidence";
    default: return "No fresh reading";
  }
}
