import mongoose from "mongoose";
import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;

loadEnvConfig(process.cwd());

const APPLY = process.argv.includes("--apply");
const HUB_CODE = "EVU-LKO-VISHESH";
const VEHICLES = [
  ["R6VA003COTL185057", "057"],
  ["R6VA003COTL181337", "337"],
  ["R6VA003COTL186180", "180"],
  ["R6VA003COTL180252", "252"],
  ["R6VA003COTL180249", "249"],
  ["R6VA003COTL181385", "385"],
  ["R6VA003COTL185179", "179"],
  ["R6VA003COTL180258", "258"],
  ["R6VA003COTL185058", "058"],
  ["R6VA013COTL177835", "835"],
  ["R6VA003COTL185093", "093"],
  ["SSAPZL2606CH0149", "149"],
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function key(value) {
  return String(value || "").trim().toUpperCase();
}

async function main() {
  assert(process.env.MONGODB_URI, "MONGODB_URI is not configured.");
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  assert(db, "MongoDB did not select a database.");
  const vehicles = db.collection("vehicles");
  const hubs = db.collection("hubs");
  const hub = await hubs.findOne({ hubCode: HUB_CODE, status: "Active", isDeleted: { $ne: true } });
  assert(hub, `Active hub ${HUB_CODE} was not found; no scooters were imported.`);

  const planned = VEHICLES.map(([chassisNumber, stickerCode], index) => ({
    vehicleId: `EVU-LKO-${String(index + 13).padStart(3, "0")}`,
    registrationNumber: `EVU-NR-${String(index + 13).padStart(3, "0")}`,
    registrationType: "Non-RTO",
    chassisNumber,
    stickerCode,
    vehicleType: "Electric Scooter",
    vehicleModel: "Electric Scooter",
    vehicleColor: "",
    color: "",
    controllerNumber: "",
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
    currentHub: HUB_CODE,
    vehicleStatus: "Available",
    assignedRider: "",
    currentBookingId: "",
    currentRiderId: "",
    pickupOTPVerified: false,
    isActive: true,
    isDeleted: false,
    totalTrips: 0,
    remarks: `Batch 2026-52 · QR EVS-${stickerCode} · generic model field pending supplier details; yard checks scooter before handover.`,
  }));

  const chassisNumbers = planned.map((vehicle) => vehicle.chassisNumber);
  const vehicleIds = planned.map((vehicle) => vehicle.vehicleId);
  const registrationNumbers = planned.map((vehicle) => vehicle.registrationNumber);
  const stickerCodes = planned.map((vehicle) => vehicle.stickerCode);
  const existingBatch = await vehicles.find({ chassisNumber: { $in: chassisNumbers } }).toArray();
  for (const existing of existingBatch) {
    const expected = planned.find((row) => row.chassisNumber === key(existing.chassisNumber));
    assert(expected, "Unexpected chassis was found in this batch.");
    assert(
      key(existing.vehicleId) === expected.vehicleId &&
      key(existing.registrationNumber) === expected.registrationNumber &&
      key(existing.currentHub) === HUB_CODE &&
      key(existing.stickerCode) === expected.stickerCode,
      `Chassis ${expected.chassisNumber} is already linked to a different fleet record; no import was applied.`
    );
  }
  const missing = planned.filter((vehicle) => !existingBatch.some((row) => key(row.chassisNumber) === vehicle.chassisNumber));
  if (missing.length) {
    const conflicts = await vehicles.find({
      $or: [
        { vehicleId: { $in: vehicleIds } },
        { registrationNumber: { $in: registrationNumbers } },
        { chassisNumber: { $in: chassisNumbers } },
        { stickerCode: { $in: stickerCodes } },
      ],
    }, { projection: { vehicleId: 1, registrationNumber: 1, chassisNumber: 1, stickerCode: 1 } }).toArray();
    for (const conflict of conflicts) {
      const expected = planned.find((row) => row.chassisNumber === key(conflict.chassisNumber));
      assert(
        expected && key(conflict.vehicleId) === expected.vehicleId && key(conflict.stickerCode) === expected.stickerCode,
        `A fleet ID, internal number, chassis, or EVS sticker code is already in use (${key(conflict.vehicleId) || key(conflict.stickerCode)}); no import was applied.`
      );
    }
  }

  if (!APPLY) {
    console.log(JSON.stringify({ mode: "dry-run", batch: "2026-52", hub: HUB_CODE, total: planned.length, alreadyLinked: existingBatch.length, toAdd: missing.length, ids: planned.map((row) => ({ vehicleId: row.vehicleId, sticker: `EVS-${row.stickerCode}`, chassisNumber: row.chassisNumber })) }, null, 2));
    return;
  }

  const now = new Date();
  let inserted = 0;
  for (const vehicle of missing) {
    try {
      await vehicles.insertOne({ ...vehicle, createdAt: now, updatedAt: now });
      inserted += 1;
    } catch (error) {
      if (!(error && typeof error === "object" && Number(error.code) === 11000)) throw error;
      const confirmed = await vehicles.findOne({ chassisNumber: vehicle.chassisNumber });
      assert(confirmed && key(confirmed.vehicleId) === vehicle.vehicleId && key(confirmed.stickerCode) === vehicle.stickerCode, `Concurrent import conflict for ${vehicle.chassisNumber}.`);
    }
  }
  const availableCount = await vehicles.countDocuments({ currentHub: HUB_CODE, isDeleted: { $ne: true }, vehicleStatus: "Available" });
  await hubs.updateOne(
    { _id: hub._id },
    { $set: { availableBikes: availableCount, capacity: Math.max(Number(hub.capacity || 0), availableCount), updatedAt: now } }
  );
  const finalBatch = await vehicles.find({ chassisNumber: { $in: chassisNumbers } }, { projection: { vehicleId: 1, registrationNumber: 1, stickerCode: 1, chassisNumber: 1, currentHub: 1, vehicleStatus: 1 } }).toArray();
  assert(finalBatch.length === planned.length, `Only ${finalBatch.length}/${planned.length} scooters are linked after import.`);
  const validLifecycleStatuses = new Set(["Available", "In Ride", "Ready For Pickup", "Booked", "Maintenance", "Damaged", "Low Battery"]);
  assert(finalBatch.every((row) => row.currentHub === HUB_CODE && validLifecycleStatuses.has(String(row.vehicleStatus || ""))),
    "A scooter is missing from the Vishesh Khand hub or has an unknown fleet status.");
  const batchAvailable = finalBatch.filter((row) => row.vehicleStatus === "Available").length;
  const batchAssigned = finalBatch.filter((row) => ["In Ride", "Ready For Pickup", "Booked"].includes(String(row.vehicleStatus || ""))).length;
  const batchHeld = finalBatch.filter((row) => ["Maintenance", "Damaged", "Low Battery"].includes(String(row.vehicleStatus || ""))).length;
  console.log(JSON.stringify({ result: "batch linked", batch: "2026-52", hub: HUB_CODE, inserted, totalLinked: finalBatch.length,
    availableInBatch: batchAvailable, assignedOrReservedInBatch: batchAssigned, heldForInspectionInBatch: batchHeld,
    availableAtHub: availableCount, stickerCodes: planned.map((row) => `EVS-${row.stickerCode}`) }, null, 2));
}

main()
  .catch((error) => {
    console.error("New scooter batch import did not complete:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
