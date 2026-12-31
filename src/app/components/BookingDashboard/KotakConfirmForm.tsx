"use client";

import { useState } from "react";

export default function KotakConfirmForm({ bookingId, dueNow, onDone, initialAmount, initialOpen = false, initialAllocation = "AUTO", rentalExtensionId }: {
  bookingId: string; dueNow: number; onDone: () => void; initialAmount?: number; initialOpen?: boolean; initialAllocation?: "AUTO" | "DEPOSIT" | "RENT"; rentalExtensionId?: string;
}) {
  const [amount, setAmount] = useState(String(initialAmount ?? dueNow));
  const [reference, setReference] = useState("");
  const [referenceUnavailable, setReferenceUnavailable] = useState(false);
  const [paymentAllocation, setPaymentAllocation] = useState<"AUTO" | "DEPOSIT" | "RENT">(initialAllocation);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!confirmed || busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/payments/kotak", { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, amount: Number(amount), bankReference: reference, referenceUnavailable, paymentAllocation, rentalExtensionId, bankReceived: confirmed }) });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not record payment.");
      setMessage(`Payment recorded · ${data.data.transactionId}.`);
      setConfirmed(false); setReference(""); setReferenceUnavailable(false); onDone();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Check Transactions before retrying.");
    } finally { setBusy(false); }
  };
  return <details open={initialOpen || undefined} className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-slate-900">
    <summary className="cursor-pointer font-bold text-red-900">Kotak UPI · confirm bank receipt</summary>
    <div className="mt-3 space-y-2">
      <p>Check the company bank statement for the amount and reference before recording.</p>
      <label className="block">Amount received<input type="number" min="1" max={dueNow} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
      <label className="block">Bank transaction reference<input value={reference} disabled={referenceUnavailable} onChange={e => setReference(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2 disabled:bg-slate-100" /></label>
      <label className="flex items-start gap-2"><input type="checkbox" checked={referenceUnavailable} onChange={e => { setReferenceUnavailable(e.target.checked); if (e.target.checked) setReference(""); }} /> Bank did not provide a reference; record the confirmed receipt without one.</label>
      <label className="block">Apply this payment to<select value={paymentAllocation} disabled={Boolean(rentalExtensionId)} onChange={e => setPaymentAllocation(e.target.value as "AUTO" | "DEPOSIT" | "RENT")} className="mt-1 w-full rounded-lg border bg-white p-2"><option value="AUTO">Deposit until accepted, then rent</option><option value="DEPOSIT">Security deposit / optional top-up</option><option value="RENT">Rental amount</option></select></label>
      <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> I verified the amount was received in the company bank account.</label>
      <button type="button" disabled={busy || !confirmed || (!referenceUnavailable && !/^[A-Za-z0-9]{8,40}$/.test(reference.trim())) || !(Number(amount) >= 1 && Number(amount) <= dueNow)} onClick={() => void save()} className="rounded-lg bg-red-700 px-3 py-2 font-bold text-white disabled:opacity-50">{busy ? "Recording…" : "Payment received"}</button>
      {message && <p role="status">{message}</p>}
    </div>
  </details>;
}
