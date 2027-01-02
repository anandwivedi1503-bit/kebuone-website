"use client";

import { useCallback, useEffect, useState } from "react";
import { BatteryCharging, ClipboardList, RefreshCw } from "lucide-react";

type Report = {
  reportId: string; riderId: string; vehicleId: string; bookingId: string; planName: string;
  included: number; payPerUse: boolean; usageAtReport: number; flags: string[]; reviewStatus: string;
  batteryPercentage?: number; odometerKm?: number; latitude?: number; longitude?: number; photoUrl?: string;
  reviewNote?: string; createdAt: string;
};
type Counts = { total: number; flagged: number; unreviewed: number };
const flagLabels: Record<string, string> = {
  DAILY_ALLOWANCE_EXCEEDED: "Daily allowance exceeded", SHORT_INTERVAL: "Reports less than 15 minutes apart",
  PAY_PER_USE_REVIEW: "Pay-per-use review", BATTERYSMART_DAILY_CAP_EXCEEDED: "BatterySmart four-swap daily cap exceeded",
};
const dateKey = () => {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return ["year", "month", "day"].map(type => parts.find(p => p.type === type)?.value).join("-");
};

export default function RiderSwapReportsPanel() {
  const [day, setDay] = useState(dateKey);
  const [rows, setRows] = useState<Report[]>([]);
  const [counts, setCounts] = useState<Counts>({ total: 0, flagged: 0, unreviewed: 0 });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewId, setReviewId] = useState("");
  const [note, setNote] = useState("");
  const [demo, setDemo] = useState(false);
  const [demoCount, setDemoCount] = useState(2);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/swap-reports?day=${encodeURIComponent(day)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Unable to load reports.");
      setRows(data.data || []); setCounts(data.summary); setMessage("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to load reports."); }
    finally { setBusy(false); }
  }, [day]);
  useEffect(() => { void load(); }, [load]);

  async function review(reportId: string, status: "REVIEWED" | "DISPUTED" | "REMOVE_PHOTO") {
    if (status === "REMOVE_PHOTO" && !window.confirm("Permanently remove this optional photo? The report will remain.")) return;
    setBusy(true);
    try {
      const res = await fetch("/api/swap-reports", { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(status === "REMOVE_PHOTO" ? { reportId, action: "remove-photo" } : { reportId, status, note }) });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Could not update the report.");
      setReviewId(""); setNote(""); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update the report."); }
    finally { setBusy(false); }
  }

  return <section className="my-6 rounded-3xl border border-emerald-200 bg-white p-4 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="flex items-center gap-2 text-xl font-black text-slate-950"><ClipboardList size={21} className="text-emerald-700" />Rider swap reports</h2>
        <p className="mt-1 text-sm text-slate-600">Self-reported exchanges and daily allowance alerts. Reports do not update battery inventory or charge riders.</p></div>
      <button type="button" onClick={() => { setDemo(!demo); setDemoCount(2); }} className="rounded-xl border border-emerald-300 px-3 py-2 text-sm font-bold text-emerald-800">{demo ? "Close demo" : "Preview sample walkthrough"}</button>
    </div>
    {demo ? <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50 p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-sky-800">Sample only · no live records changed</p>
      <p className="mt-2 font-bold">Example EVUDDY Pro rider · {demoCount} / 4 swaps today</p>
      <p className="mt-1 text-sm text-slate-700">{demoCount > 4 ? "The fifth report is flagged for staff review." : demoCount === 4 ? "Daily allowance reached. A further report will be flagged." : "The rider taps Record completed swap. EVUDDY adds a report for operations."}</p>
      <button type="button" onClick={() => setDemoCount(n => n >= 5 ? 2 : n + 1)} className="mt-3 rounded-lg bg-sky-800 px-3 py-2 text-sm font-bold text-white">{demoCount >= 5 ? "Reset sample" : "Simulate next report"}</button>
    </div> : null}
    <div className="mt-5 flex flex-wrap items-center gap-3">
      <label className="text-sm font-semibold text-slate-700">India date <input type="date" value={day} onChange={e => { if (e.target.value) setDay(e.target.value); }} className="ml-2 rounded-lg border px-2 py-1" /></label>
      <button type="button" disabled={busy} onClick={() => void load()} className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-bold"><RefreshCw size={14} />Refresh</button>
    </div>
    <div className="mt-4 grid grid-cols-3 gap-2">{[["Reports", counts.total], ["Flagged", counts.flagged], ["Awaiting review", counts.unreviewed]].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-100 p-3"><p className="text-xs text-slate-600">{label}</p><p className="text-xl font-black text-slate-900">{value}</p></div>)}</div>
    {message && <p role="status" className="mt-3 text-sm text-rose-700">{message}</p>}
    {!busy && !rows.length && <p className="mt-4 text-sm text-slate-600">No rider reports for this date and your assigned hubs.</p>}
    <div className="mt-4 space-y-3">{rows.map(row => <article key={row.reportId} className="rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="flex items-center gap-2 font-bold text-slate-900"><BatteryCharging size={16} />{row.riderId} · {row.vehicleId}</p>
        <p className="mt-1 text-xs text-slate-600">{row.bookingId} · {new Date(row.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</p></div>
        <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-bold">{row.reviewStatus}</span></div>
      <p className="mt-2 text-sm">{row.planName} · {row.payPerUse ? `${row.usageAtReport} reported today, pay per use` : `${row.usageAtReport} / ${row.included} today at report time`}</p>
      {row.flags.map(flag => <span key={flag} className="mr-2 mt-2 inline-block rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">{flagLabels[flag] || flag}</span>)}
      {(row.batteryPercentage != null || row.odometerKm != null) && <p className="mt-2 text-xs text-slate-600">{row.batteryPercentage != null ? `${row.batteryPercentage}% · ` : ""}{row.odometerKm != null ? `${row.odometerKm} km` : ""}</p>}
      {row.latitude != null && row.longitude != null && <a className="mt-2 inline-block text-xs text-emerald-800 underline" href={`https://maps.google.com/?q=${row.latitude},${row.longitude}`} target="_blank" rel="noreferrer">View shared location</a>}
      {row.photoUrl && <div className="mt-2 flex items-center gap-3"><a href={row.photoUrl} target="_blank" rel="noreferrer" className="text-xs text-emerald-800 underline">View optional photo</a><button type="button" onClick={() => void review(row.reportId, "REMOVE_PHOTO")} className="text-xs text-rose-700">Remove photo</button></div>}
      {row.reviewNote && <p className="mt-2 text-xs text-slate-600">Review note · {row.reviewNote}</p>}
      {reviewId === row.reportId ? <div className="mt-3 space-y-2"><input value={note} onChange={e => setNote(e.target.value)} maxLength={400} placeholder="Review note" className="w-full rounded-lg border p-2 text-sm" />
        <div className="flex flex-wrap gap-2">{(["REVIEWED", "DISPUTED"] as const).map(status => <button type="button" key={status} disabled={busy} onClick={() => void review(row.reportId, status)} className="rounded-lg border px-3 py-2 text-xs font-bold">{status === "REVIEWED" ? "Mark reviewed" : "Mark disputed"}</button>)}
          <button type="button" onClick={() => setReviewId("")} className="px-2 text-xs">Cancel</button></div></div> : <button type="button" onClick={() => { setReviewId(row.reportId); setNote(row.reviewNote || ""); }} className="mt-3 text-xs font-bold text-emerald-800">Review report</button>}
    </article>)}</div>
    {counts.total > rows.length && <p className="mt-3 text-xs text-slate-500">Showing the latest {rows.length} reports for this date.</p>}
  </section>;
}
