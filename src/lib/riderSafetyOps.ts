import { connectDB } from "@/lib/mongodb";
import { NOT_DELETED_FILTER } from "@/lib/notDeleted";
import { applyHubScope, resolveHubScope } from "@/lib/staffHubScope";
import type { AdminSessionInfo } from "@/lib/adminAuth";
import Booking from "@/models/Booking";
import { rentalEndAtStart } from "@/lib/rentalSchedule";
import { applyCreatedCursor, listResponse, withNextCursor } from "@/lib/listQuery";

export type RiderSafetyAlertLevel = "ok" | "warning" | "siren" | "overdue" | "unknown";

export type RiderSafetyRow = {
  bookingId: string;
  userName: string;
  userPhone: string;
  vehicleId: string;
  rentalMode: string;
  rideStatus: string;
  rentalEndDate: string;
  minutesUntilEnd: number;
  alertLevel: RiderSafetyAlertLevel;
  riderPhoneLat: number | null;
  riderPhoneLng: number | null;
  riderPhoneAccuracyM: number | null;
  riderPhoneUpdatedAt: string | null;
  hasPhoneGps: boolean;
  riderPhoneGpsFresh: boolean;
  riderPhoneGpsAgeSeconds: number | null;
};

export function alertLevelForMinutes(minutes: number): RiderSafetyAlertLevel {
  if (minutes < 0) return "overdue";
  if (minutes <= 60) return "siren";
  if (minutes <= 180) return "warning";
  return "ok";
}

export function minutesUntil(isoOrDate: Date | string | undefined | null) {
  if (!isoOrDate) return 99999;
  const end = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(end.getTime())) return 99999;
  const diff = end.getTime() - Date.now();
  return diff >= 0
    ? Math.ceil(diff / 60000)
    : -Math.ceil(Math.abs(diff) / 60000);
}

export async function listRiderSafetyForAdmin(
  session: AdminSessionInfo,
  options: { page?: number; limit?: number; skip?: number; cursor?: string } = {}
) {
  await connectDB();
  const page = Math.max(1, Number(options.page || 1));
  const limit = Math.min(500, Math.max(1, Number(options.limit || 50)));
  const cursor = String(options.cursor || "");
  const skip = cursor ? 0 : Math.max(0, Number(options.skip || (page - 1) * limit));
  const hubCodes = await resolveHubScope(session);
  const filter: Record<string, unknown> = applyHubScope(
    {
      ...NOT_DELETED_FILTER,
      isLegacyDemo: { $ne: true },
      rideStatus: "In Ride",
      rentalMode: { $ne: "Rent To Own" },
      $or: [
        { actualRideStart: { $type: "date" } },
        { rentalEndDate: { $type: "date" } },
      ],
    },
    hubCodes,
    ["currentHub", "startHub"]
  );
  applyCreatedCursor(filter, cursor);

  const rows = await Booking.find(filter)
    .select(
      "bookingId userName userPhone vehicleId rentalMode rentalHours rentalUnits rentToOwnMonths rideStatus rentalEndDate actualRideStart riderPhoneLat riderPhoneLng riderPhoneAccuracyM riderPhoneUpdatedAt createdAt"
    )
    .sort({ createdAt: -1, _id: -1 })
    .skip(cursor ? 0 : skip)
    .limit(limit + 1)
    .lean()
    .maxTimeMS(4000);

  const mapped: RiderSafetyRow[] = rows.map((row) => {
    const lat = Number(row.riderPhoneLat);
    const lng = Number(row.riderPhoneLng);
    const updatedAt = row.riderPhoneUpdatedAt
      ? new Date(row.riderPhoneUpdatedAt).getTime()
      : NaN;
    const gpsIsFresh =
      Number.isFinite(updatedAt) &&
      updatedAt <= Date.now() + 2 * 60_000 &&
      Date.now() - updatedAt <= 5 * 60_000;
    const hasPhoneGps =
      row.riderPhoneLat != null && row.riderPhoneLng != null &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
    const actualEnd = row.actualRideStart
      ? rentalEndAtStart(
          new Date(row.actualRideStart),
          String(row.rentalMode || ""),
          Number(row.rentalHours || 1),
          Number(row.rentToOwnMonths || 20),
          Number(row.rentalUnits || row.rentalHours || 1)
        )
      : null;
    const end = actualEnd;
    const minutes = end ? minutesUntil(end) : 99999;
    return {
      bookingId: String(row.bookingId || ""),
      userName: String(row.userName || ""),
      userPhone: String(row.userPhone || ""),
      vehicleId: String(row.vehicleId || ""),
      rentalMode: String(row.rentalMode || ""),
      rideStatus: String(row.rideStatus || ""),
      rentalEndDate: end
        ? new Date(end).toISOString()
        : "",
      minutesUntilEnd: minutes,
      alertLevel: end ? alertLevelForMinutes(minutes) : "unknown",
      riderPhoneLat: hasPhoneGps ? lat : null,
      riderPhoneLng: hasPhoneGps ? lng : null,
      riderPhoneAccuracyM: hasPhoneGps && Number.isFinite(Number(row.riderPhoneAccuracyM))
        ? Number(row.riderPhoneAccuracyM)
        : null,
      riderPhoneUpdatedAt: row.riderPhoneUpdatedAt
        ? new Date(row.riderPhoneUpdatedAt).toISOString()
        : null,
      hasPhoneGps,
      riderPhoneGpsFresh: hasPhoneGps && gpsIsFresh,
      riderPhoneGpsAgeSeconds: hasPhoneGps && Number.isFinite(updatedAt)
        ? Math.max(0, Math.floor((Date.now() - updatedAt) / 1000)) : null,
    };
  });

  const hasMore = mapped.length > limit;
  const data = hasMore ? mapped.slice(0, limit) : mapped;
  const payload = listResponse<RiderSafetyRow>(
    data,
    (cursor ? 0 : skip) + data.length + (hasMore ? 1 : 0),
    cursor ? 1 : page,
    limit
  );
  return withNextCursor(
    payload,
    rows[Math.min(rows.length, limit) - 1] as { createdAt?: unknown; _id?: unknown } | undefined
  ) as typeof payload & { pagination: typeof payload.pagination & { nextCursor?: string } };
}
