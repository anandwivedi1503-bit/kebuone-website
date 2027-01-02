"use client";

import { useEffect, useMemo, useState } from "react";
import type { HomeCatalogRentalPlan } from "@/lib/homeCatalog";

type PaymentRow = { amount: string; paidAt: string; method: "Cash" | "UPI" };
const dayToday = () => {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
};
const money = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function HistoricalPlanRecordForm({ booking, defaultKind = "EXTENSION", onDone }: {
  booking: any; defaultKind?: "EXTENSION" | "PLAN_CHANGE"; onDone: () => void;
}) {
  const [kind, setKind] = useState<"EXTENSION" | "PLAN_CHANGE">(defaultKind);
  const [plans, setPlans] = useState<readonly HomeCatalogRentalPlan[]>([]);
  const [planId, setPlanId] = useState(String(booking.rentalPlanId || ""));
  const [mode, setMode] = useState<"Daily" | "Weekly" | "Monthly">(["Daily", "Weekly", "Monthly"].includes(booking.rentalMode) ? booking.rentalMode : "Daily");
  const [units, setUnits] = useState("1");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [rentalAmount, setRentalAmount] = useState("");
  const [schedule, setSchedule] = useState<"UPFRONT" | "DAILY" | "PERIOD_END" | "TERM_END">("TERM_END");
  const [payments, setPayments] = useState<PaymentRow[]>([{ amount: "", paidAt: "", method: "UPI" }]);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/home-catalog", { cache: "no-store" }).then(response => response.json()).then(data => {
      if (active && Array.isArray(data.data?.rentalPlans)) setPlans(data.data.rentalPlans);
    }).catch(() => { if (active) setMessage("Plan prices could not load. Enter the actual historical total manually."); });
    return () => { active = false; };
  }, []);
  const plan = plans.find(item => item.id === planId);
  const count = Number(units);
  const estimate = useMemo(() => plan && Number.isSafeInteger(count) && count > 0
    ? Math.round(Number(plan.rates[mode]) * count * 100) / 100 : 0, [plan, mode, count]);
  useEffect(() => {
    if (estimate > 0) setRentalAmount(current => current || String(estimate));
  }, [estimate]);
  const paid = payments.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const total = Number(rentalAmount);
  const today = dayToday();
  const invalidPaymentAmount = payments.some(row => row.amount.trim() !== "" &&
    (!Number.isFinite(Number(row.amount)) || Number(row.amount) < 1));
  const valid = !!plan && !!startDate && startDate <= today && !!endDate && endDate >= startDate && Number.isFinite(total) && total >= 1 &&
    Number.isSafeInteger(count) && count >= 1 && count <= 300 && !invalidPaymentAmount && paid <= total + 0.009 && reason.trim().length >= 5 && confirmed &&
    payments.every(row => !Number(row.amount) || (!!row.paidAt && row.paidAt <= today && Number(row.amount) >= 1));
  const validationMessage = !plan ? "Choose the rental plan for this period."
    : !Number.isSafeInteger(count) || count < 1 || count > 300 ? "Enter a whole number of periods from 1 to 300."
    : !startDate ? "Enter the actual period start date."
    : startDate > today ? "The period start date cannot be in the future. Check the month and year."
    : !endDate ? "Enter the actual or agreed period end date."
    : endDate < startDate ? "The end date must be on or after the start date."
    : !Number.isFinite(total) || total < 1 ? "Enter the actual rental total, including GST."
    : invalidPaymentAmount ? "Each payment must be a positive amount, or leave the amount blank if no payment has been received yet."
    : paid > total + 0.009 ? `Recorded rent payments (${money(paid)}) exceed this period total (${money(total)}). Correct the payment or enter the actual agreed total.`
    : payments.some(row => Number(row.amount) > 0 && (!row.paidAt || row.paidAt > today)) ? "Every payment amount needs an actual payment date no later than today."
    : reason.trim().length < 5 ? "Add a short note about the rider request or historical record."
    : !confirmed ? "Confirm the listed payments were actually received."
    : "";

  function updatePayment(index: number, patch: Partial<PaymentRow>) {
    setPayments(rows => rows.map((row, current) => current === index ? { ...row, ...patch } : row));
  }

  async function save() {
    if (busy || !valid) return;
    setBusy(true); setMessage("");
    try {
      const extensionId = `EXT-${crypto.randomUUID().toUpperCase()}`;
      const response = await fetch("/api/bookings/backfill-plan", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.bookingId, extensionId, kind, planId, mode, units: count,
          startDate, endDate, rentalAmount: total, paymentSchedule: schedule, reason, paymentsReceived: confirmed,
          payments: payments.filter(row => Number(row.amount) > 0).map(row => ({ amount: Number(row.amount), method: row.method, paidAt: row.paidAt })) }) });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not save the historical period.");
      setMessage(`Saved · ${money(data.rentalAmount)} total · ${money(data.paidAmount)} recorded paid · ${money(data.remainingRent)} remaining.`);
      setStartDate(""); setEndDate(""); setRentalAmount(""); setPayments([{ amount: "", paidAt: "", method: "UPI" }]); setReason(""); setConfirmed(false);
      onDone();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save the historical period."); }
    finally { setBusy(false); }
  }

  return <details className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-slate-800">
    <summary className="cursor-pointer font-bold text-sky-950">Enter a plan period already completed or agreed</summary>
    <p className="mt-2 text-xs leading-5 text-slate-600">Use this to backfill rider history. It adds dates and actual payments to the timeline and financial totals. Enter only money already received. A later date can move an active ride’s scheduled end forward. It does not collect a payment.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label>Record type<select value={kind} onChange={e => setKind(e.target.value as typeof kind)} className="mt-1 w-full rounded-lg border bg-white p-2"><option value="EXTENSION">Extend same plan</option><option value="PLAN_CHANGE">Change plan</option></select></label>
      <label>Plan<select value={planId} onChange={e => { setPlanId(e.target.value); setRentalAmount(""); }} className="mt-1 w-full rounded-lg border bg-white p-2"><option value="">Choose plan</option>{plans.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Duration type<select value={mode} onChange={e => { setMode(e.target.value as typeof mode); setRentalAmount(""); }} className="mt-1 w-full rounded-lg border bg-white p-2"><option>Daily</option><option>Weekly</option><option>Monthly</option></select></label>
      <label>Number of {mode.toLowerCase()} periods<input type="number" min="1" max="300" step="1" value={units} onChange={e => { setUnits(e.target.value); setRentalAmount(""); }} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
      <label>Actual start date<input type="date" max={today} value={startDate} onChange={e => setStartDate(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
      <label>Actual end date<input type="date" value={endDate} min={startDate || undefined} onChange={e => setEndDate(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
      <label>Total rent for this period, GST included<input type="number" min="1" step="0.01" value={rentalAmount} placeholder={estimate ? String(estimate) : "Enter actual total"} onChange={e => setRentalAmount(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /><span className="text-xs text-slate-500">Current catalogue estimate {money(estimate)}. Change it if the rider had a different agreed price.</span></label>
      <label>Payment schedule<select value={schedule} onChange={e => setSchedule(e.target.value as typeof schedule)} className="mt-1 w-full rounded-lg border bg-white p-2"><option value="UPFRONT">Paid upfront / planned upfront</option><option value="DAILY">Daily</option><option value="PERIOD_END">At each daily, weekly or monthly period end</option><option value="TERM_END">At the end of the full plan</option></select></label>
    </div>
    <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><b>Payments already received</b><button type="button" onClick={() => setPayments(rows => [...rows, { amount: "", paidAt: "", method: "UPI" }])} className="rounded-lg border px-3 py-1.5 text-xs font-bold">Add payment date</button></div>
      <p className="mt-1 text-xs text-slate-600">Enter rental money already received, one date per row. Record security deposits separately in the booking deposit fields. Cash and Kotak UPI are recorded as Cash and UPI receipts.</p>
      <div className="mt-2 space-y-2">{payments.map((row, index) => <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <input aria-label="Rental amount received" type="number" min="0" max={total || undefined} step="0.01" value={row.amount} onChange={e => updatePayment(index, { amount: e.target.value })} placeholder="Rental amount received" className="min-w-0 rounded-lg border p-2" />
        <input aria-label="Payment date" type="date" max={today} value={row.paidAt} onChange={e => updatePayment(index, { paidAt: e.target.value })} className="min-w-0 rounded-lg border p-2" />
        <select aria-label="Payment method" value={row.method} onChange={e => updatePayment(index, { method: e.target.value as PaymentRow["method"] })} className="rounded-lg border bg-white p-2"><option value="UPI">UPI / Kotak QR</option><option value="Cash">Cash at yard</option></select>
        {payments.length > 1 && <button type="button" onClick={() => setPayments(rows => rows.filter((_, current) => current !== index))} className="px-2 text-xs text-red-700">Remove</button>}
      </div>)}</div>
      <p className="mt-2 text-xs font-semibold">Paid recorded · {money(paid)} · Balance for this period · {money(Math.max(0, total - paid))}</p>
    </div>
    <label className="mt-3 block">Rider request / record note<textarea maxLength={400} rows={2} value={reason} onChange={e => setReason(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" placeholder="Example: rider requested one weekly extension" /></label>
    <label className="mt-3 flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />I checked the dates and confirm every payment listed above was actually received.</label>
    {!valid && <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs font-semibold text-amber-950">{validationMessage}</p>}
    <button type="button" disabled={busy || !valid} onClick={() => void save()} className="mt-3 rounded-lg bg-sky-800 px-4 py-2 font-bold text-white disabled:opacity-50">{busy ? "Saving record…" : "Save plan period and payments"}</button>
    {message && <p role="status" className="mt-2 text-xs font-semibold">{message}</p>}
  </details>;
}
