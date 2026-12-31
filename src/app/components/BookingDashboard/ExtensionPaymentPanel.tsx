"use client";

import { useCallback, useEffect, useState } from "react";
import { bookingPaymentBreakdown } from "@/lib/opsRevenue";
import CashCollectForm from "../YardRideDesk/CashCollectForm";
import KotakConfirmForm from "./KotakConfirmForm";

type Method = "LATER" | "CASH" | "KOTAK";
type Receipt = { transactionId: string; paymentMethod: string; amount: number; createdAt?: string; extensionId: string };
type Unassigned = { transactionId: string; paymentMethod: string; availableAmount: number };
type Summary = { extensionId: string; rentalAmount: number; paid: number; remaining: number; mode?: string; units?: number;
  startsAt?: string; endsAt?: string; paymentSchedule?: string; kind?: string; planName?: string };
const rupees = (amount: number) => `₹${Number(amount || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function ExtensionPaymentPanel({ bookingId, extensionId, initialMethod = "LATER", initialAmount, onChanged }: {
  bookingId: string; extensionId: string; initialMethod?: Method; initialAmount?: number; onChanged?: () => void;
}) {
  const [data, setData] = useState<{ summary?: Summary; receipts: Receipt[]; unassigned: Unassigned[]; booking: any } | null>(null);
  const [error, setError] = useState("");
  const [method, setMethod] = useState<Method>(initialMethod);
  const [assignment, setAssignment] = useState("");
  const [assignAmount, setAssignAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/bookings/receipts?bookingId=${encodeURIComponent(bookingId)}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.message || "Could not load extension receipts.");
      setData({ summary: (payload.extensionSummaries || []).find((row: Summary) => row.extensionId === extensionId),
        receipts: (payload.extensionReceipts || []).filter((row: Receipt) => row.extensionId === extensionId),
        unassigned: payload.unassignedRentalReceipts || [], booking: payload.bookingDetails });
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load extension receipts."); }
  }, [bookingId, extensionId]);
  useEffect(() => { void load(); }, [load]);
  const recorded = () => { setFormKey(key => key + 1); setMethod("LATER"); void load(); onChanged?.(); };
  const assign = async () => {
    if (busy || !assignment) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/bookings/receipts", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, extensionId, transactionId: assignment, amount: Number(assignAmount) }) });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.message || "Could not assign receipt.");
      setAssignment(""); setAssignAmount(""); await load(); onChanged?.();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not assign receipt."); }
    finally { setBusy(false); }
  };
  if (!data) return <p role="status" className="text-sm">{error || "Loading extension payments…"}</p>;
  if (!data.summary) return <p role="status" className="text-sm">Extension payment details are unavailable. Refresh the booking.</p>;
  const summary = data.summary;
  const bookingRent = bookingPaymentBreakdown(data.booking || {});
  const limit = Math.min(summary.remaining, bookingRent.rentPending);
  const selected = data.unassigned.find(row => row.transactionId === assignment);
  const assignLimit = Math.min(summary.remaining, selected?.availableAmount || 0);
  const defaultAmount = Math.min(limit, initialAmount && initialAmount > 0 ? initialAmount : limit);
  const schedule = ({ UPFRONT: "Pay now / partial", DAILY: "Daily", PERIOD_END: `At each ${String(summary.mode || "period").toLowerCase()} period end`, TERM_END: "At extension end" } as Record<string, string>)[summary.paymentSchedule || ""] || "Not recorded";
  const date = (value?: string) => value ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "Not recorded";
  return <section className="space-y-3 rounded-xl border border-violet-200 bg-white p-3 text-sm text-slate-800">
    <div className="rounded-lg bg-slate-50 p-2">
      <p className="font-bold">{summary.kind === "PLAN_CHANGE" ? `Plan change · ${summary.planName || "Rental"}` : "Extension"} · {summary.mode || "Rental"} · {summary.units || "—"} period(s)</p>
      <p className="text-xs">From {date(summary.startsAt)} · until {date(summary.endsAt)} IST</p>
      <p className="text-xs">Payment schedule · {schedule}</p>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {[["Extension rent", summary.rentalAmount], ["Linked payments", summary.paid], ["Extension remaining", summary.remaining]].map(([label, value]) =>
        <div key={String(label)} className="rounded-lg bg-violet-50 p-2"><p className="text-xs text-slate-600">{label}</p><p className="font-bold">{rupees(Number(value))}</p></div>)}
    </div>
    <p className="text-xs text-slate-600">Whole booking rental · paid {rupees(bookingRent.rentPaid)} · remaining {rupees(bookingRent.rentPending)}. Deposit is tracked separately.</p>
    {data.receipts.length ? <div className="space-y-1"><b>Payments linked to this extension</b>{data.receipts.map(row =>
      <p key={row.transactionId} className="rounded-lg bg-emerald-50 p-2">{row.paymentMethod} · {rupees(row.amount)} · {row.transactionId}{row.createdAt ? ` · ${new Date(row.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}</p>)}</div>
      : <p className="text-xs text-slate-600">No receipt is linked to this extension yet. Previously recorded booking payments may be unassigned.</p>}
    {limit > 0.009 && <div className="space-y-2">
      <label className="block">Record a payment<select value={method} onChange={e => { setMethod(e.target.value as Method); setFormKey(key => key + 1); }} className="mt-1 w-full rounded-lg border bg-white p-2">
        <option value="LATER">No payment now</option><option value="CASH">Cash at yard</option><option value="KOTAK">Kotak UPI</option>
      </select></label>
      {method === "CASH" && <CashCollectForm key={formKey} bookingId={bookingId} pendingAmount={limit} initialAmount={defaultAmount} initialAllocation="RENT" rentalExtensionId={extensionId} initialOpen onDone={recorded} />}
      {method === "KOTAK" && <KotakConfirmForm key={formKey} bookingId={bookingId} dueNow={limit} initialAmount={defaultAmount} initialAllocation="RENT" rentalExtensionId={extensionId} initialOpen onDone={recorded} />}
    </div>}
    {summary.remaining > 0.009 && data.unassigned.length > 0 && <details className="rounded-lg border p-2">
      <summary className="cursor-pointer font-semibold">Assign an existing rental receipt</summary>
      <p className="my-2 text-xs text-slate-600">Choose only a receipt you have confirmed belongs to this extension. This changes its reporting allocation and does not collect money again.</p>
      <select value={assignment} onChange={e => { setAssignment(e.target.value); setAssignAmount(""); }} className="w-full rounded-lg border bg-white p-2">
        <option value="">Select receipt</option>{data.unassigned.map(row => <option key={row.transactionId} value={row.transactionId}>{row.paymentMethod} · {row.transactionId} · {rupees(row.availableAmount)} available</option>)}
      </select>
      {selected && <><label className="mt-2 block">Rental amount to assign<input type="number" min="1" step="0.01" max={assignLimit} value={assignAmount} onChange={e => setAssignAmount(e.target.value)} className="mt-1 w-full rounded-lg border p-2" /></label>
        <button type="button" disabled={busy || Number(assignAmount) < 1 || Number(assignAmount) > assignLimit} onClick={() => void assign()} className="mt-2 rounded-lg bg-violet-700 px-3 py-2 font-bold text-white disabled:opacity-50">Assign receipt</button></>}
    </details>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </section>;
}
