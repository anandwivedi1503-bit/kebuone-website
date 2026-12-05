"use client";

import { useMemo, useState } from "react";

import DashboardCard from "../DashboardUI/DashboardCard";

type NexularRow = {
  _id: string;
  vehicleId: string;
  currentHub?: string | null;
  currentBookingId?: string | null;
  vehicleStatus?: string;
  nexularDeviceLinked?: boolean;
  nexularDeviceId?: string | null;
  nexularDeviceStatus?: string | null;
  nexularDeviceStatusAt?: string | Date | null;
  nexularVehicleStatus?: string | null;
  nexularVehicleStatusAt?: string | Date | null;
  nexularInternalBatteryVoltage?: number | null;
  nexularExternalBatteryVoltage?: number | null;
  nexularSpeedKmh?: number | null;
  nexularDirectionDegrees?: number | null;
  nexularAltitudeMeters?: number | null;
  nexularHdop?: number | null;
  nexularSatellitesUsed?: number | null;
  nexularPositionHeld?: boolean | null;
  nexularFixAgeSeconds?: number | null;
  nexularGeolocationAt?: string | Date | null;
  nexularPowerUpdatedAt?: string | Date | null;
  nexularLastSyncAt?: string | Date | null;
  nexularLockUpdatedAt?: string | Date | null;
  nexularLockCommandRequestId?: string;
  nexularLockCommandDesired?: string | null;
  nexularLockCommandStatus?: string | null;
  nexularLockCommandUpdatedAt?: string | Date | null;
  currentLat?: number | string | null;
  currentLng?: number | string | null;
  lockStatus?: string | null;
  locationFresh?: boolean | null;
};

type NexularPreview = {
  deviceId: string;
  deviceStatus?: string | null;
  deviceStatusAt?: string | null;
  vehicleStatus?: string | null;
  vehicleStatusAt?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  altitudeMeters?: number | null;
  speedKmh?: number | null;
  directionDegrees?: number | null;
  hdop?: number | null;
  satellitesUsed?: number | null;
  positionHeld?: boolean | null;
  fixAgeSeconds?: number | null;
  locationAt?: string | null;
  internalBatteryVoltage?: number | null;
  externalBatteryVoltage?: number | null;
  powerAt?: string | null;
  lockState?: string | null;
  lockAt?: string | null;
};

const DEMO_DEVICE_ID = "C9-010100-5B-261201-000001";

