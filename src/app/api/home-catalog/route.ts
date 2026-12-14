import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Hub from "@/models/Hub";
import Vehicle from "@/models/Vehicle";
import {
  CATALOG_RATES,
  COMPANY_SECURITY_DEPOSIT,
  MINIMUM_SECURITY_DEPOSIT,
  rtoDailyRate,
  rtoTenureMonths,
} from "@/lib/rentalPlans";
import { HOME_CATALOG_FALLBACK, type HomeCatalog } from "@/lib/homeCatalog";
import Review from "@/models/Review";
import { NOT_DELETED_FILTER } from "@/lib/notDeleted";
import { getManagedRentalCatalog, resolveRentalPlans } from "@/lib/managedRentalCatalog";

function clean(value: unknown) {
  return String(value ?? "").trim();
}

function mostCommon(values: string[], fallback: string) {
  const counts = new Map<string, number>();
  for (const value of values) {
    const key = clean(value);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let best = fallback;
  let bestN = 0;
  for (const [key, n] of counts) {
    if (n > bestN) {
      best = key;
      bestN = n;
    }
  }
  return best;
}

export async function GET() {
  try {
    await connectDB();
    const managedCatalog = await getManagedRentalCatalog();

    const lucknowHubQuery = {
      city: /^Lucknow$/i,
      status: "Active",
      $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
    };
    const availableVehicleFilter = {
      $and: [
        { $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }] },
        { $or: [{ isActive: true }, { isActive: { $exists: false } }] },
        { $or: [{ vehicleStatus: "Available" }, { vehicleStatus: "available" }] },
      ],
    };

    const [hubStats, lucknowHubs, ratingAgg] = await Promise.all([
      Hub.aggregate([
        {
          $match: {
            status: "Active",
            city: /^Lucknow$/i,
            $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }],
          },
        },
        {
          $group: {
            _id: { $toLower: { $ifNull: ["$city", ""] } },
            city: { $first: "$city" },
            n: { $sum: 1 },
          },
        },
      ]),
      Hub.find(lucknowHubQuery).select("hubCode hubName").lean(),
      Review.aggregate([
        { $match: { ...NOT_DELETED_FILTER, status: "Published" } },
        { $group: { _id: null, avg: { $avg: "$stars" }, n: { $sum: 1 } } },
      ]),
    ]);

    const lucknowHubKeys = [...new Set(lucknowHubs.flatMap((hub) =>
      [hub.hubCode, hub.hubName].map((value) => clean(value).toUpperCase()).filter(Boolean)
    ))];
    const lucknowAvailableFilter = lucknowHubKeys.length
      ? { ...availableVehicleFilter, currentHub: { $in: lucknowHubKeys } }
      : { ...availableVehicleFilter, _id: { $exists: false } };
    const [vehicles, availableVehicleCount] = await Promise.all([
      Vehicle.find(lucknowAvailableFilter)
        .select(
          "hourlyRate dailyRate weeklyRate monthlyRate rentToOwnDailyRate rentToOwnMonths vehicleType vehicleModel batteryType gpsStatus"
        )
        .limit(500)
        .lean(),
      Vehicle.countDocuments(lucknowAvailableFilter),
    ]);

    // Only customer-facing service cities belong in this catalogue. The
    // operations database may retain cities for future expansion or admin
    // reference, but EVUDDY is currently accepting pickups in Lucknow only.
    const cityNames = lucknowHubKeys.length > 0 ? ["Lucknow"] : [];

    const hubCountByCity = new Map<string, number>();
    let hubCount = 0;
    for (const row of hubStats as Array<{ _id?: string; n?: number }>) {
      const key = clean(row._id);
      const n = Number(row.n || 0);
      if (!key) continue;
      hubCountByCity.set(key, n);
      hubCount += n;
    }

    const cities = cityNames.map((cityName) => ({
      cityName,
      hubCount: hubCountByCity.get(cityName.toLowerCase()) || 0,
    }));

    const catalog: HomeCatalog = {
      cities,
      hubCount,
      rates: {
        hourly: managedCatalog.hourlyRate,
        daily: resolveRentalPlans(managedCatalog)[0]?.rates.Daily ?? CATALOG_RATES.Daily,
        weekly: resolveRentalPlans(managedCatalog)[0]?.rates.Weekly ?? CATALOG_RATES.Weekly,
        monthly: resolveRentalPlans(managedCatalog)[0]?.rates.Monthly ?? CATALOG_RATES.Monthly,
        rtoDaily: rtoDailyRate(),
        rtoMonths: rtoTenureMonths(
          vehicles.find((row) => Number(row.rentToOwnMonths) > 0)?.rentToOwnMonths
        ),
        securityDeposit: COMPANY_SECURITY_DEPOSIT,
        minimumSecurityDeposit: MINIMUM_SECURITY_DEPOSIT,
      },
      rentalPlans: resolveRentalPlans(managedCatalog),
      features: managedCatalog.features,
      contractVersion: 1,
      configRevision: managedCatalog.revision,
      product: {
        vehicleType: mostCommon(
          vehicles.map((row) => String(row.vehicleType || "")),
          HOME_CATALOG_FALLBACK.product.vehicleType
        ),
        vehicleModel: mostCommon(
          vehicles.map((row) => String(row.vehicleModel || "")),
          HOME_CATALOG_FALLBACK.product.vehicleModel
        ),
        batteryType: mostCommon(
          vehicles.map((row) => String(row.batteryType || "")),
          HOME_CATALOG_FALLBACK.product.batteryType
        ),
        gpsLive: vehicles.some((row) => String(row.gpsStatus || "") === "ONLINE"),
        availableCount: Number(availableVehicleCount || 0),
      },
      ratings: {
        average: Number(ratingAgg[0]?.n || 0)
          ? Number(Number(ratingAgg[0].avg).toFixed(2))
          : 0,
        count: Number(ratingAgg[0]?.n || 0),
      },
    };

    return NextResponse.json({ success: true, data: catalog });
  } catch (error) {
    console.error("HOME CATALOG GET ERROR:", error);
    return NextResponse.json({
      success: true,
      data: HOME_CATALOG_FALLBACK,
    });
  }
}
