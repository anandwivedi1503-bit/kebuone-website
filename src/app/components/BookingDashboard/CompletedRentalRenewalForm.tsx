"use client";

import { useMemo, useState } from "react";
import { renewalUnitLimit } from "@/lib/rentalSchedule";

const planOptions = [
  { id: "lite", name: "EVUDDY Lite" },
  { id: "plus", name: "EVUDDY Plus" },
  { id: "pro", name: "EVUDDY Pro" },
  { id: "prime", name: "EVUDDY Prime" },
];

export default function CompletedRentalRenewalForm({ booking, onDone, onOpenBooking, initialOpen = false }: { booking: any; onDone: () => void; onOpenBooking?: (bookingId: string) => void; initialOpen?: boolean }) {
  const [planId, setPlanId] = useState(String(booking.rentalPlanId || "lite").toLowerCase());
  const initialMode = (["Daily", "Weekly", "Monthly"].includes(booking.rentalMode) ? booking.rentalMode : "Daily") as "Daily" | "Weekly" | "Monthly";
  const [mode, setMode] = useState<"Daily" | "Weekly" | "Monthly">(initialMode);
  const [units, setUnits] = useState("1");
  const [schedule, setSchedule] = useState(initialMode === "Daily" ? "DAILY" : "PERIOD_END");
  const [deposit, setDeposit] = useState("2500");
  const [topUpDeposit, setTopUpDeposit] = useState(false);
  const [replacementVehicleId, setReplacementVehicleId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [otp, setOtp] = useState("");
  const carriedDeposit = useMemo(() => {
    if (booking.securityDepositRefunded === true || String(booking.depositTransferredToBookingId || "").trim()) return 0;
    return Math.max(Number(booking.securityDepositHeld || 0), Number(booking.securityDepositCarried || 0), Number(booking.securityDepositCollected || 0));
  }, [booking]);
  const maxUnits = renewalUnitLimit(mode);
  const needsNewDeposit = carriedDeposit < 1500;
  const transferredTo = String(booking.depositTransferredToBookingId || "").trim();

  const createRenewal = async () => {
    if (busy) return;
    setBusy(true); setMessage(""); setOtp("");
    try {
      const response = await fetch("/api/bookings/renew", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ previousBookingId: booking.bookingId, planId, mode, units: Number(units), paymentSchedule: schedule,
          ...(needsNewDeposit ? { securityDeposit: Number(deposit) } : { depositMode: topUpDeposit ? "TOP_UP" : "CARRY" }),
          ...(replacementVehicleId.trim() ? { vehicleId: replacementVehicleId.trim().toUpperCase() } : {}) }),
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

  if (transferredTo) return <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950">
    <p className="font-bold">This booking already continued as {transferredTo}.</p>
    <p className="mt-1">Its refundable deposit was carried forward, so this older booking cannot start another renewal. Open the linked booking. If it also continued, follow its next booking link until you reach the latest one. Use Extend or Change plan while that booking is active, or Renew / change plan after its ride is closed.</p>
    {onOpenBooking && <button type="button" onClick={() => onOpenBooking(transferredTo)} className="mt-3 rounded-xl bg-sky-800 px-4 py-2 font-bold text-white">Open linked booking {transferredTo}</button>}
  </div>;

  return <details open={initialOpen || undefined} className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
    <summary className="cursor-pointer font-bold text-emerald-950">Renew or change plan after return</summary>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <p className="sm:col-span-2 text-slate-700">Use this after the previous ride is closed. Choose the same or a different plan and duration. A one-day gap is allowed; the new booking starts when it is created. The old booking stays in history.</p>
      <label>Rental plan<select value={planId} onChange={event => setPlanId(event.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2">{planOptions.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label>
      <label>Rental period<select value={mode} onChange={event => { const next = event.target.value as typeof mode; setMode(next); setSchedule(next === "Daily" ? "DAILY" : "PERIOD_END"); }} className="mt-1 w-full rounded-xl border bg-white p-2"><option>Daily</option><option>Weekly</option><option>Monthly</option></select></label>
      <label>Number of periods (1–{maxUnits})<input type="number" min="1" max={maxUnits} value={units} onChange={event => setUnits(event.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2" /></label>
      <label>Rental payment timing<select value={schedule} onChange={event => setSchedule(event.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2"><option value="UPFRONT">Pay now (full or partial), or later</option><option value="DAILY">Daily</option>{mode !== "Daily" ? <option value="PERIOD_END">At each plan-period end</option> : null}<option value="TERM_END">At the rental end</option></select></label>
      {needsNewDeposit ? <label className="sm:col-span-2">New refundable deposit (₹1,500–₹2,500)<input type="number" min="1500" max="2500" step="50" value={deposit} onChange={event => setDeposit(event.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2" /></label>
        : <div className="sm:col-span-2 rounded-xl bg-white p-3">
          <p>Existing deposit to carry: <strong>₹{carriedDeposit.toLocaleString("en-IN")}</strong>. The carried amount meets the ₹1,500 minimum, so the rider can continue without paying a second deposit.</p>
          {carriedDeposit < 2500 ? <label className="mt-2 flex items-start gap-2"><input type="checkbox" checked={topUpDeposit} onChange={event => setTopUpDeposit(event.target.checked)} /><span>Collect an optional top-up to ₹2,500 (₹{(2500 - carriedDeposit).toLocaleString("en-IN")})</span></label> : null}
        </div>}
      <label className="sm:col-span-2">Optional replacement scooter ID <span className="font-normal text-slate-500">(leave blank to keep {booking.vehicleId})</span><input value={replacementVehicleId} onChange={event => setReplacementVehicleId(event.target.value.toUpperCase())} className="mt-1 w-full rounded-xl border bg-white p-2" placeholder="Use only if the yard has approved a scooter exchange" /></label>
      <button type="button" disabled={busy || !Number.isInteger(Number(units)) || Number(units) < 1 || Number(units) > maxUnits || (needsNewDeposit && (Number(deposit) < 1500 || Number(deposit) > 2500))} onClick={() => void createRenewal()} className="rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white disabled:opacity-50">{busy ? "Creating renewal…" : "Create renewal / plan change"}</button>
      <div role="status" className="self-center text-xs font-semibold text-slate-700">{message}{otp ? <div className="mt-1 text-lg font-black text-emerald-900">Pickup OTP: {otp}</div> : null}</div>
    </div>
  </details>;
}
