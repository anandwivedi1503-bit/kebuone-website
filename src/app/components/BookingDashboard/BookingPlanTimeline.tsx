"use client";

import { useEffect, useState } from "react";
import { bookingPaymentBreakdown } from "@/lib/opsRevenue";
import { rideTiming } from "@/lib/rideTiming";
import ExtensionPaymentPanel from "./ExtensionPaymentPanel";

const money = (value: unknown) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
function dateLabel(value: unknown) {
  if (!value) return "Not recorded";
  const date = new Date(String(value));
  return Number.isFinite(date.getTime())
    ? date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST"
    : "Not recorded";
}
function periodDateLabel(value: unknown, inclusiveEnd = false) {
  if (!value) return "Not recorded";
  const date = new Date(String(value));
  if (!Number.isFinite(date.getTime())) return "Not recorded";
  if (inclusiveEnd) date.setTime(date.getTime() - 1);
  return date.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
}
function scheduleLabel(value: unknown) {
  return ({ UPFRONT: "Pay now", DAILY: "Daily", PERIOD_END: "At period end", TERM_END: "At plan end" } as Record<string, string>)[String(value || "")] || "Not recorded";
}
function countdown(end: Date, now: number) {
  const diff = end.getTime() - now;
  const seconds = Math.floor(Math.abs(diff) / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds % 86400 / 3600);
  const mins = Math.floor(seconds % 3600 / 60);
  return `${days ? days + "d " : ""}${hours}h ${mins}m ${seconds % 60}s ${diff < 0 ? "overdue" : "remaining"}`;
}
export function RideTimer({ booking }: { booking: any }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (booking.rideStatus !== "In Ride") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [booking.rideStatus]);
  if (booking.rideStatus !== "In Ride") return null;
  const timing = rideTiming(booking);
  return <div className="mt-2 rounded-lg bg-sky-50 p-2 text-xs text-sky-900">
    <p className="font-bold tabular-nums">{timing.end ? countdown(timing.end, now) : "End time not recorded"}</p>
    <p>Started · {dateLabel(timing.start)}</p>
    <p>{timing.estimated ? "Estimated end" : "Scheduled end"} · {dateLabel(timing.end)}</p>
  </div>;
}
function ExtensionPaymentDetails({ bookingId, extensionId }: { bookingId: string; extensionId: string }) {
  const [opened, setOpened] = useState(false);
  return <details className="mt-2" onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary className="cursor-pointer font-semibold text-violet-800">Payment methods, receipts and remaining rent</summary>
    {opened && <div className="mt-2"><ExtensionPaymentPanel bookingId={bookingId} extensionId={extensionId} /></div>}
  </details>;
}
export default function BookingPlanTimeline({ booking }: { booking: any }) {
  const b = bookingPaymentBreakdown(booking);
  const timing = rideTiming(booking);
  const extensions = Array.isArray(booking.rentalExtensions) ? booking.rentalExtensions : [];
  return <section className="my-4 rounded-2xl border border-violet-200 bg-violet-50/60 p-4 text-sm text-slate-800">
    <h4 className="font-bold text-violet-950">Plan and payment timeline</h4>
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      <div className="rounded-xl bg-white p-3">
        <p className="font-semibold">{booking.rentalBasePlanName || booking.rentalPlanName || booking.rentalMode || "Rental plan"}</p>
        <p>Ride started · {dateLabel(timing.start)}</p>
        <p>{timing.estimated ? "Estimated end" : "Scheduled end"} · {dateLabel(timing.end)}</p>
        <p>Returned · {dateLabel(booking.actualRideEnd)}</p>
        <RideTimer booking={booking} />
      </div>
      <div className="rounded-xl bg-white p-3">
        <p className="font-semibold">Rental including GST</p>
        <p>Total · {money(b.rentTotal)}</p><p>Paid · {money(b.rentPaid)}</p>
        <p className="font-semibold text-amber-800">Remaining · {money(b.rentPending)}</p>
        <p>{extensions.length ? "Original schedule" : "Current schedule"} · {scheduleLabel(booking.rentalBasePaymentMode || booking.rentalPaymentMode)}</p>
      </div>
    </div>
    {extensions.map((extension: any, index: number) => <div key={extension.extensionId || index} className="mt-3 rounded-xl border border-violet-100 bg-white p-3">
      <p className="font-bold">{extension.kind === "PLAN_CHANGE" ? `Plan change · ${extension.planName || "Rental"}` : `Extension ${index + 1}`} · {extension.units} {extension.mode}{extension.recordSource === "HISTORICAL" ? " · Backfilled record" : ""}</p>
      <p>From · {extension.recordSource === "HISTORICAL" ? periodDateLabel(extension.startsAt) : dateLabel(extension.startsAt)}</p><p>Until · {extension.recordSource === "HISTORICAL" ? periodDateLabel(extension.endsAt, true) : dateLabel(extension.endsAt)}</p>
      <p>Rental · {money(extension.rentalAmount)} · GST included {money(extension.gstAmount)}</p>
      <p>Payment schedule · {scheduleLabel(extension.paymentSchedule)}</p>
      {extension.reason && <p>Reason · {extension.reason}</p>}
      <p className="text-xs text-slate-600">Recorded {dateLabel(extension.createdAt)} · {extension.createdBy || "Staff"}</p>
      {extension.extensionId && <ExtensionPaymentDetails bookingId={booking.bookingId} extensionId={extension.extensionId} />}
    </div>)}
    {booking.renewedFromBookingId && <p className="mt-2">Previous plan booking · {booking.renewedFromBookingId}</p>}
    {booking.depositTransferredToBookingId && <p className="mt-2 font-semibold text-sky-900">Deposit carried to renewal · {booking.depositTransferredToBookingId}</p>}
    {booking.planTransitionToBookingId && <p className="mt-2">Continued in booking · {booking.planTransitionToBookingId} · {dateLabel(booking.planTransitionAt)}</p>}
    <p className="mt-2 text-xs text-slate-600">Individual receipts below show recorded payments. Earlier records may not identify which extension a payment covered.</p>
  </section>;
}
