import {
  CATALOG_RATES,
  COMPANY_SECURITY_DEPOSIT,
  MINIMUM_SECURITY_DEPOSIT,
  RENTAL_PLAN_TIERS,
  RTO_PLAN,
} from "@/lib/rentalPlans";

export type HomeCatalogCity = {
  cityName: string;
  hubCount: number;
};

export type HomeCatalogRentalPlan = {
  id: "lite" | "plus" | "pro" | "prime";
  name: string;
  rates: { Daily: number; Weekly: number; Monthly: number };
  includedBatterySwaps: number;
  unlimitedBatterySwaps: boolean;
  batterySwapLabel: string;
  serviceLabel: string;
  description: string;
};

export type HomeCatalog = {
  cities: HomeCatalogCity[];
  hubCount: number;
  rates: {
    hourly: number;
    daily: number;
    weekly: number;
    monthly: number;
    rtoDaily: number;
    rtoMonths: number;
    securityDeposit: number;
    minimumSecurityDeposit: number;
  };
  rentalPlans: readonly HomeCatalogRentalPlan[];
  features?: { showRentToOwnPromo: boolean };
  contractVersion?: number;
  configRevision?: number;
  product: {
    vehicleType: string;
    vehicleModel: string;
    batteryType: string;
    gpsLive: boolean;
    availableCount: number;
  };
  ratings: {
    average: number;
    count: number;
  };
};

export const HOME_CATALOG_FALLBACK: HomeCatalog = {
  cities: [],
  hubCount: 0,
  rates: {
    hourly: CATALOG_RATES.Hourly,
    daily: CATALOG_RATES.Daily,
    weekly: CATALOG_RATES.Weekly,
    monthly: CATALOG_RATES.Monthly,
    rtoDaily: RTO_PLAN.dailyRate,
    rtoMonths: RTO_PLAN.tenureMonths,
    securityDeposit: COMPANY_SECURITY_DEPOSIT,
    minimumSecurityDeposit: MINIMUM_SECURITY_DEPOSIT,
  },
  rentalPlans: RENTAL_PLAN_TIERS,
  features: { showRentToOwnPromo: true },
  product: {
    vehicleType: "Electric Scooter",
    vehicleModel: "EVUDDY Electric Scooter",
    batteryType: "Chargeable",
    gpsLive: false,
    availableCount: 0,
  },
  ratings: {
    average: 0,
    count: 0,
  },
};
