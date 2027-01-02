"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ChevronDown, ImagePlus, X } from "lucide-react";
import { optimizeCashPhoto } from "@/lib/optimizeCashPhoto";

export default function CashCollectForm({
  bookingId,
  pendingAmount,
  dueNowAmount,
  onDone,
  initialAmount,
  initialOpen = false,
  initialAllocation = "AUTO",
  cashRequested = false,
  rentalExtensionId,
}: {
  bookingId: string;
  pendingAmount: number;
  dueNowAmount?: number;
  onDone?: () => void;
  initialAmount?: number;
  initialOpen?: boolean;
  initialAllocation?: "AUTO" | "DEPOSIT" | "RENT";
  cashRequested?: boolean;
  rentalExtensionId?: string;
}) {
  const pending = Math.max(0, Number(pendingAmount || 0));
  const dueNow = Math.min(
    pending,
    Math.max(0, Number(dueNowAmount ?? pending))
  );
  const [amount, setAmount] = useState(() => {
    const requested = Number(initialAmount ?? dueNow);
    const safeAmount = Number.isFinite(requested)
      ? Math.min(dueNow, Math.max(0, requested))
      : dueNow;
    return safeAmount > 0 ? String(Number(safeAmount.toFixed(2))) : "";
  });
  const [notes, setNotes] = useState("");
  const [paymentAllocation, setPaymentAllocation] = useState<"AUTO" | "DEPOSIT" | "RENT">(initialAllocation);
  const [photo, setPhoto] = useState<File | null>(null);
  const [yardConfirmed, setYardConfirmed] = useState(false);
  const [photoUrl, setPhotoUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [receipt, setReceipt] = useState<{
    transactionId: string;
    amount: number;
    pendingAmount: number;
    pickupOTP: string;
    paymentStatus: string;
  } | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    const frame = window.requestAnimationFrame(() => setPhotoUrl(url));
    return () => {
      window.cancelAnimationFrame(frame);
      URL.revokeObjectURL(url);
    };
  }, [photo]);

  if (!bookingId || pending <= 0.009 || dueNow <= 0.009) return null;

  const submit = async () => {
    const paid = Number(amount);
    if (!Number.isFinite(paid) || paid < 1) {
      setNote("Enter at least ₹1.");
      return;
    }
    if (paid > dueNow + 0.009) {
      setNote(`Amount cannot exceed the recorded balance of ₹${dueNow.toFixed(2)}.`);
      return;
    }
    if (!yardConfirmed) {
      setNote("The authorized yard manager must confirm the cash was physically received.");
      return;
    }
    setBusy(true);
    setNote("");
    try {
      const form = new FormData();
      form.set("bookingId", bookingId);
      form.set("amount", String(paid));
      form.set("notes", notes);
      form.set("yardManagerConfirmed", "true");
      form.set("paymentAllocation", paymentAllocation);
      if (rentalExtensionId) form.set("rentalExtensionId", rentalExtensionId);
      let preparedPhoto: File | null = null;
      if (photo) {
        preparedPhoto = await optimizeCashPhoto(photo);
        if (preparedPhoto.size > 5 * 1024 * 1024) {
          setNote("Photo must be 5 MB or smaller. Retake it at a lower resolution.");
          return;
        }
        form.set("photo", preparedPhoto);
      }
      const res = await fetch("/api/payments/cash", {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => null);
      if (!data) {
        setNote(`Cash could not be recorded (server response ${res.status}). Check Transactions before retrying.`);
        return;
      }
      if (!res.ok || !data.success) {
        setNote(data.message || `Cash could not be recorded (server response ${res.status}).`);
        return;
      }
      const payment = data.data || {};
      const receiptId = String(payment.transactionId || "");
      setReceipt({
        transactionId: receiptId,
        amount: Number(payment.paidAmount || paid),
        pendingAmount: Number(payment.pendingAmount || 0),
        pickupOTP: String(payment.pickupOTP || "").trim(),
        paymentStatus: String(payment.paymentStatus || "Partial"),
      });
      setAmount("");
      setPhoto(null);
      setYardConfirmed(false);
      const compressionNote = photo && preparedPhoto && preparedPhoto.size < photo.size
        ? ` · photo reduced from ${(photo.size / 1024).toFixed(0)} KB to ${(preparedPhoto.size / 1024).toFixed(0)} KB`
        : "";
      setNote(`${receiptId ? `Cash recorded · receipt ${receiptId}` : "Cash recorded successfully."}${compressionNote}`);
      onDone?.();
    } catch {
      setNote("Connection failed. Check the booking in Transactions before retrying to avoid recording cash twice.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5">
      <details open={initialOpen || undefined} className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 py-1 text-xs font-bold text-amber-950 marker:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700">
          <span>{receipt ? "Cash receipt saved · record another payment if needed" : cashRequested ? "Cash at yard selected · record received amount" : "Yard manager · confirm cash at yard"}</span>
          <span className="shrink-0 rounded-full bg-white/80 px-2 py-1 tabular-nums">₹{pending.toFixed(2)}</span>
          <ChevronDown size={15} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="mt-2 space-y-2 border-t border-amber-200/80 pt-2">
      <input
        type="number"
        min={1}
        step="0.01"
        max={dueNow}
        value={amount}
        disabled={busy}
        onChange={(e) => setAmount(e.target.value)}
        className="h-10 w-full rounded-xl border bg-white px-3 text-sm"
        placeholder={`Due now · max ₹${dueNow.toFixed(2)}`}
      />
      <label className="block text-xs font-semibold text-slate-700">Apply payment to
        <select value={paymentAllocation} disabled={busy || Boolean(rentalExtensionId)} onChange={event => setPaymentAllocation(event.target.value as "AUTO" | "DEPOSIT" | "RENT")} className="mt-1 h-10 w-full rounded-xl border bg-white px-3 text-sm">
          <option value="AUTO">Deposit until accepted, then rent</option>
          <option value="DEPOSIT">Security deposit / optional top-up</option>
          <option value="RENT">Rental amount</option>
        </select>
      </label>
      <input
        value={notes}
        disabled={busy}
        onChange={(e) => setNotes(e.target.value)}
        className="h-10 w-full rounded-xl border bg-white px-3 text-sm"
        placeholder="Optional note"
      />
      <input
        ref={photoInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="sr-only"
        onChange={(event) => {
          const next = event.currentTarget.files?.[0] || null;
          // Camera originals are often larger than the upload limit. The submit
          // path compresses them before upload, so only reject unusually large
          // source files that could exhaust mobile browser memory.
          if (next && next.size > 20 * 1024 * 1024) {
            setPhoto(null);
            setNote("This photo is too large to process on this phone. Retake it at a lower camera resolution.");
            event.currentTarget.value = "";
            return;
          }
          setPhoto(next);
          setNote("");
        }}
      />
      {photo ? (
        <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-white p-2">
          {photoUrl ? <img src={photoUrl} alt="Cash evidence preview" className="h-16 w-16 rounded-lg object-cover" /> : null}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-slate-800">Cash photo attached</p>
            <p className="truncate text-[11px] text-slate-500">{photo.name}</p>
          </div>
          <button type="button" onClick={() => setPhoto(null)} aria-label="Remove photo" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <X size={16} />
          </button>
        </div>
      ) : null}
      <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-white p-2.5 text-xs text-amber-950">
        <input
          type="checkbox"
          checked={yardConfirmed}
          disabled={busy}
          onChange={(event) => setYardConfirmed(event.currentTarget.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-amber-700"
        />
        <span>I am the authorized yard manager/staff member recording this collection, and I confirm this amount was physically received.</span>
      </label>
      {dueNow + 0.009 < pending ? (
        <p className="rounded-lg bg-white px-3 py-2 text-xs leading-5 text-slate-700">
          <strong>Due now:</strong> ₹{dueNow.toFixed(2)} · <strong>contract balance:</strong> ₹{pending.toFixed(2)}. Future rent is not collected early.
        </p>
      ) : null}
      <button
        type="button"
        disabled={busy}
        onClick={() => photoInput.current?.click()}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-white text-sm font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
      >
        {photo ? <ImagePlus size={16} /> : <Camera size={16} />}
        {photo ? "Retake / change optional photo" : "Add optional cash photo"}
      </button>
      <button
        type="button"
        disabled={busy || !yardConfirmed}
        onClick={() => void submit()}
        className="h-10 w-full rounded-xl bg-[#0A1134] text-sm font-bold text-white disabled:opacity-60"
      >
        {busy ? "Saving..." : "Confirm & record cash"}
      </button>
      {receipt ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
          <p className="font-black">Latest cash receipt</p>
          <p>Receipt: {receipt.transactionId || "created"}</p>
          <p>Collected: ₹{receipt.amount.toFixed(2)} · Remaining: ₹{receipt.pendingAmount.toFixed(2)}</p>
          <p>Payment status: {receipt.paymentStatus}</p>
          {receipt.pickupOTP ? (
            <div className="mt-2 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Pickup OTP · give to the rider</p>
              <p className="mt-1 font-mono text-xl font-black tracking-[0.25em] text-slate-950">{receipt.pickupOTP}</p>
            </div>
          ) : (
            <p className="mt-1 text-amber-800">Pickup OTP was not issued yet. The deposit or pickup minimum is still short; collect the remaining required amount to unlock pickup.</p>
          )}
        </div>
      ) : null}
      <p className="text-[11px] font-medium text-amber-900">
        The signed-in staff account and manager confirmation are recorded. A photo is optional. Pickup eligibility updates only after the server verifies the payment threshold; cash remains due to the company until reconciled on Transactions.
      </p>
        </div>
      </details>
      {note ? <p className="mt-2 text-xs font-semibold text-slate-700">{note}</p> : null}
    </div>
  );
}