function formatTime(value: string | Date | null | undefined) {
  if (!value) return "No provider timestamp";
  const date = new Date(value instanceof Date ? value.getTime() : value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "No provider timestamp";
}

function volts(value: number | null | undefined) {
  return value == null || !Number.isFinite(Number(value)) ? "—" : `${Number(value).toFixed(2)} V`;
}

type Props = {
  configured: boolean;
  vehicles: NexularRow[];
  onRefresh: () => void;
  showLinkedTrackers?: boolean;
};

export default function NexularIntegrationPanel({ configured, vehicles, onRefresh, showLinkedTrackers = true }: Props) {
  const [previewDeviceId, setPreviewDeviceId] = useState(DEMO_DEVICE_ID);
  const [preview, setPreview] = useState<NexularPreview | null>(null);
  const [previewMessage, setPreviewMessage] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [mappingVehicleId, setMappingVehicleId] = useState("");
  const [mappingDeviceId, setMappingDeviceId] = useState("");
  const [mappingConfirmed, setMappingConfirmed] = useState(false);
  const [mappingBusy, setMappingBusy] = useState(false);
  const [mappingMessage, setMappingMessage] = useState("");
  const [lockBusyFor, setLockBusyFor] = useState("");
  const [lockMessages, setLockMessages] = useState<Record<string, string>>({});

  const linkedVehicles = useMemo(() => vehicles.filter((vehicle) => vehicle.nexularDeviceLinked), [vehicles]);
  const selectedVehicle = vehicles.find((vehicle) => vehicle._id === mappingVehicleId);

  const fetchPreview = async () => {
    if (!configured || !previewDeviceId.trim() || previewBusy) return;
    setPreviewBusy(true);
    setPreview(null);
    setPreviewMessage("");
    try {
      const response = await fetch("/api/iot/nexular/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: previewDeviceId.trim() }),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(String(result.message || "Unable to fetch provider data."));
      setPreview(result.data as NexularPreview);
      setPreviewMessage(String(result.message || "Read-only provider preview loaded."));
    } catch (error) {
      setPreviewMessage(error instanceof Error ? error.message : "Unable to fetch provider data.");
    } finally {
      setPreviewBusy(false);
    }
  };

  const linkTracker = async () => {
    if (!mappingVehicleId || !mappingDeviceId.trim() || !mappingConfirmed || mappingBusy) return;
    setMappingBusy(true);
    setMappingMessage("");
    try {
      const response = await fetch("/api/iot/nexular/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vehicleRecordId: mappingVehicleId, deviceId: mappingDeviceId.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(String(result.message || "Unable to verify this tracker."));
      setMappingMessage(String(result.message || "Tracker verified and linked."));
      setMappingDeviceId("");
      setMappingConfirmed(false);
      onRefresh();
    } catch (error) {
      setMappingMessage(error instanceof Error ? error.message : "Unable to verify this tracker.");
    } finally {
      setMappingBusy(false);
    }
  };

  const sendLockCommand = async (vehicle: NexularRow, locked: boolean, requestId?: string) => {
    if (lockBusyFor) return;
    let rideEndOTP = "";
    if (!requestId && locked && String(vehicle.vehicleStatus || "") === "In Ride") {
      const entered = window.prompt("Enter the verified ride-end OTP to lock this scooter:");
      if (entered === null) return;
      rideEndOTP = entered.trim();
      if (!rideEndOTP) {
        setLockMessages((current) => ({ ...current, [vehicle.vehicleId]: "Ride-end OTP is required." }));
        return;
      }
    }

    setLockBusyFor(vehicle.vehicleId);
    setLockMessages((current) => ({ ...current, [vehicle.vehicleId]: "Checking Nexular command status…" }));
    try {
      const response = await fetch("/api/iot/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vehicleId: vehicle.vehicleId,
          bookingId: vehicle.currentBookingId || "",
          ...(requestId ? { requestId } : { locked, rideEndOTP }),
        }),
        cache: "no-store",
      });
      const result = await response.json();
      setLockMessages((current) => ({
        ...current,
        [vehicle.vehicleId]: String(result.message || (result.success ? "Command checked." : "Lock command failed.")),
      }));
      onRefresh();
    } catch {
      setLockMessages((current) => ({ ...current, [vehicle.vehicleId]: "Could not reach EVUDDY. Retry the command check." }));
    } finally {
      setLockBusyFor("");
    }
  };

  return (
    <div className="space-y-5">
      <DashboardCard title="Nexular connection" subtitle="The tracker credential stays on the EVUDDY server. Preview is read-only; linked trackers are polled by the server workflow.">
        {!configured ? (
          <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            Add <code>NEXULAR_API_KEY</code> to the private EVUDDY server environment, preserving the issued <code>s:</code> prefix, then restart the website service. Never place the key in this page or in chat.
          </p>
        ) : (
          <p className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">Server credential is configured. The dashboard never receives the key itself.</p>
        )}

        <div className="rounded-2xl border border-slate-200 p-4">
          <h3 className="font-bold text-[#0A1134]">Preview Nexular demo data</h3>
          <p className="mt-1 text-sm text-slate-600">Fetch a single snapshot directly from Nexular. This does not link the demo tracker to a scooter or save the preview in EVUDDY.</p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input
              value={previewDeviceId}
              onChange={(event) => setPreviewDeviceId(event.target.value)}
              maxLength={160}
              autoComplete="off"
              spellCheck={false}
              aria-label="Nexular device ID for read-only preview"
              className="h-12 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm"
            />
            <button type="button" onClick={() => void fetchPreview()} disabled={!configured || previewBusy || !previewDeviceId.trim()} className="h-12 rounded-xl bg-[#0A1134] px-5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">
              {previewBusy ? "Fetching…" : "Fetch provider data"}
            </button>
          </div>
          {previewMessage ? <p role="status" className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{previewMessage}</p> : null}
          {preview ? (
            <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div><span className="font-semibold">Tracker</span><div>{preview.deviceStatus || "No status"}</div><div className="text-xs text-slate-500">{formatTime(preview.deviceStatusAt)}</div></div>
              <div><span className="font-semibold">Vehicle state</span><div>{preview.vehicleStatus || "No status"}</div><div className="text-xs text-slate-500">{formatTime(preview.vehicleStatusAt)}</div></div>
              <div><span className="font-semibold">Lock reading</span><div>{preview.lockState || "No reading"}</div><div className="text-xs text-slate-500">{formatTime(preview.lockAt)}</div></div>
              <div><span className="font-semibold">GPS</span><div>{preview.latitude == null || preview.longitude == null ? "No coordinates" : `${Number(preview.latitude).toFixed(6)}, ${Number(preview.longitude).toFixed(6)}`}</div><div className="text-xs text-slate-500">{formatTime(preview.locationAt)}{preview.positionHeld ? " · cached/held fix" : ""}{Number(preview.fixAgeSeconds || 0) > 0 ? ` · ${Number(preview.fixAgeSeconds).toFixed(0)}s old` : ""}</div></div>
              <div><span className="font-semibold">GPS quality and motion</span><div>{preview.speedKmh == null ? "—" : `${Number(preview.speedKmh).toFixed(1)} km/h`}{preview.directionDegrees == null ? "" : ` · ${Number(preview.directionDegrees).toFixed(0)}°`}</div><div className="text-xs text-slate-500">HDOP {preview.hdop ?? "—"} · {preview.satellitesUsed ?? "—"} satellites · altitude {preview.altitudeMeters == null ? "—" : `${Number(preview.altitudeMeters).toFixed(1)} m`}</div></div>
              <div><span className="font-semibold">Power values</span><div>Tracker battery {volts(preview.internalBatteryVoltage)}</div><div>External supply {volts(preview.externalBatteryVoltage)}</div><div className="text-xs text-slate-500">{formatTime(preview.powerAt)} · voltage only, not scooter battery SOC</div></div>
            </div>
          ) : null}
        </div>
      </DashboardCard>

      <DashboardCard title="Link an installed tracker" subtitle="Use this only after Nexular confirms the tracker is physically installed on the selected EVUDDY scooter. Do not link a demo tracker to a live scooter.">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
          <label className="block text-sm font-semibold text-[#0A1134]">EVUDDY scooter
            <select value={mappingVehicleId} onChange={(event) => setMappingVehicleId(event.target.value)} className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-white px-4 font-normal">
              <option value="">Select a loaded scooter</option>
              {vehicles.map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.vehicleId}{vehicle.currentHub ? ` · ${vehicle.currentHub}` : ""}{vehicle.nexularDeviceLinked ? " · tracker linked" : ""}</option>)}
            </select>
          </label>
          <label className="block text-sm font-semibold text-[#0A1134]">Nexular device ID
            <input value={mappingDeviceId} onChange={(event) => setMappingDeviceId(event.target.value)} maxLength={160} autoComplete="off" spellCheck={false} placeholder="Enter the installed tracker ID" className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-white px-4 font-normal" />
          </label>
          <button type="button" onClick={() => void linkTracker()} disabled={!configured || !mappingVehicleId || !mappingDeviceId.trim() || !mappingConfirmed || mappingBusy} className="h-12 rounded-xl bg-[#0A1134] px-5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{mappingBusy ? "Verifying…" : "Verify and link"}</button>
        </div>
        {selectedVehicle?.nexularDeviceLinked ? <p className="mt-2 text-xs text-slate-500">This scooter already has a tracker ID. Linking a replacement is allowed only if Nexular verifies it; confirm the installation record before continuing.</p> : null}
        <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={mappingConfirmed} onChange={(event) => setMappingConfirmed(event.target.checked)} className="mt-1" />
          I confirmed this device ID belongs to the physical tracker installed on the selected scooter.
        </label>
        {mappingMessage ? <p role="status" className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{mappingMessage}</p> : null}
        <p className="mt-3 text-xs text-slate-500">Loaded fleet records: {vehicles.length}. Use “Load older vehicle records” above to find scooters on later pages.</p>
      </DashboardCard>

      {showLinkedTrackers ? (
      <DashboardCard title="Linked Nexular trackers" subtitle="Shows the provider's latest values and timestamps. GPS map markers use fresh, non-cached fixes only; Nexular voltage is not presented as traction-battery percentage.">
        {linkedVehicles.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">No Nexular trackers are linked yet. Use the read-only preview for the demo device. Link a tracker after physical installation is confirmed.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {linkedVehicles.map((vehicle) => {
              const requestPending = ["REQUESTING", "PENDING"].includes(String(vehicle.nexularLockCommandStatus || "").toUpperCase());
              const inRide = String(vehicle.vehicleStatus || "") === "In Ride";
              const canUnlockForPickup = String(vehicle.vehicleStatus || "") === "Ready For Pickup" && Boolean(vehicle.currentBookingId);
              return (
                <article key={vehicle._id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-[#0A1134]">{vehicle.vehicleId} · {vehicle.nexularDeviceStatus || "Unknown tracker status"}</h3>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{vehicle.nexularVehicleStatus || "Vehicle state unknown"}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
                    <div><b>Lock</b><div>{vehicle.lockStatus || "No fresh lock reading"}</div><small className="text-slate-500">{formatTime(vehicle.nexularLockUpdatedAt)}</small></div>
                    <div><b>GPS</b><div>{vehicle.locationFresh && vehicle.currentLat != null && vehicle.currentLng != null ? `${Number(vehicle.currentLat).toFixed(6)}, ${Number(vehicle.currentLng).toFixed(6)}` : vehicle.nexularPositionHeld || Number(vehicle.nexularFixAgeSeconds || 0) > 0 ? "Cached fix (not on live map)" : "No fresh fix"}</div><small className="text-slate-500">{formatTime(vehicle.nexularGeolocationAt)} · HDOP {vehicle.nexularHdop ?? "—"}</small></div>
                    <div><b>Speed / heading</b><div>{vehicle.nexularSpeedKmh == null ? "—" : `${Number(vehicle.nexularSpeedKmh).toFixed(1)} km/h`}{vehicle.nexularDirectionDegrees == null ? "" : ` · ${Number(vehicle.nexularDirectionDegrees).toFixed(0)}°`}</div><small className="text-slate-500">{vehicle.nexularSatellitesUsed ?? "—"} satellites · altitude {vehicle.nexularAltitudeMeters == null ? "—" : `${Number(vehicle.nexularAltitudeMeters).toFixed(1)} m`}</small></div>
                    <div><b>Voltages</b><div>Tracker {volts(vehicle.nexularInternalBatteryVoltage)} · supply {volts(vehicle.nexularExternalBatteryVoltage)}</div><small className="text-slate-500">{formatTime(vehicle.nexularPowerUpdatedAt)}</small></div>
                  </div>
                  <p className="mt-3 break-all text-xs text-slate-500">Nexular device: {vehicle.nexularDeviceId || "—"}</p>
                  <p className="mt-3 text-xs text-slate-500">Last EVUDDY poll: {formatTime(vehicle.nexularLastSyncAt)} · Booking: {vehicle.currentBookingId || "none"}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {requestPending ? <button type="button" disabled={lockBusyFor === vehicle.vehicleId} onClick={() => void sendLockCommand(vehicle, vehicle.nexularLockCommandDesired === "LOCKED", vehicle.nexularLockCommandRequestId)} className="rounded-lg bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900 disabled:opacity-50">{lockBusyFor === vehicle.vehicleId ? "Checking…" : "Check pending lock command"}</button> : null}
                    {!requestPending ? <button type="button" disabled={lockBusyFor === vehicle.vehicleId} onClick={() => void sendLockCommand(vehicle, true)} className="rounded-lg bg-[#0A1134] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Lock scooter</button> : null}
                    {!requestPending && canUnlockForPickup ? <button type="button" disabled={lockBusyFor === vehicle.vehicleId} onClick={() => void sendLockCommand(vehicle, false)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-800 disabled:opacity-50">Unlock for verified pickup</button> : null}
                  </div>
                  {inRide ? <p className="mt-2 text-xs text-amber-800">In-ride locking requires scooter return, zero unpaid balance, and the verified ride-end OTP.</p> : null}
                  {lockMessages[vehicle.vehicleId] ? <p role="status" className="mt-2 text-xs text-slate-600">{lockMessages[vehicle.vehicleId]}</p> : null}
                </article>
              );
            })}
          </div>
        )}
      </DashboardCard>
      ) : null}
    </div>
  );
}
