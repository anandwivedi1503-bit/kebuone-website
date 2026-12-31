"use client";

import { useEffect, useState } from "react";
import type { HomeCatalogRentalPlan } from "@/lib/homeCatalog";
import { renewalUnitLimit } from "@/lib/rentalSchedule";
import CashCollectForm from "../YardRideDesk/CashCollectForm";
import KotakConfirmForm from "./KotakConfirmForm";
import ReplaceScooterForm from "./ReplaceScooterForm";

const rupees = (value: number) => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function ActivePlanChangeForm({ booking, onDone, onExchange }: { booking: any; onDone: () => void; onExchange: (vehicleId: string, stickerCode?: string) => void }) {
  const [plans, setPlans] = useState<readonly HomeCatalogRentalPlan[]>([]);
  const [planId, setPlanId] = useState(String(booking.rentalPlanId || ""));
  const [mode, setMode] = useState<"Daily" | "Weekly" | "Monthly">(booking.rentalMode || "Daily");
  const [units, setUnits] = useState("1");
  const [schedule, setSchedule] = useState("TERM_END");
  const [method, setMethod] = useState<"LATER" | "CASH" | "KOTAK">("LATER");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [created, setCreated] = useState<{ bookingId: string; rentalAmount: number; vehicleId: string } | null>(null);
  const [paid, setPaid] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/home-catalog", { cache: "no-store" }).then(response => response.json()).then(data => {
      if (active && Array.isArray(data.data?.rentalPlans)) setPlans(data.data.rentalPlans);
    }).catch(() => { if (active) setMessage("Could not load the plan prices. Close and reopen to retry."); });
    return () => { active = false; };
  }, []);
  const plan = plans.find(item => item.id === planId);
  const count = Number(units);
  const validUnits = Number.isInteger(count) && count >= 1 && count <= renewalUnitLimit(mode);
  const total = plan && validUnits ? Math.round(plan.rates[mode] * count * 100) / 100 : 0;
  const validPayment = method === "LATER" || (Number(amount) >= 1 && Number(amount) <= total);
  const submit = async () => {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/bookings/change-plan", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.bookingId, planId, mode, units: count, paymentSchedule: schedule, reason, riderConfirmed: confirmed }) });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not change the plan.");
      setCreated(data); onDone();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Check the booking before retrying."); }
    finally { setBusy(false); }
  };
  if (created) return <div className="mt-4 space-y-3 text-sm text-slate-800">
    <div className="rounded-xl bg-emerald-50 p-4"><b>Plan changed · {created.bookingId}</b><p>Scooter {created.vehicleId} remains assigned. Rental total {rupees(created.rentalAmount)}.</p></div>
    {paid ? <p>Payment recorded. Open the new booking’s View to see its receipt.</p> : method === "CASH" ?
      <CashCollectForm bookingId={created.bookingId} pendingAmount={created.rentalAmount} initialAmount={Number(amount)} initialAllocation="RENT" initialOpen onDone={() => { setPaid(true); onDone(); }} /> : method === "KOTAK" ?
      <KotakConfirmForm bookingId={created.bookingId} dueNow={created.rentalAmount} initialAmount={Number(amount)} initialAllocation="RENT" initialOpen onDone={() => { setPaid(true); onDone(); }} /> :
      <p>Payment is deferred according to the selected schedule. Record receipts from the new booking when payment is received.</p>}
  </div>;
  return <div className="mt-4 space-y-3 text-sm text-slate-800">
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
      <p className="font-bold text-emerald-950">Allocated scooter · {booking.vehicleId}</p>
      <p className="mt-1">The current plan closes and a linked plan starts on this scooter. The previous contracted charge stays on its booking and the held deposit carries forward. Replace the scooter below first if needed.</p>
    </div>
    <ReplaceScooterForm booking={booking} onDone={onExchange} />
    {Number(booking.pendingAmount || 0) > 0 ? <p className="rounded-xl bg-amber-50 p-3 font-semibold">Previous balance {rupees(Number(booking.pendingAmount))} must be recorded before changing plans.</p> : null}
    <div className="grid gap-3 sm:grid-cols-2">
      <label>New plan<select value={planId} onChange={e => setPlanId(e.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2"><option value="">Select a plan</option>{plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Period type<select value={mode} onChange={e => setMode(e.target.value as typeof mode)} className="mt-1 w-full rounded-xl border bg-white p-2"><option>Daily</option><option>Weekly</option><option>Monthly</option></select></label>
      <label>Number of {mode.toLowerCase()} periods<input type="number" min="1" max={renewalUnitLimit(mode)} value={units} onChange={e => setUnits(e.target.value)} className="mt-1 w-full rounded-xl border p-2" /></label>
      <label>Payment schedule<select value={schedule} onChange={e => setSchedule(e.target.value)} className="mt-1 w-full rounded-xl border bg-white p-2"><option value="UPFRONT">Pay now, full or partial</option><option value="DAILY">Daily</option><option value="PERIOD_END">At each period end</option><option value="TERM_END">At rental end</option></select></label>
    </div>
    <p className="rounded-xl bg-slate-100 p-3 font-bold">Estimated rental including GST · {plan && validUnits ? rupees(total) : "Select a plan and duration"}</p>
    <label className="block">Payment now<select value={method} onChange={e => { setMethod(e.target.value as typeof method); setAmount(String(total)); }} className="mt-1 w-full rounded-xl border bg-white p-2"><option value="LATER">No payment now</option><option value="CASH">Cash at yard</option><option value="KOTAK">Kotak UPI</option></select></label>
    {method !== "LATER" ? <label className="block">Amount to collect now<input type="number" min="1" max={total} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className="mt-1 w-full rounded-xl border p-2" /><span className="text-xs text-slate-500">Remaining after this payment · {rupees(Math.max(0, total - Number(amount || 0)))}</span></label> : null}
    <label className="block">Reason / rider request<textarea value={reason} maxLength={400} onChange={e => setReason(e.target.value)} className="mt-1 w-full rounded-xl border p-2" rows={2} /></label>
    <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> Rider agreed to the new plan and its charges.</label>
    <button type="button" disabled={busy || !plan || !validUnits || !validPayment || !confirmed || reason.trim().length < 5 || Number(booking.pendingAmount || 0) > 0.009} onClick={() => void submit()} className="w-full rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white disabled:opacity-50">{busy ? "Changing plan…" : "Confirm plan change"}</button>
    {message ? <p role="status" className="text-red-700">{message}</p> : null}
  </div>;
}
