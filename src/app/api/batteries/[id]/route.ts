import { denyStaffDeletes, isAdminAuthenticated,
  requireAdminDashboards, unauthorizedResponse } from "@/lib/adminAuth";
import { API_DASHBOARDS } from "@/lib/adminCan";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Battery from "@/models/Battery";
import Vehicle from "@/models/Vehicle";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireAdminDashboards(...API_DASHBOARDS.batteries);
    if (gate.error) return gate.error;
    await connectDB();

    const { id } = await params;
    const body = await req.json();
    const currentBattery = await Battery.findById(id).select("chargePercentage chargeReadingAt").lean() as {
      chargePercentage?: number | null;
      chargeReadingAt?: Date | string;
    } | null;
    if (!currentBattery) {
      return NextResponse.json({ success: false, message: "Battery not found." }, { status: 404 });
    }
    if (
      body.status === "READY" &&
      body.chargePercentage === undefined &&
      (!currentBattery.chargeReadingAt || currentBattery.chargePercentage == null)
    ) {
      return NextResponse.json(
        { success: false, message: "Record a measured charge before marking this pack READY." },
        { status: 400 }
      );
    }
    delete body.chargeReadingAt;
    delete body.chargeReadingSource;
    delete body.healthReadingAt;
    delete body.healthReadingSource;
    if (
  body.chargePercentage !== undefined &&
  (String(body.chargePercentage).trim() === "" || !Number.isFinite(Number(body.chargePercentage)) || Number(body.chargePercentage) < 0 ||
    Number(body.chargePercentage) > 100)
) {
  return NextResponse.json(
    {
      success: false,
      message: "Charge must be between 0 and 100.",
    },
    { status: 400 }
  );
}

if (
  body.batteryHealth !== undefined &&
  (String(body.batteryHealth).trim() === "" || !Number.isFinite(Number(body.batteryHealth)) || Number(body.batteryHealth) < 0 ||
    Number(body.batteryHealth) > 100)
) {
  return NextResponse.json(
    {
      success: false,
      message: "Battery health must be between 0 and 100.",
    },
    { status: 400 }
  );
}

if (
  body.cycleCount !== undefined &&
  Number(body.cycleCount) < 0
) {
  return NextResponse.json(
    {
      success: false,
      message: "Cycle count cannot be negative.",
    },
    { status: 400 }
  );
}

if (body.status === "CHARGING") {
  body.lastChargedAt = new Date();
}

const readingAt = new Date();
if (body.chargePercentage !== undefined) {
  body.chargeReadingAt = readingAt;
  body.chargeReadingSource = "STAFF_INSPECTION";
}
if (body.batteryHealth !== undefined) {
  body.healthReadingAt = readingAt;
  body.healthReadingSource = "STAFF_INSPECTION";
}

    const battery = await Battery.findByIdAndUpdate(
      id,
      body,
      { new: true }
    );

    if (
      battery?.vehicleId &&
      (String(battery.status || "") === "IN-VEHICLE" ||
        body.chargePercentage !== undefined)
    ) {
      await Vehicle.findOneAndUpdate(
        { vehicleId: battery.vehicleId },
        {
          $set: {
            ...(battery.chargePercentage != null && battery.chargeReadingAt
              ? {
                  batteryPercentage: Number(battery.chargePercentage),
                  batteryReadingAt: battery.chargeReadingAt,
                  batteryReadingSource: battery.chargeReadingSource || "STAFF_INSPECTION",
                }
              : {}),
            currentBatteryId: battery.batteryId,
          },
        }
      );
    }

    return NextResponse.json({
      success: true,
      data: battery,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: String(error),
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
        const gate = await requireAdminDashboards(...API_DASHBOARDS.batteries);
    if (gate.error) return gate.error;
    const blockedDelete = await denyStaffDeletes();
    if (blockedDelete) return blockedDelete;

        
    await connectDB();

    const { id } = await params;

    const battery = await Battery.findById(id);

if (!battery) {
  return NextResponse.json(
    {
      success: false,
      message: "Battery not found.",
    },
    { status: 404 }
  );
}

if (battery.vehicleId) {
  return NextResponse.json(
    {
      success: false,
      message: "Remove battery from vehicle before deleting.",
    },
    { status: 400 }
  );
}

    await Battery.findByIdAndDelete(id);

    return NextResponse.json({
      success: true,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: String(error),
      },
      { status: 500 }
    );
  }
}
