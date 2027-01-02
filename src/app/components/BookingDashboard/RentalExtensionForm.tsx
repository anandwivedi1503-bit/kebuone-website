"use client";

import { useEffect, useState } from "react";
import { rentalEndAtStart, rentalUnitLabel } from "@/lib/rentalSchedule";
import type { HomeCatalogRentalPlan } from "@/lib/homeCatalog";
import ExtensionPaymentPanel from "./ExtensionPaymentPanel";
import BookingReceipts from "./BookingReceipts";
import { bookingPaymentBreakdown } from "@/lib/opsRevenue";
import HistoricalPlanRecordForm from "./HistoricalPlanRecordForm";

export default function RentalExtensionForm({ booking, onDone, initialOpen = false }: { booking: any; onDone: () => void; initialOpen?: boolean }) {
  const [mode, setMode] = useState<"Daily" | "Weekly" | "Monthly">(
    ["Daily", "Weekly", "Monthly"].includes(booking.rentalMode) ? booking.rentalMode : "Daily"
  );
  const [units, setUnits] = useState("1");
  const [schedule, setSchedule] = useState(String(booking.rentalPaymentMode || "PERIOD_END"));
  const [deposit, setDeposit] = useState("2500");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [plans, setPlans] = useState<readonly HomeCatalogRentalPlan[]>([]);
  const [result, setResult] = useState<{ extensionId: string; rentalAmount: number; pendingAmount: number } | null>(null);
  const [method, setMethod] = useState<"LATER" | "CASH" | "KOTAK">("LATER");
  const [amount, setAmount] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/home-catalog", { cache: "no-store" }).then(r => r.json()).then(data => {
      if (active && Array.isArray(data.data?.rentalPlans)) setPlans(data.data.rentalPlans);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const held = booking.securityDepositRefunded || booking.securityDepositHoldReleased
    ? 0
    : Math.max(Number(booking.securityDepositHeld || 0), Number(booking.securityDepositCarried || 0), Number(booking.securityDepositCollected || 0));
  const needsNewDeposit = held < 1500;
  const plan = plans.find(p => p.id === booking.rentalPlanId);
  const count = Number(units);
  const validUnits = Number.isSafeInteger(count) && count >= 1;
  const estimate = plan && ["Daily", "Weekly", "Monthly"].includes(mode) && validUnits
    ? Math.round(Number(plan.rates[mode as "Daily" | "Weekly" | "Monthly"]) * count * 100) / 100 : null;
  const current = bookingPaymentBreakdown(booking);
  const currentEnd = booking.rentalEndDate ? new Date(booking.rentalEndDate) : new Date();
  const startsAt = new Date(Math.max(Date.now(), Number.isFinite(currentEnd.getTime()) ? currentEnd.getTime() : Date.now()));
  const endsAt = validUnits ? rentalEndAtStart(startsAt, mode, undefined, undefined, count, Number.MAX_SAFE_INTEGER) : null;
  const validEnd = !!endsAt && Number.isFinite(endsAt.getTime()) && endsAt.getUTCFullYear() <= 9999;
  const dateLabel = (date: Date) => date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  const validPayment = method === "LATER" || (estimate !== null && Number(amount) >= 1 && Number(amount) <= estimate);
  const rupees = (n: number) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

  const extend = async () => {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/bookings/extend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.bookingId, mode, units: Number(units), paymentSchedule: schedule,
          ...(needsNewDeposit ? { securityDeposit: Number(deposit) } : {}) }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not extend the rental.");
      setResult(data);
      setMessage(`Extended · ${data.extensionId} · ₹${Number(data.rentalAmount).toLocaleString("en-IN")} rent added · pending ₹${Number(data.pendingAmount).toLocaleString("en-IN")}.`);
      onDone();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not extend the rental.");
    } finally { setBusy(false); }
  };

  return <details open={initialOpen || undefined} className="rounded-lg border border-violet-200 bg-violet-50 p-2 text-xs text-slate-900">
    <summary className="cursor-pointer font-bold text-violet-950">Extend current plan on this scooter</summary>
    <div className="mt-3 grid gap-2">
      {!result && <>
      <p>Current plan: <strong>{booking.rentalPlanName || booking.rentalPlanId || "Rental plan"}</strong> · {booking.rentalMode}. The extension starts at the scheduled end; if that time has passed, it starts now.</p>
      <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-emerald-950"><strong>Allocated scooter · {booking.vehicleId}</strong> remains with this rider. To use a different scooter, replace it above before extending.</p>
      <p className="rounded-lg border border-violet-200 bg-white p-2 text-slate-700">To switch plan tiers while keeping the scooter, use <strong>Change plan</strong> on the active booking.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Duration type<select value={mode} onChange={event => { setMode(event.target.value as typeof mode); setAmount(""); if (schedule === "PERIOD_END" && event.target.value === "Daily") setSchedule("DAILY"); }} className="mt-1 w-full rounded-lg border bg-white p-2"><option value="Daily">Daily</option><option value="Weekly">Weekly</option><option value="Monthly">Monthly</option></select></label>
        <label>Number of {rentalUnitLabel(mode)}<input type="number" min="1" step="1" value={units} onChange={event => { setUnits(event.target.value); setAmount(""); }} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
      </div>
      <p className="rounded-lg bg-white p-2 text-slate-700">{validEnd && endsAt ? <>Extension starts <strong>{dateLabel(startsAt)}</strong> and ends <strong>{dateLabel(endsAt)}</strong> (IST).</> : "Enter a valid duration."} A month is 30 days.</p>
      <p aria-live="polite" className="rounded-lg bg-white p-2 font-semibold">Estimated added rent including GST · {estimate === null ? "Price unavailable" : rupees(estimate)}{plan && validUnits ? <span className="mt-1 block font-normal text-slate-600">{rupees(Number(plan.rates[mode]))} per {mode === "Daily" ? "day" : mode === "Weekly" ? "week" : "month"} × {count}</span> : null}</p>
      <label>Rent schedule<select value={schedule} onChange={event => setSchedule(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2"><option value="UPFRONT">Pay now, full or partial</option><option value="DAILY">Daily</option>{mode !== "Daily" ? <option value="PERIOD_END">At each {mode.toLowerCase()} period end</option> : null}<option value="TERM_END">At extension end</option></select></label>
      <p className="rounded-lg bg-white p-2 text-slate-700">Existing booking rent · paid <strong>{rupees(current.rentPaid)}</strong> · remaining <strong>{rupees(current.rentPending)}</strong>.</p>
      <details className="rounded-lg border border-violet-200 bg-white p-2">
        <summary className="cursor-pointer font-semibold">Existing booking payments and methods</summary>
        <BookingReceipts bookingId={booking.bookingId} />
      </details>
      <label>Payment now<select value={method} onChange={event => { setMethod(event.target.value as typeof method); setAmount(estimate === null ? "" : String(estimate)); }} className="mt-1 w-full rounded-lg border bg-white p-2"><option value="LATER">No payment now</option><option value="CASH">Cash at yard</option><option value="KOTAK">Kotak UPI</option></select></label>
      {method !== "LATER" && <label>Rental amount to collect now<input type="number" min="1" max={estimate ?? undefined} step="0.01" value={amount} onChange={event => setAmount(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" />
        <span className="mt-1 block text-slate-600">Extension rent remaining after this payment · {estimate === null ? "—" : rupees(Math.max(0, estimate - Number(amount || 0)))}</span></label>}
      {needsNewDeposit ? <label>New refundable deposit (₹1,500–₹2,500)<input type="number" min="1500" max="2500" step="50" value={deposit} onChange={event => setDeposit(event.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /><span className="mt-1 block text-slate-600">Existing deposit was refunded or is below ₹1,500. The new deposit becomes due and gates a new pickup.</span></label> : <p className="rounded-lg bg-white p-2 text-slate-700">Deposit carries forward: <strong>₹{held.toLocaleString("en-IN")}</strong>. No second deposit is added.</p>}
      <button type="button" disabled={busy || !validPayment || !validUnits || !validEnd || !plan || (needsNewDeposit && (Number(deposit) < 1500 || Number(deposit) > 2500))} onClick={() => void extend()} className="rounded-lg bg-violet-700 px-3 py-2 font-bold text-white disabled:opacity-50">{busy ? "Saving extension…" : "Extend rental"}</button>
      </>}
      {message ? <p role="status" className="font-semibold">{message}</p> : null}
      {result && <div className="space-y-2">
        <p className="font-semibold">Extension saved. Confirm any payment below to record its receipt. Scheduled payments are recorded when received.</p>
        <ExtensionPaymentPanel bookingId={booking.bookingId} extensionId={result.extensionId} initialMethod={method} initialAmount={Number(amount)} onChanged={onDone} />
        <p className="text-slate-600">You can reopen this extension in Booking Management → View to record or assign later receipts.</p>
      </div>}
      <HistoricalPlanRecordForm booking={booking} defaultKind="EXTENSION" onDone={onDone} />
    </div>
  </details>;
}
