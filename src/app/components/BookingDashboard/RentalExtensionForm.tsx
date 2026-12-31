"use client";

import { useState } from "react";
import { renewalUnitLimit } from "@/lib/rentalSchedule";

export default function RentalExtensionForm({ booking, onDone, initialOpen = false }: { booking: any; onDone: () => void; initialOpen?: boolean }) {
  const [units, setUnits] = useState("1");
  const [schedule, setSchedule] = useState(String(booking.rentalPaymentMode || "PERIOD_END"));
  const [deposit, setDeposit] = useState("2500");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const mode = String(booking.rentalMode || "Daily");
  const maxUnits = renewalUnitLimit(mode);
  const held = booking.securityDepositRefunded || booking.securityDepositHoldReleased
    ? 0
    : Math.max(Number(booking.securityDepositHeld || 0), Number(booking.securityDepositCarried || 0), Number(booking.securityDepositCollected || 0));
  const needsNewDeposit = held < 1500;

  const extend = async () => {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/bookings/extend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.bookingId, units: Number(units), paymentSchedule: schedule,
          ...(needsNewDeposit ? { securityDeposit: Number(deposit) } : {}) }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not extend the rental.");
      setMessage(`Extended · ${data.extensionId} · ₹${Number(data.rentalAmount).toLocaleString("en-IN")} rent added · pending ₹${Number(data.pendingAmount).toLocaleString("en-IN")}.`);
      onDone();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not extend the rental.");
    } finally { setBusy(false); }
  };

  return <details open={initialOpen || undefined} className="rounded-lg border border-violet-200 bg-violet-50 p-2 text-xs text-slate-900">
    <summary className="cursor-pointer font-bold text-violet-950">Extend current plan on this scooter</summary>
    <div className="mt-3 grid gap-2">
      <p>Current plan: <strong>{booking.rentalPlanName || booking.rentalPlanId || "Rental plan"}</strong> · {mode}. Scooter remains {booking.vehicleId}. The extension starts at the scheduled end; if that time has passed, it starts now.</p>
      <p className="rounded-lg border border-violet-200 bg-white p-2 text-slate-700">To switch plan tiers, close the returned ride first, then open <strong>Renew or change plan after return</strong> on that completed booking. This keeps each plan’s price and swap allowance attached to the correct booking.</p>
      <label>Additional {mode.toLowerCase()} units (1–{maxUnits})<input type="number" min="1" max={maxUnits} value={units} onChange={event => setUnits(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
      <label>Rent schedule<select value={schedule} onChange={event => setSchedule(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2"><option value="UPFRONT">Pay now (full or partial; can also pay later)</option><option value="DAILY">Daily</option>{mode !== "Daily" ? <option value="PERIOD_END">At each plan-period end</option> : null}<option value="TERM_END">At extension end</option></select></label>
      {needsNewDeposit ? <label>New refundable deposit (₹1,500–₹2,500)<input type="number" min="1500" max="2500" step="50" value={deposit} onChange={event => setDeposit(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /><span className="mt-1 block text-slate-600">Existing deposit was refunded or is below ₹1,500. The new deposit becomes due and gates a new pickup.</span></label> : <p className="rounded-lg bg-white p-2 text-slate-700">Deposit carries forward: <strong>₹{held.toLocaleString("en-IN")}</strong>. No second deposit is added.</p>}
      <button type="button" disabled={busy || !Number.isInteger(Number(units)) || Number(units) < 1 || Number(units) > maxUnits || (needsNewDeposit && (Number(deposit) < 1500 || Number(deposit) > 2500))} onClick={() => void extend()} className="rounded-lg bg-violet-700 px-3 py-2 font-bold text-white disabled:opacity-50">{busy ? "Saving extension…" : "Extend rental"}</button>
      {message ? <p role="status" className="font-semibold">{message}</p> : null}
    </div>
  </details>;
}
