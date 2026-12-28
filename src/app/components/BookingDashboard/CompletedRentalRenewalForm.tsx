"use client";

import { useMemo, useState } from "react";

const planOptions = [
  { id: "lite", name: "EVUDDY Lite" },
  { id: "plus", name: "EVUDDY Plus" },
  { id: "pro", name: "EVUDDY Pro" },
  { id: "prime", name: "EVUDDY Prime" },
];

export default function CompletedRentalRenewalForm({ booking, onDone }: { booking: any; onDone: () => void }) {
  const [planId, setPlanId] = useState(String(booking.rentalPlanId || "lite").toLowerCase());
  const initialMode = (["Daily", "Weekly", "Monthly"].includes(booking.rentalMode) ? booking.rentalMode : "Daily") as "Daily" | "Weekly" | "Monthly";
  const [mode, setMode] = useState<"Daily" | "Weekly" | "Monthly">(initialMode);
  const [units, setUnits] = useState("1");
  const [schedule, setSchedule] = useState(initialMode === "Daily" ? "DAILY" : "PERIOD_END");
  const [deposit, setDeposit] = useState("2500");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [otp, setOtp] = useState("");
  const carriedDeposit = useMemo(() => {
    if (booking.securityDepositRefunded === true || String(booking.depositTransferredToBookingId || "").trim()) return 0;
    return Math.max(Number(booking.securityDepositHeld || 0), Number(booking.securityDepositCarried || 0), Number(booking.securityDepositCollected || 0));
  }, [booking]);
  const maxUnits = mode === "Daily" ? 30 : mode === "Weekly" ? 4 : 6;
  const needsNewDeposit = carriedDeposit < 1500;

  const createRenewal = async () => {
    if (busy) return;
    setBusy(true); setMessage(""); setOtp("");
    try {
      const response = await fetch("/api/bookings/renew", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ previousBookingId: booking.bookingId, planId, mode, units: Number(units), paymentSchedule: schedule,
          ...(needsNewDeposit ? { securityDeposit: Number(deposit) } : {}) }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not create the renewal.");
      setMessage(`${data.bookingId} created on ${data.vehicleId}. Rent ₹${Number(data.rentalAmount).toLocaleString("en-IN")}; carried deposit ₹${Number(data.carriedDeposit).toLocaleString("en-IN")}; deposit top-up ₹${Number(data.depositShortfall).toLocaleString("en-IN")}; pending ₹${Number(data.pendingAmount).toLocaleString("en-IN")}.`);
      setOtp(String(data.pickupOTP || ""));
      onDone();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the renewal.");
    } finally { setBusy(false); }
  };

  if (booking.rideStatus !== "Completed" || !["Daily", "Weekly", "Monthly"].includes(String(booking.rentalMode))) return null;

  return <details className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
    <summary className="cursor-pointer font-bold text-emerald-950">Renew this rider on the same scooter</summary>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <p className="sm:col-span-2 text-slate-700">The previous booking must be settled and the same scooter must be available at the yard. The old ride remains in history; the renewal gets its own booking ID.</p>
      <label>Rental plan<select value={planId} onChange={event => setPlanId(event.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2">{planOptions.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label>
      <label>Rental period<select value={mode} onChange={event => { const next = event.target.value as typeof mode; setMode(next); setSchedule(next === "Daily" ? "DAILY" : "PERIOD_END"); }} className="mt-1 w-full rounded-xl border bg-white p-2"><option>Daily</option><option>Weekly</option><option>Monthly</option></select></label>
      <label>Number of periods (1–{maxUnits})<input type="number" min="1" max={maxUnits} value={units} onChange={event => setUnits(event.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2" /></label>
      <label>Rental payment timing<select value={schedule} onChange={event => setSchedule(event.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2"><option value="UPFRONT">Pay now (full or partial), or later</option><option value="DAILY">Daily</option>{mode !== "Daily" ? <option value="PERIOD_END">At each plan-period end</option> : null}<option value="TERM_END">At the rental end</option></select></label>
      {needsNewDeposit ? <label className="sm:col-span-2">New refundable deposit (₹1,500–₹2,500)<input type="number" min="1500" max="2500" step="50" value={deposit} onChange={event => setDeposit(event.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2" /></label>
        : <p className="sm:col-span-2 rounded-xl bg-white p-3">Previous deposit available to carry: <strong>₹{carriedDeposit.toLocaleString("en-IN")}</strong>. The renewal targets ₹2,500; any difference is tracked separately before pickup.</p>}
      <button type="button" disabled={busy || !Number.isInteger(Number(units)) || Number(units) < 1 || Number(units) > maxUnits || (needsNewDeposit && (Number(deposit) < 1500 || Number(deposit) > 2500))} onClick={() => void createRenewal()} className="rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white disabled:opacity-50">{busy ? "Creating renewal…" : "Create same-scooter renewal"}</button>
      <div role="status" className="self-center text-xs font-semibold text-slate-700">{message}{otp ? <div className="mt-1 text-lg font-black text-emerald-900">Pickup OTP: {otp}</div> : null}</div>
    </div>
  </details>;
}
