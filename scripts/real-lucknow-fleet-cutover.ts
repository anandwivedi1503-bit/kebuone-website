import mongoose from "mongoose";

const APPLY = process.argv.includes("--apply");
const TARGET_HUB_CODE = "EVU-LKO-VISHESH";
const RETIRED_HUB_CODES = ["RH001", "HUB-LKO-001", "01"];
const RETIRED_HUB_NAMES = [
  "Railway Hub",
  "Kebu Central Hub",
  "M.N. Energy & Irfaan Pvt Ltd",
];
const REAL_VEHICLES = [
  ["DL-NOV'26", "R6VA003COTL180327", "SSLC20260710799"],
  ["DL-NOV'27", "R6VA003COTL181378", "SSLC20260711506"],
  ["DL-NOV'30", "R6VA003COTL180297", "SSLC20260710789"],
  ["DL-NOV'31", "R6VA003COTL185088", "SSLC20260710787"],
  ["DL-NOV'32", "R6VA003COTL185191", "SSLC20260710805"],
  ["DL-NOV'34", "R6VA003COTL186211", "SSLC20260711499"],
  ["DL-NOV'35", "R6VA003COTL185169", "SSLC20260710788"],
  ["DL-NOV'36", "R6VA003COTL186169", "SSLC20260711380"],
  ["DL-NOV'37", "R6VA003COTL185139", "SSLC20260710790"],
  ["DL-NOV'38", "R6VA003COTL186461", "SSLC20260709425"],
  ["DL-NOV'39", "R6VA003COTL177956", "SSLC20260710737"],
  ["DL-NOV'40", "R6VA003COTL181295", "SSAPZL2606C0489"],
] as const;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function asKey(value: unknown) {
  return String(value || "").trim().toUpperCase();
}

