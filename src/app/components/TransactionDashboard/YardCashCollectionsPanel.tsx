"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { startOpsPoll } from "@/lib/opsPoll";
import CashCollectForm from "../YardRideDesk/CashCollectForm";

type PendingCashBooking = {
  _id: string;
  bookingId: string;
  userName?: string;
  userPhone?: string;
  vehicleId?: string;
  vehicleNumber?: string;
  rentalMode?: string;
  pendingAmount?: number;
  scheduledDue?: number;
  paymentStatus?: string;
  rideStatus?: string;
  currentHub?: string;
  startHub?: string;
  cashAtYardRequestedAt?: string | Date | null;
};

export default function YardCashCollectionsPanel() {
  const [bookings, setBookings] = useState<PendingCashBooking[]>([]);
  const nextCursorRef = useRef("");
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const fetchPendingCash = useCallback(async (append = false) => {
    if (append && !nextCursorRef.current) return;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({ limit: "40" });
      if (append) params.set("cursor", nextCursorRef.current);
      const response = await fetch(`/api/payments/cash/pending?${params.toString()}`, {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(String(result.message || "Unable to load pending yard collections."));
      }

      const rows = Array.isArray(result.data) ? result.data : [];
      setBookings((current) => {
        if (!append) return rows;
        const seen = new Set(current.map((booking) => String(booking._id)));
        return [...current, ...rows.filter((booking: PendingCashBooking) => !seen.has(String(booking._id)))];
      });
      nextCursorRef.current = String(result.pagination?.nextCursor || "");
      setHasMore(Boolean(result.pagination?.hasMore));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load pending yard collections.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void fetchPendingCash();
    return startOpsPoll(() => void fetchPendingCash());
  }, [fetchPendingCash]);

  return (
    <section className="mb-8 rounded-3xl border border-amber-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-amber-700">Payment desk</p>
          <h2 className="mt-1 text-xl font-black text-[#0A1134]">Yard cash collections</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Record the installment due now at the yard. For daily, weekly, and monthly schedules, future rent is not collected early; the signed-in staff member confirms the physical cash receipt. A cash photo is optional.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchPendingCash()}
          disabled={loading}
          className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          Refresh
        </button>
      </div>

      {error ? <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p> : null}
      {loading ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Loading bookings with a balance due…</p> : null}
      {!loading && !error && bookings.length === 0 ? (
        <p className="rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">No active bookings currently have a remaining balance for yard collection.</p>
      ) : null}

      {bookings.length > 0 ? (
        <div className="space-y-3">
          {bookings.map((booking) => {
            const dueNow = Number(booking.scheduledDue ?? booking.pendingAmount ?? 0);
            const contractBalance = Number(booking.pendingAmount || 0);
            return (
              <article key={booking._id} className="grid gap-3 rounded-2xl border border-slate-200 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.9fr)] lg:items-start">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-black text-[#0A1134]">{booking.bookingId}</span>
                  <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">₹{dueNow.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} due now</span>
                  {booking.cashAtYardRequestedAt ? <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">Rider requested yard cash</span> : null}
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-800">{booking.userName || "Rider name unavailable"}{booking.userPhone ? ` · ${booking.userPhone}` : ""}</p>
                <p className="mt-1 text-xs text-slate-600">
                  Scooter: {booking.vehicleNumber || booking.vehicleId || "Not assigned"}
                  {booking.rentalMode ? ` · ${booking.rentalMode}` : ""}
                  {(booking.currentHub || booking.startHub) ? ` · ${booking.currentHub || booking.startHub}` : ""}
                </p>
                <p className="mt-1 text-xs text-slate-500">{booking.rideStatus || "Status unavailable"} · {booking.paymentStatus || "Payment status unavailable"}</p>
                {contractBalance > dueNow + 0.009 ? <p className="mt-1 text-xs font-semibold text-slate-500">Full contract balance: ₹{contractBalance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · future rent remains on the rider’s plan schedule.</p> : null}
              </div>
              {dueNow > 0.009 ? <CashCollectForm
                key={`${booking.bookingId}:${dueNow.toFixed(2)}`}
                bookingId={booking.bookingId}
                pendingAmount={dueNow}
                onDone={() => void fetchPendingCash()}
              /> : <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">No installment is due now. The next scheduled rent will appear here when due.</p>}
              </article>
            );
          })}
        </div>
      ) : null}

      {hasMore ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => void fetchPendingCash(true)}
          className="mt-4 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {loadingMore ? "Loading…" : "Load more bookings"}
        </button>
      ) : null}
    </section>
  );
}
