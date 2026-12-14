import {
  CATALOG_RATES,
  RENTAL_PLAN_TIERS,
  type RentalTierDuration,
} from "@/lib/rentalPlans";
import ManagedRentalCatalog from "@/models/ManagedRentalCatalog";

export type ManagedPlanRates = {
  id: string;
  daily: number;
  weekly: number;
  monthly: number;
};

export type ManagedRentalCatalogValues = {
  revision: number;
  hourlyRate: number;
  planRates: ManagedPlanRates[];
  features: { showRentToOwnPromo: boolean };
  updatedAt?: string;
  updatedBy?: string;
};

const FALLBACK: ManagedRentalCatalogValues = {
  revision: 0,
  hourlyRate: CATALOG_RATES.Hourly,
  features: { showRentToOwnPromo: true },
  planRates: RENTAL_PLAN_TIERS.map((plan) => ({
    id: plan.id,
    daily: plan.rates.Daily,
    weekly: plan.rates.Weekly,
    monthly: plan.rates.Monthly,
  })),
};

const PLAN_IDS = RENTAL_PLAN_TIERS.map((plan) => plan.id);
const MAX_RATE_INR = 100_000;

function boundedRate(value: unknown) {
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_RATE_INR
    ? amount
    : null;
}

/** Pure validator shared by the admin endpoint and self-tests. */
export function normalizeManagedRentalCatalog(input: unknown): Omit<ManagedRentalCatalogValues, "revision" | "updatedAt" | "updatedBy"> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const hourlyRate = boundedRate(raw.hourlyRate);
  if (hourlyRate === null || !Array.isArray(raw.planRates)) return null;
  const rawFeatures = raw.features;
  if (!rawFeatures || typeof rawFeatures !== "object" || Array.isArray(rawFeatures)) return null;
  const showRentToOwnPromo = (rawFeatures as Record<string, unknown>).showRentToOwnPromo;
  if (typeof showRentToOwnPromo !== "boolean") return null;
  if (raw.planRates.length !== PLAN_IDS.length) return null;

  const indexed = new Map<string, ManagedPlanRates>();
  for (const item of raw.planRates) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const row = item as Record<string, unknown>;
    const id = String(row.id || "").trim().toLowerCase();
    const daily = boundedRate(row.daily);
    const weekly = boundedRate(row.weekly);
    const monthly = boundedRate(row.monthly);
    if (!PLAN_IDS.includes(id as (typeof PLAN_IDS)[number]) || indexed.has(id)) return null;
    if (daily === null || weekly === null || monthly === null) return null;
    indexed.set(id, { id, daily, weekly, monthly });
  }

  if (PLAN_IDS.some((id) => !indexed.has(id))) return null;
  return {
    hourlyRate,
    planRates: PLAN_IDS.map((id) => indexed.get(id)!),
    features: { showRentToOwnPromo },
  };
}

function normalizedStoredConfig(raw: Record<string, unknown>): ManagedRentalCatalogValues | null {
  const normalized = normalizeManagedRentalCatalog(raw);
  if (!normalized) return null;
  const revision = Number(raw.revision);
  if (!Number.isSafeInteger(revision) || revision < 1) return null;
  const updatedAt = raw.updatedAt instanceof Date
    ? raw.updatedAt.toISOString()
    : String(raw.updatedAt || "");
  return {
    ...normalized,
    revision,
    updatedAt,
    updatedBy: String(raw.updatedBy || ""),
  };
}

export async function getManagedRentalCatalog(): Promise<ManagedRentalCatalogValues> {
  try {
    const stored = (await ManagedRentalCatalog.findOne({ key: "public-v1" }).lean()) as
      | Record<string, unknown>
      | null;
    if (!stored) return FALLBACK;
    return normalizedStoredConfig(stored) || FALLBACK;
  } catch (error) {
    console.error("MANAGED RENTAL CATALOG READ ERROR:", error);
    return FALLBACK;
  }
}

export function resolveRentalPlans(config: ManagedRentalCatalogValues) {
  const rates = new Map(config.planRates.map((row) => [row.id, row]));
  return RENTAL_PLAN_TIERS.map((plan) => {
    const managed = rates.get(plan.id);
    if (!managed) return plan;
    return {
      ...plan,
      rates: {
        Daily: managed.daily,
        Weekly: managed.weekly,
        Monthly: managed.monthly,
      },
    };
  });
}

export function resolveCatalogRate(
  config: ManagedRentalCatalogValues,
  mode: RentalTierDuration | "Hourly",
  planId?: unknown
) {
  if (mode === "Hourly") return config.hourlyRate;
  const plan = resolveRentalPlans(config).find(
    (item) => item.id === String(planId || "").trim().toLowerCase()
  );
  return plan?.rates[mode] ?? CATALOG_RATES[mode];
}

export const FALLBACK_MANAGED_RENTAL_CATALOG = FALLBACK;