async function main() {
  assert(process.env.MONGODB_URI, "MONGODB_URI is not configured.");
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  assert(db, "MongoDB connection did not select a database.");

  const vehicles = db.collection("vehicles");
  const hubs = db.collection("hubs");
  const bookings = db.collection("bookings");
  const transactions = db.collection("transactions");
  const refunds = db.collection("refunds");
  const tickets = db.collection("tickets");
  const reviews = db.collection("reviews");
  const iots = db.collection("iots");
  const batteries = db.collection("batteries");
  const swaps = db.collection("batteryswaps");
  const riders = db.collection("riders");

  const targetHub = await hubs.findOne({ hubCode: TARGET_HUB_CODE, isDeleted: { $ne: true } });
  assert(targetHub, `Active real hub ${TARGET_HUB_CODE} was not found.`);

  const activeHubs = await hubs
    .find({ isDeleted: { $ne: true } }, { projection: { hubCode: 1 } })
    .toArray();
  const unexpectedActiveHubCodes = activeHubs
    .map((hub) => asKey(hub.hubCode))
    .filter((code) => code && code !== TARGET_HUB_CODE && !RETIRED_HUB_CODES.includes(code));
  assert(
    unexpectedActiveHubCodes.length === 0,
    `Unexpected active hub(s) found; nothing was changed: ${unexpectedActiveHubCodes.join(", ")}`
  );

  const expectedChassis = REAL_VEHICLES.map(([, chassis]) => chassis);
  const expectedChassisSet = new Set<string>(expectedChassis);
  const existingReal = await vehicles
    .find({ chassisNumber: { $in: expectedChassis } })
    .toArray();
  assert(
    existingReal.length === 0 || existingReal.length === REAL_VEHICLES.length,
    `Only ${existingReal.length} of ${REAL_VEHICLES.length} real scooters already exist; refusing a partial import.`
  );

  const existingActiveFleet = await vehicles
    .find({ isDeleted: { $ne: true } }, { projection: { vehicleId: 1, chassisNumber: 1 } })
    .toArray();
  if (existingReal.length === 0) {
    assert(
      existingActiveFleet.length === REAL_VEHICLES.length,
      `Expected the 12 inventoried dummy scooters before import; found ${existingActiveFleet.length}. Nothing was changed.`
    );
  }

  const allVehicles = await vehicles.find({}, { projection: { vehicleId: 1, chassisNumber: 1 } }).toArray();
  const oldVehicleIds = allVehicles
    .filter((vehicle) => !expectedChassisSet.has(asKey(vehicle.chassisNumber)))
    .map((vehicle) => asKey(vehicle.vehicleId))
    .filter(Boolean);
  assert(
    oldVehicleIds.length === 12,
    `Expected exactly 12 old scooter records; found ${oldVehicleIds.length}. Nothing was changed.`
  );

  const plannedVehicles = REAL_VEHICLES.map(([model, chassis, controller], index) => ({
    vehicleId: `EVU-LKO-${String(index + 1).padStart(3, "0")}`,
    registrationNumber: `EVU-NR-${String(index + 1).padStart(3, "0")}`,
    registrationType: "Non-RTO",
    chassisNumber: chassis,
    controllerNumber: controller,
    vehicleModel: model,
    vehicleColor: "Yellow + Teal",
    currentHub: TARGET_HUB_CODE,
  }));

  if (existingReal.length === REAL_VEHICLES.length) {
    for (const planned of plannedVehicles) {
      const match = existingReal.find((vehicle) => asKey(vehicle.chassisNumber) === planned.chassisNumber);
      assert(
        match &&
          asKey(match.vehicleId) === planned.vehicleId &&
          asKey(match.registrationNumber) === planned.registrationNumber &&
          asKey(match.currentHub) === TARGET_HUB_CODE,
        "The existing real fleet does not match this import manifest; refusing to overwrite it."
      );
    }
  } else {
    const duplicateIds = await vehicles.countDocuments({
      $or: [
        { vehicleId: { $in: plannedVehicles.map((vehicle) => vehicle.vehicleId) } },
        { registrationNumber: { $in: plannedVehicles.map((vehicle) => vehicle.registrationNumber) } },
      ],
    });
    assert(duplicateIds === 0, "A generated fleet ID or internal registration number is already in use.");
  }

  const oldHubDocs = await hubs.find({ hubCode: { $in: RETIRED_HUB_CODES } }).toArray();
  const oldHubNames = Array.from(new Set([...RETIRED_HUB_NAMES, ...oldHubDocs.map((hub) => String(hub.hubName || ""))]));
  const bookingScope = {
    $or: [
      { vehicleId: { $in: oldVehicleIds } },
      { currentHub: { $in: RETIRED_HUB_CODES } },
      { startHub: { $in: RETIRED_HUB_CODES } },
    ],
  };
  const oldBookings = await bookings.find(bookingScope, { projection: { bookingId: 1 } }).toArray();
  const bookingIds = oldBookings.map((booking) => String(booking.bookingId || "")).filter(Boolean);
  const openRefunds = await refunds
    .find({
      bookingId: { $in: bookingIds },
      isDeleted: { $ne: true },
      refundStatus: { $in: ["PENDING", "APPROVED", "PROCESSING"] },
    }, { projection: { bookingId: 1, refundStatus: 1, amount: 1 } })
    .toArray();
  const openRefundBookingIds = Array.from(new Set(openRefunds.map((refund) => String(refund.bookingId || "")).filter(Boolean)));

  const planned = {
    mode: APPLY ? "APPLY" : "DRY RUN",
    targetHub: TARGET_HUB_CODE,
    scootersToImport: existingReal.length === REAL_VEHICLES.length ? 0 : REAL_VEHICLES.length,
    oldVehiclesToRetire: oldVehicleIds.length,
    oldHubsToRetire: oldHubDocs.length,
    legacyBookingsToHide: bookingIds.length,
    bookingsRetainedForOpenRefunds: openRefundBookingIds.length,
    unresolvedRefundsRetained: openRefunds.length,
    bookingTransactionsToHide: await transactions.countDocuments({ bookingId: { $in: bookingIds }, isDeleted: { $ne: true } }),
    supportTicketsToHide: await tickets.countDocuments({ $or: [{ bookingId: { $in: bookingIds } }, { vehicleId: { $in: oldVehicleIds } }], isDeleted: { $ne: true } }),
    reviewsToHide: await reviews.countDocuments({ bookingId: { $in: bookingIds }, isDeleted: { $ne: true } }),
    telemetryRowsToHide: await iots.countDocuments({ vehicleId: { $in: oldVehicleIds }, isDeleted: { $ne: true } }),
    batteriesToRetire: await batteries.countDocuments({ $or: [{ vehicleId: { $in: oldVehicleIds } }, { hubId: { $in: RETIRED_HUB_CODES } }, { hubName: { $in: oldHubNames } }], isDeleted: { $ne: true } }),
    swapsToHide: await swaps.countDocuments({ $or: [{ vehicleId: { $in: oldVehicleIds } }, { hubId: { $in: RETIRED_HUB_CODES } }, { hubName: { $in: oldHubNames } }], isDeleted: { $ne: true } }),
  };
  console.log(JSON.stringify(planned, null, 2));
  if (!APPLY) return;

  const openRefundBookingSet = new Set(openRefundBookingIds);
  const hiddenBookingIds = bookingIds.filter((id) => !openRefundBookingSet.has(id));
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      await hubs.updateMany(
        { hubCode: { $in: RETIRED_HUB_CODES } },
        { $set: { isDeleted: true, deletedAt: now, status: "Inactive", updatedBy: "Real fleet cutover" } },
        { session }
      );

      await vehicles.updateMany(
        { vehicleId: { $in: oldVehicleIds } },
        {
          $set: {
            isDeleted: true,
            deletedAt: now,
            isActive: false,
            currentBookingId: "",
            currentRiderId: "",
            assignedRider: "",
            pickupOTPVerified: false,
            updatedBy: "Real fleet cutover",
          },
        },
        { session }
      );

      if (bookingIds.length) {
        await bookings.updateMany(
          { bookingId: { $in: bookingIds } },
          { $set: { isLegacyDemo: true, legacyFleetArchivedAt: now } },
          { session }
        );
      }
      if (hiddenBookingIds.length) {
        await bookings.updateMany(
          { bookingId: { $in: hiddenBookingIds } },
          { $set: { isDeleted: true, deletedAt: now } },
          { session }
        );
      }

      await riders.updateMany(
        { currentBookingId: { $in: bookingIds } },
        {
          $set: { currentBookingId: "", currentTripId: "", activeRide: false },
          $unset: { currentRideStartedAt: "" },
        },
        { session }
      );

      if (bookingIds.length) {
        await transactions.updateMany(
          { bookingId: { $in: bookingIds }, isDeleted: { $ne: true } },
          { $set: { isDeleted: true, deletedAt: now, updatedBy: "Real fleet cutover archive" } },
          { session }
        );
        await refunds.updateMany(
          {
            bookingId: { $in: bookingIds },
            isDeleted: { $ne: true },
            refundStatus: { $in: ["REFUNDED", "REJECTED", "FAILED"] },
          },
          { $set: { isDeleted: true, deletedAt: now, updatedBy: "Real fleet cutover archive" } },
          { session }
        );
        await tickets.updateMany(
          { $or: [{ bookingId: { $in: bookingIds } }, { vehicleId: { $in: oldVehicleIds } }], isDeleted: { $ne: true } },
          { $set: { isDeleted: true, deletedAt: now, updatedBy: "Real fleet cutover archive" } },
          { session }
        );
        await reviews.updateMany(
          { $or: [{ bookingId: { $in: bookingIds } }, { vehicleId: { $in: oldVehicleIds } }, { hubCode: { $in: RETIRED_HUB_CODES } }], isDeleted: { $ne: true } },
          { $set: { isDeleted: true, deletedAt: now } },
          { session }
        );
      }

      await iots.updateMany(
        { vehicleId: { $in: oldVehicleIds }, isDeleted: { $ne: true } },
        { $set: { isDeleted: true, deletedAt: now } },
        { session }
      );
      await batteries.updateMany(
        { $or: [{ vehicleId: { $in: oldVehicleIds } }, { hubId: { $in: RETIRED_HUB_CODES } }, { hubName: { $in: oldHubNames } }], isDeleted: { $ne: true } },
        { $set: { isDeleted: true, deletedAt: now, status: "RETIRED", updatedBy: "Real fleet cutover archive" } },
        { session }
      );
      await swaps.updateMany(
        { $or: [{ vehicleId: { $in: oldVehicleIds } }, { hubId: { $in: RETIRED_HUB_CODES } }, { hubName: { $in: oldHubNames } }], isDeleted: { $ne: true } },
        { $set: { isDeleted: true, deletedAt: now } },
        { session }
      );

      await hubs.updateOne(
        { hubCode: TARGET_HUB_CODE, isDeleted: { $ne: true } },
        {
          $set: {
            hubName: "EVUDDY Vishesh Khand Hub",
            hubLocation: "2/62, Vishesh Khand, Gomti Nagar, Lucknow",
            city: "Lucknow",
            latitude: 26.86581,
            longitude: 81.014562,
            capacity: REAL_VEHICLES.length,
            availableBikes: REAL_VEHICLES.length,
            vehiclesInRide: 0,
            vehiclesUnderMaintenance: 0,
            readyBatteries: 0,
            chargingBatteries: 0,
            damagedBatteries: 0,
            status: "Active",
            isDeleted: false,
            updatedBy: "Real fleet cutover",
          },
          $unset: { deletedAt: "" },
        },
        { session }
      );

      if (existingReal.length === 0) {
        await vehicles.insertMany(
          plannedVehicles.map((plannedVehicle, index) => {
            const [model, chassis, controller] = REAL_VEHICLES[index];
            return {
              ...plannedVehicle,
              vehicleType: "Electric Scooter",
              batteryType: "Swappable",
              hourlyRate: 60,
              dailyRate: 250,
              weeklyRate: 1750,
              monthlyRate: 7500,
              rentToOwnDailyRate: 300,
              rentToOwnMonths: 20,
              securityDeposit: 2500,
              odometer: 0,
              totalDistanceTravelled: 0,
              batteryPercentage: null,
              gpsStatus: "OFFLINE",
              lockStatus: "Locked",
              currentLatitude: null,
              currentLongitude: null,
              vehicleStatus: "Available",
              assignedRider: "",
              currentBookingId: "",
              currentRiderId: "",
              pickupOTPVerified: false,
              isActive: true,
              isDeleted: false,
              totalTrips: 0,
              remarks: "Real fleet; awaiting installed-device telemetry.",
              createdAt: now,
              updatedAt: now,
              vehicleModel: model,
              chassisNumber: chassis,
              controllerNumber: controller,
            };
          }),
          { session }
        );
      }
    });
  } finally {
    await session.endSession();
  }

  const [activeVehicleCount, activeHubCount, visibleBookingCount, unresolvedRefundCount] = await Promise.all([
    vehicles.countDocuments({ isDeleted: { $ne: true }, currentHub: TARGET_HUB_CODE }),
    hubs.countDocuments({ isDeleted: { $ne: true } }),
    bookings.countDocuments({ isDeleted: { $ne: true }, isLegacyDemo: { $ne: true } }),
    refunds.countDocuments({ isDeleted: { $ne: true }, bookingId: { $in: bookingIds }, refundStatus: { $in: ["PENDING", "APPROVED", "PROCESSING"] } }),
  ]);
  assert(activeVehicleCount === REAL_VEHICLES.length, `Post-cutover vehicle check failed: ${activeVehicleCount} active scooters.`);
  assert(activeHubCount === 1, `Post-cutover hub check failed: ${activeHubCount} active hubs.`);
  console.log(JSON.stringify({
    result: "cutover complete",
    activeVehiclesAtRealHub: activeVehicleCount,
    activeHubs: activeHubCount,
    visibleNonLegacyBookings: visibleBookingCount,
    unresolvedLegacyRefundsPreserved: unresolvedRefundCount,
    walletAccountsAndWalletLedger: "preserved",
    kycAndRiderAccounts: "preserved except stale ride pointers",
    auditLogsAndPartners: "preserved",
  }, null, 2));
}

main()
  .catch((error) => {
    console.error("Real fleet cutover did not complete:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
