import Vehicle from "@/models/Vehicle";
import { nextVehicleStickerCode, withVehicleStickerCodes } from "@/lib/vehicleStickerCode";

let stickerIndexPromise: Promise<string> | null = null;

async function ensureStickerCodeIndex() {
  if (!stickerIndexPromise) {
    stickerIndexPromise = Vehicle.collection
      .createIndex(
        { stickerCode: 1 },
        {
          unique: true,
          name: "unique_vehicle_sticker_code",
          partialFilterExpression: { stickerCode: { $type: "string", $gt: "" } },
        }
      )
      .catch((error) => {
        stickerIndexPromise = null;
        throw error;
      });
  }
  await stickerIndexPromise;
}

export async function allocateVehicleStickerCode(chassisNumber: string) {
  await ensureStickerCodeIndex();
  // Keep a printed code reserved even if its scooter is later archived.
  const vehicles = await Vehicle.find({})
    .select("stickerCode chassisNumber vehicleId")
    .lean();
  const codedVehicles = withVehicleStickerCodes(vehicles);
  return nextVehicleStickerCode(
    chassisNumber,
    codedVehicles.map((vehicle) => vehicle.stickerCode)
  );
}
