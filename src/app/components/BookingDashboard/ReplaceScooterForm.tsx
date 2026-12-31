"use client";

import { useEffect, useState } from "react";

type AvailableScooter = { vehicleId: string; stickerCode?: string; vehicleModel?: string; currentHub?: string; vehicleStatus?: string; currentBookingId?: string; isActive?: boolean };

export default function ReplaceScooterForm({ booking, onDone }: { booking: any; onDone: (vehicleId: string, stickerCode?: string) => void }) {
  const [vehicleId, setVehicleId] = useState("");
  const [reason, setReason] = useState("");
  const [oldVehicleStatus, setOldVehicleStatus] = useState<"Available" | "Maintenance" | "Damaged">("Available");
  const [scooters, setScooters] = useState<AvailableScooter[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const hub = String(booking.currentHub || booking.startHub || "").trim().toUpperCase();
  useEffect(() => {
    let active = true;
    setLoading(true); setLoadError(""); setScooters([]);
    const load = async () => {
      const rows: AvailableScooter[] = [];
      let cursor = "";
      do {
        const params = new URLSearchParams({ limit: "500" });
        if (cursor) params.set("cursor", cursor);
        const response = await fetch("/api/vehicles?" + params.toString(), { cache: "no-store" });
        const data = await response.json();
        if (!response.ok || !data.success || !Array.isArray(data.data)) throw new Error("Could not load available scooters.");
        rows.push(...data.data);
        const next = String(data.pagination?.nextCursor || "");
        if (!data.pagination?.hasMore || !next || next === cursor) break;
        cursor = next;
      } while (active);
      if (active) setScooters(rows.filter(row => row.vehicleStatus === "Available" && !row.currentBookingId &&
        row.isActive !== false && row.vehicleId !== booking.vehicleId &&
        (!hub || String(row.currentHub || "").trim().toUpperCase() === hub)));
    };
    void load().catch(() => { if (active) setLoadError("Could not load available scooters. Close and reopen to retry."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [hub, booking.vehicleId]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const save = async () => {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/bookings/reassign-scooter", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.bookingId, vehicleId: vehicleId.trim().toUpperCase(), reason, oldVehicleStatus }) });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not replace scooter.");
      setMessage(data.message); onDone(String(data.vehicleId), data.vehicleStickerCode);
      setVehicleId(""); setReason("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not replace scooter."); }
    finally { setBusy(false); }
  };
  return <details className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-slate-900">
    <summary className="cursor-pointer font-bold text-rose-950">Replace scooter in this ride</summary>
    <div className="mt-3 grid gap-2">
      <p>Current scooter: <strong>{booking.vehicleId}</strong>. The replacement must be Available at {booking.currentHub || booking.startHub || "this hub"}.</p>
      <label>Replacement scooter<select value={vehicleId} onChange={event => setVehicleId(event.target.value)} disabled={loading} className="mt-1 w-full rounded-lg border bg-white p-2">
        <option value="">{loading ? "Loading available scooters…" : "Choose an available scooter"}</option>
        {scooters.map(scooter => <option key={scooter.vehicleId} value={scooter.vehicleId}>{scooter.vehicleId}{scooter.stickerCode ? " · " + scooter.stickerCode : ""}{scooter.vehicleModel ? " · " + scooter.vehicleModel : ""}</option>)}
      </select></label>
      {loadError ? <p role="status" className="text-rose-800">{loadError}</p> : !loading && scooters.length === 0 ? <p>No available replacement scooters at this hub.</p> : null}
      <label>Returned scooter status<select value={oldVehicleStatus} onChange={event => setOldVehicleStatus(event.target.value as "Available" | "Maintenance" | "Damaged")} className="mt-1 w-full rounded-lg border bg-white p-2"><option value="Maintenance">Maintenance</option><option value="Damaged">Damaged</option><option value="Available">Available after yard inspection</option></select></label>
      {oldVehicleStatus === "Available" ? <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">Only choose Available after staff has physically checked the returned scooter. It will rejoin the bookable fleet.</p> : null}
      <label>Reason<input value={reason} onChange={event => setReason(event.target.value)} maxLength={400} className="mt-1 w-full rounded-lg border bg-white p-2" placeholder="Damage, fault, or service issue" /></label>
      <button type="button" disabled={busy || !vehicleId.trim() || reason.trim().length < 5} onClick={() => void save()} className="rounded-lg bg-rose-700 px-3 py-2 font-bold text-white disabled:opacity-50">{busy ? "Updating…" : "Reassign scooter"}</button>
      {message ? <p role="status" className="font-semibold">{message}</p> : null}
    </div>
  </details>;
}
