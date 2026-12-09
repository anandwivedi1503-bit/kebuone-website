export const RIDER_RENTAL_MODES = ["Hourly", "Daily", "Weekly", "Monthly"] as const;

export type RiderRentalMode = (typeof RIDER_RENTAL_MODES)[number];

export function normalizeRiderRentalMode(value: unknown): RiderRentalMode {
  const normalized = String(value ?? "").trim().toLowerCase();
  return RIDER_RENTAL_MODES.find((mode) => mode.toLowerCase() === normalized) || "Daily";
}

export function getRiderPayableRentalFare(input: {
  catalogRate: unknown;
  dailyRate: unknown;
  rentalMode: unknown;
  firstRideFree: boolean;
  rentToOwn: boolean;
}): number {
  const catalogRate = Number(input.catalogRate);
  if (!Number.isFinite(catalogRate) || catalogRate < 0) return 0;
  const mode = String(input.rentalMode || "").trim();
  const eligibleMode = mode === "Daily" || mode === "Weekly" || mode === "Monthly";
  const dailyRate = Number(input.dailyRate);
  if (
    !input.firstRideFree ||
    input.rentToOwn ||
    !eligibleMode ||
    !Number.isFinite(dailyRate) ||
    dailyRate < 0
  ) {
    return catalogRate;
  }
  return Number(Math.max(0, catalogRate - dailyRate).toFixed(2));
}

export function isBookableRentalPlan(input: {
  mode: unknown;
  catalogRate: unknown;
  securityDeposit: unknown;
}): boolean {
  const mode = String(input.mode ?? "").trim();
  if (!RIDER_RENTAL_MODES.some((option) => option === mode)) return false;

  const catalogRate = Number(input.catalogRate);
  const securityDeposit = Number(input.securityDeposit);
  return Number.isFinite(catalogRate) && catalogRate > 0
    && Number.isFinite(securityDeposit) && securityDeposit > 0;
}
