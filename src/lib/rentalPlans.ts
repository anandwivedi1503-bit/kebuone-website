/**
 * Public rental catalogue shared by booking UI and booking API.
 * CATALOG_RATES is the EVUDDY Lite fallback for older app clients that do not
 * send a tier ID. New bookings should always select an EVUDDY tier.
 */
export const CATALOG_RATES = {
  Hourly: 60,
  Daily: 199,
  Weekly: 1393,
  Monthly: 5970,
} as const;

export const RENTAL_PLAN_TIERS = [
  {
    id: "lite",
    name: "EVUDDY Lite",
    rates: { Daily: 199, Weekly: 1393, Monthly: 5970 },
    includedBatterySwaps: 2,
    unlimitedBatterySwaps: false,
    batterySwapLabel: "Up to 2 battery swaps per day",
    serviceLabel: "Basic maintenance support",
    description: "A practical everyday ride with up to two battery swaps each day.",
  },
  {
    id: "plus",
    name: "EVUDDY Plus",
    rates: { Daily: 230, Weekly: 1610, Monthly: 6900 },
    includedBatterySwaps: 3,
    unlimitedBatterySwaps: false,
    batterySwapLabel: "Up to 3 battery swaps per day",
    serviceLabel: "Maintenance support",
    description: "More swap flexibility with up to three battery swaps each day.",
  },
  {
    id: "pro",
    name: "EVUDDY Pro",
    rates: { Daily: 249, Weekly: 1743, Monthly: 7470 },
    includedBatterySwaps: 4,
    unlimitedBatterySwaps: false,
    batterySwapLabel: "Up to 4 battery swaps per day",
    serviceLabel: "Priority service",
    description: "Priority service support with up to four battery swaps each day.",
  },
  {
    id: "prime",
    name: "EVUDDY Prime",
    rates: { Daily: 130, Weekly: 910, Monthly: 3900 },
    includedBatterySwaps: 0,
    unlimitedBatterySwaps: false,
    batterySwapLabel: "Pay for battery swaps as used",
    serviceLabel: "Basic maintenance support",
    description: "A lower rental price; battery swaps are billed separately.",
  },
] as const;

export type RentalPlanId = (typeof RENTAL_PLAN_TIERS)[number]["id"];
export type RentalTierDuration = keyof (typeof RENTAL_PLAN_TIERS)[number]["rates"];

export function rentalPlanById(id: unknown) {
  const normalized = String(id || "").trim().toLowerCase();
  return RENTAL_PLAN_TIERS.find((plan) => plan.id === normalized);
}

export function rentalTierRate(mode: RentalTierDuration, planId: unknown) {
  return rentalPlanById(planId)?.rates[mode];
}

/** Refundable security deposit on rentals and Rent to Own. GST is not charged on deposit. */
export const COMPANY_SECURITY_DEPOSIT = 2500;
export const MINIMUM_SECURITY_DEPOSIT = 1500;

/** Bad or legacy vehicle settings fall back to the company default. */
export function getConfiguredSecurityDeposit(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= MINIMUM_SECURITY_DEPOSIT
    ? Number(amount.toFixed(2))
    : COMPANY_SECURITY_DEPOSIT;
}

/** Listed rider choices plus a valid per-vehicle configured amount. */
export function getSecurityDepositChoices(configured?: unknown) {
  void configured;
  return [COMPANY_SECURITY_DEPOSIT];
}

export const RTO_PLAN = {
  dailyRate: 300,
  tenureMonths: 20,
  billingDays: 1,
  securityDeposit: COMPANY_SECURITY_DEPOSIT,
} as const;

export function moneyRate(value: unknown, fallback = 0) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : fallback;
}

/** Published GST-inclusive list prices. Vehicle rows cannot undercut the catalog. */
export function catalogRate(
  mode: keyof typeof CATALOG_RATES,
  _vehicleRate?: unknown
) {
  return CATALOG_RATES[mode];
}

export function rtoDailyRate(_vehicleRate?: unknown) {
  return RTO_PLAN.dailyRate;
}

export function rtoTenureMonths(_vehicleMonths?: unknown) {
  return RTO_PLAN.tenureMonths;
}

export function rtoInstallment(_vehicleDailyRate?: unknown) {
  return rtoDailyRate();
}

export function rtoContractDays(months?: unknown) {
  return rtoTenureMonths(months) * 30;
}

export function rtoContractValue(vehicleDailyRate?: unknown, months?: unknown) {
  return rtoDailyRate(vehicleDailyRate) * rtoContractDays(months);
}
