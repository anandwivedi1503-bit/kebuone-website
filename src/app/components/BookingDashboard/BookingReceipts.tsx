"use client";

import { useEffect, useState } from "react";
import { downloadTransactionInvoice } from "@/lib/transactionReceipt";

export default function BookingReceipts({ bookingId }: { bookingId: string }) {
  const [rows, setRows] = useState<any[]>([]);
  const [details, setDetails] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetch(`/api/bookings/receipts?bookingId=${encodeURIComponent(bookingId)}`, { cache: "no-store" })
      .then(async response => { const data = await response.json(); if (!response.ok || !data.success) throw new Error(data.message || "Could not load receipts."); return data; })
      .then(data => { if (active) { setRows(data.data || []); setDetails(data.bookingDetails); } })
      .catch(error => { if (active) setError(error instanceof Error ? error.message : "Could not load receipts."); });
    return () => { active = false; };
  }, [bookingId]);
  return <div className="mt-4 rounded-xl border border-slate-200 p-3 text-sm">
    <b>Payment receipts</b>
    {error ? <p role="status">{error}</p> : !details ? <p>Loading receipts…</p> : rows.length === 0 ? <p>No recorded payments for this booking.</p> :
      rows.map(row => <div key={row.transactionId} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <div>
          <p className="font-semibold">{row.paymentMethod === "UPI" && /kotak/i.test(String(row.remarks || "")) ? "Kotak UPI" : row.paymentMethod} · ₹{Number(row.amount || 0).toLocaleString("en-IN")}</p>
          <p className="text-xs text-slate-600">{row.transactionId} · {row.createdAt ? new Date(row.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "Date not recorded"}</p>
          {Array.isArray(row.rentalExtensionAllocations) && row.rentalExtensionAllocations.length > 0 && <p className="text-xs text-violet-800">
            Extension allocation · {row.rentalExtensionAllocations.map((item: any) => `₹${Number(item.amount || 0).toLocaleString("en-IN")}`).join(", ")}
          </p>}
          {Number(row.securityDepositAmount || 0) > 0 || Number(row.rentalAmount || 0) > 0
            ? <p className="text-xs">Deposit ₹{Number(row.securityDepositAmount || 0).toLocaleString("en-IN")} · Rental ₹{Number(row.rentalAmount || 0).toLocaleString("en-IN")}</p>
            : <p className="text-xs text-slate-500">Payment split not recorded</p>}
        </div>
        <button type="button" onClick={() => downloadTransactionInvoice({ ...row, bookingDetails: details })} className="rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white">Download receipt</button>
      </div>)}
  </div>;
}
