"use client";

import { useEffect, useState } from "react";
import CashCollectForm from "./CashCollectForm";
import { formatVehicleStickerCode } from "@/lib/vehicleStickerCode";

type BookingLite = {
  bookingId?: string;
  userName?: string;
  userPhone?: string;
  vehicleStickerCode?: string;
  pendingAmount?: number;
  scheduledDue?: number;
  paymentStatus?: string;
  rideStatus?: string;
  pickupOTPGenerated?: boolean;
  pickupPaymentMinimumMet?: boolean;
  pickupPaymentTopUp?: number;
  startHub?: string;
  pickupHubName?: string;
  pickupOTPVerified?: boolean;
  rideEndOTPGenerated?: boolean;
  riderReturnedAt?: string | Date;
  rentalMode?: string;
  ownershipTransferred?: boolean;
};

type VehicleLite = {
  vehicleId?: string;
  stickerCode?: string;
  chassisNumber?: string;
  currentBookingId?: string;
  vehicleStatus?: string;
  currentHub?: string;
  currentBatteryId?: string;
};

export default function VehicleRideOtpCell({
  vehicle,
  booking,
  onDone,
}: {
  vehicle: VehicleLite;
  booking?: BookingLite | null;
  onDone?: () => void;
}) {
  const [pickupOtp, setPickupOtp] = useState("");
  const [handoverBatteryPercentage, setHandoverBatteryPercentage] = useState("");
  const [identityConfirmed, setIdentityConfirmed] = useState(false);
  const [rideEndOtp, setRideEndOtp] = useState("");
  const [returnBatteryPercentage, setReturnBatteryPercentage] = useState("");
  const [showPickupOtpForm, setShowPickupOtpForm] = useState(false);
  const [endHub, setEndHub] = useState(
    String(booking?.startHub || booking?.pickupHubName || vehicle.currentHub || "")
  );
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const status = String(booking?.rideStatus || vehicle.vehicleStatus || "");
  const bookingId = booking?.bookingId || vehicle.currentBookingId || "";
  const pending = Number(booking?.pendingAmount || 0);
  const pickupVerified = Boolean(booking?.pickupOTPVerified);
  const isRentToOwn = String(booking?.rentalMode || "") === "Rent To Own";
  const ownershipDone = Boolean(booking?.ownershipTransferred);
  const stickerCode = String(vehicle.stickerCode || booking?.vehicleStickerCode || "").trim();
  const endOtpReady = Boolean(booking?.rideEndOTPGenerated || booking?.riderReturnedAt);
  const deskStatuses = [
    "Booked",
    "Reserved",
    "Payment Pending",
    "Ready For Pickup",
    "In Ride",
  ];
  const pickupEligible = Boolean(booking?.pickupPaymentMinimumMet);
  const pickupGenerated = Boolean(booking?.pickupOTPGenerated);
  const canPreparePickup =
    pickupEligible &&
    !pickupVerified &&
    ["Booked", "Reserved", "Payment Pending", "Ready For Pickup"].includes(status);
  const needsPickupPreparation =
    canPreparePickup && (status !== "Ready For Pickup" || !pickupGenerated);

  useEffect(() => {
    setIdentityConfirmed(false);
    setPickupOtp("");
    setHandoverBatteryPercentage("");
    setRideEndOtp("");
    setReturnBatteryPercentage("");
    setShowPickupOtpForm(false);
  }, [bookingId]);

  if (!bookingId || !deskStatuses.includes(status)) {
    return <span className="text-slate-400">—</span>;
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote("");
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const preparePickup = () =>
    run(async () => {
      const res = await fetch("/api/rides/generate-pickup-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId }),
      });
      const data = await res.json();
      setNote(data.message || (data.success ? "Pickup OTP prepared." : "Unable to prepare OTP."));
      if (data.success) onDone?.();
    });

  const confirmPickup = () => {
    if (!pickupOtp.trim()) {
      setNote("Enter pickup OTP from the rider.");
      return;
    }
    if (!identityConfirmed) {
      setNote("Check the rider's approved KYC photo and name before handing over the scooter.");
      return;
    }
    const batteryPercentage = Number(handoverBatteryPercentage);
    if (
      handoverBatteryPercentage.trim() === "" ||
      !Number.isFinite(batteryPercentage) ||
      batteryPercentage < 0 ||
      batteryPercentage > 100
    ) {
      setNote("Read and enter the scooter display's battery percentage (0–100) before handover.");
      return;
    }
    const confirmed = window.confirm(
      "Confirm the present rider matches the approved KYC and the pickup OTP is valid? The identity check will be recorded."
    );
    if (!confirmed) return;
    void run(async () => {
      const res = await fetch("/api/rides/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          pickupOTP: pickupOtp.trim(),
          identityConfirmed: true,
          handoverBatteryPercentage: batteryPercentage,
        }),
      });
      const data = await res.json();
      setNote(data.message || (data.success ? "Unlocked." : "Failed."));
      if (data.success) {
        setPickupOtp("");
        setHandoverBatteryPercentage("");
        onDone?.();
      }
    });
  };

  const takeBack = () =>
    run(async () => {
      if (pending > 0.009) {
        setNote(`Pay remaining ₹${pending.toFixed(2)} first. Ride end OTP is not issued yet.`);
        return;
      }
      if (!rideEndOtp.trim() || !endHub.trim()) {
        setNote("Enter ride end OTP and return hub.");
        return;
      }
      const batteryPercentage = Number(returnBatteryPercentage);
      if (
        returnBatteryPercentage.trim() === "" ||
        !Number.isFinite(batteryPercentage) ||
        batteryPercentage < 0 ||
        batteryPercentage > 100
      ) {
        setNote("Read and enter the returned scooter display's battery percentage (0–100).");
        return;
      }
      const res = await fetch("/api/rides/end", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          rideEndOTP: rideEndOtp.trim(),
          endHub: endHub.trim(),
          batteryPercentageAtReturn: batteryPercentage,
        }),
      });
      const data = await res.json();
      setNote(data.message || (data.success ? "Returned. Thank you." : "Failed."));
      if (data.success) {
        setRideEndOtp("");
        setReturnBatteryPercentage("");
        onDone?.();
      }
    });

  return (
    <div className="min-w-[230px] space-y-2.5 text-left">
      <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-emerald-900">
        Scooter sticker <span className="ml-1 font-mono text-base">{stickerCode ? formatVehicleStickerCode(stickerCode) : "Not assigned"}</span>
      </p>
      <p className="text-xs font-medium text-slate-500">Fleet ID: {vehicle.vehicleId || "Not assigned"}</p>
      <p className="text-xs font-semibold text-slate-500">{bookingId}</p>
      {booking?.userName || booking?.userPhone ? (
        <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700">
          Rider: {booking.userName || "Name unavailable"}{booking.userPhone ? ` · ${booking.userPhone}` : ""}
        </p>
      ) : null}
      {pending > 0.009 ? (
        <CashCollectForm
          bookingId={bookingId}
          pendingAmount={pending}
          dueNowAmount={Number(booking?.scheduledDue ?? pending)}
          onDone={onDone}
        />
      ) : null}
      {needsPickupPreparation ? (
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-700">Pickup handover · Step 1</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void preparePickup()}
            className="h-10 w-full rounded-xl bg-[#0A1134] text-sm font-bold text-white disabled:opacity-60"
          >
            {busy ? "Preparing..." : "Prepare pickup OTP"}
          </button>
          <p className="text-xs leading-4 text-slate-500">After preparation, the rider shares the OTP from Book EV. Enter it here to verify and unlock.</p>
        </div>
      ) : null}
      {status === "Ready For Pickup" && !pickupVerified && pickupGenerated ? (
        <>
          {!showPickupOtpForm ? (
            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-700">Pickup handover · Step 2</p>
              <button
                type="button"
                onClick={() => setShowPickupOtpForm(true)}
                className="h-10 w-full rounded-xl bg-[#16A34A] text-sm font-bold text-white"
              >
                Enter rider’s pickup OTP
              </button>
            </div>
          ) : (
            <>
              <input
                value={pickupOtp}
                onChange={(e) => setPickupOtp(e.target.value)}
                placeholder="Enter pickup OTP from rider"
                inputMode="numeric"
                maxLength={6}
                className="h-10 w-full rounded-xl border px-3 text-sm"
              />
              <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs leading-5 text-amber-950">
                <input
                  type="checkbox"
                  checked={identityConfirmed}
                  onChange={(e) => setIdentityConfirmed(e.target.checked)}
                  className="mt-1"
                />
                <span>I checked the rider present against the approved KYC photo and registered name. I will hand the scooter only to this rider.</span>
              </label>
              <p className="text-xs leading-4 text-slate-500">
                Read the scooter display at handover. {vehicle.currentBatteryId ? `Linked pack: ${vehicle.currentBatteryId}.` : "No pack ID is linked yet."} This is a staff inspection reading, not a live BatterySmart feed.
              </p>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                inputMode="decimal"
                value={handoverBatteryPercentage}
                onChange={(e) => setHandoverBatteryPercentage(e.target.value)}
                placeholder="Battery display % at handover"
                className="h-10 w-full rounded-xl border px-3 text-sm"
              />
              <button
                type="button"
                disabled={busy || !identityConfirmed}
                onClick={() => void confirmPickup()}
                className="h-10 w-full rounded-xl bg-[#16A34A] text-sm font-bold text-white disabled:opacity-60"
              >
                {busy ? "Verifying..." : "Verify OTP and unlock"}
              </button>
            </>
          )}
        </>
      ) : status === "Ready For Pickup" && pickupVerified ? (
        <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
          Unlocked. Waiting for rider to swipe Ride started on Book EV.
        </p>
      ) : isRentToOwn && (status === "In Ride" || status === "Ready For Pickup") ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
          {ownershipDone
            ? "Ownership transferred. Do not take this scooter back."
            : "Rent to Own — rider keeps the scooter. Collect the GST-included daily fare each day if pending. No ride-end OTP."}
        </p>
      ) : status === "In Ride" && pending > 0.009 ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          Remaining can also be paid on Book EV. Then the rider swipes Ride end.
        </p>
      ) : status === "In Ride" && !endOtpReady ? (
        <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
          Waiting for rider to swipe Ride end. Then enter the ride end OTP here.
        </p>
      ) : status === "In Ride" && endOtpReady ? (
        <>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-700">Ride return · enter rider’s ride-end OTP</p>
          <input
            value={rideEndOtp}
            onChange={(e) => setRideEndOtp(e.target.value)}
            placeholder="Enter ride-end OTP"
            className="h-10 w-full rounded-xl border px-3 text-sm"
          />
          <input
            value={endHub}
            onChange={(e) => setEndHub(e.target.value)}
            placeholder="Return hub"
            className="h-10 w-full rounded-xl border px-3 text-sm"
          />
          <p className="text-xs leading-4 text-slate-500">Read the scooter display and confirm the fitted pack ID before recording this staff inspection. {vehicle.currentBatteryId ? `Linked pack: ${vehicle.currentBatteryId}.` : "No pack ID is linked yet."}</p>
          <input
            type="number"
            min={0}
            max={100}
            step="0.1"
            inputMode="decimal"
            value={returnBatteryPercentage}
            onChange={(e) => setReturnBatteryPercentage(e.target.value)}
            placeholder="Battery display % at return"
            className="h-10 w-full rounded-xl border px-3 text-sm"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void takeBack()}
            className="h-10 w-full rounded-xl bg-[#0F172A] text-sm font-bold text-white disabled:opacity-60"
          >
            {busy ? "Confirming return..." : "Verify OTP and confirm return"}
          </button>
        </>
      ) : status === "Completed" ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
          Thank you — scooter is back in the yard. See you next ride.
        </p>
      ) : ["Booked", "Reserved", "Payment Pending"].includes(status) &&
        !pickupEligible &&
        pending > 0.009 ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          Pay ₹{Number(booking?.pickupPaymentTopUp || 0).toFixed(2)} more before pickup OTP.
        </p>
      ) : pending <= 0.009 ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
          Pickup OTP appears on Book EV after full rider payment, or after Helpdesk records an eligible cash collection. Rent to Own requires its full daily amount.
        </p>
      ) : null}
      {note ? <p className="text-xs text-slate-600">{note}</p> : null}
    </div>
  );
}
