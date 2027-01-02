"use client";

import { useEffect, useRef, useState } from "react";
import { BatteryCharging, MapPin } from "lucide-react";
import { optimizeCashPhoto } from "@/lib/optimizeCashPhoto";

type Summary = { used: number; included: number; payPerUse: boolean; remaining: number | null; dailyLimit: number; planName: string };

export default function RiderSwapReportCard({ bookingId, token }: { bookingId: string; token: string }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [details, setDetails] = useState(false);
  const [percentage, setPercentage] = useState("");
  const [km, setKm] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const reportId = useRef("");

  async function refresh() {
    const response = await fetch("/api/rider/swap-reports", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || "Unable to load the daily count.");
    setSummary(data.data);
  }
  useEffect(() => {
    let active = true;
    void fetch("/api/rider/swap-reports", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })
      .then(async response => { const data = await response.json(); if (!response.ok || !data.success) throw new Error(data.message || "Unable to load the daily count."); if (active) setSummary(data.data); })
      .catch(error => { if (active) setMessage(error instanceof Error ? error.message : "Unable to load the daily count."); });
    return () => { active = false; };
  }, [bookingId, token]);

  function shareLocation() {
    if (!navigator.geolocation) { setMessage("Location is unavailable on this device."); return; }
    navigator.geolocation.getCurrentPosition(position => {
      setLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      setMessage("Location added to this report.");
    }, () => setMessage("Location could not be added. You can still report the swap."), { timeout: 8000, maximumAge: 30000 });
  }

  async function save() {
    if (busy) return;
    if ((percentage && (!Number.isFinite(Number(percentage)) || Number(percentage) < 0 || Number(percentage) > 100)) ||
      (km && (!Number.isFinite(Number(km)) || Number(km) < 0 || Number(km) > 2000000))) {
      setMessage("Check the optional percentage and odometer readings."); return;
    }
    setBusy(true); setMessage("");
    try {
      if (!reportId.current) reportId.current = `RSR-${crypto.randomUUID()}`;
      const form = new FormData();
      form.set("reportId", reportId.current); form.set("bookingId", bookingId);
      if (percentage) form.set("batteryPercentage", percentage);
      if (km) form.set("odometerKm", km);
      if (location) { form.set("latitude", String(location.latitude)); form.set("longitude", String(location.longitude)); }
      if (photo) form.set("photo", await optimizeCashPhoto(photo));
      const response = await fetch("/api/rider/swap-reports", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not save the report.");
      reportId.current = ""; setPercentage(""); setKm(""); setPhoto(null); setLocation(null); setDetails(false);
      setMessage("Swap reported to EVUDDY for review.");
      await refresh().catch(() => setMessage("Swap saved. Refresh the page to update the daily count."));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save the report. Retry to avoid a duplicate."); }
    finally { setBusy(false); }
  }

  return <section className="mb-4 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="flex items-center gap-2 font-bold text-slate-950"><BatteryCharging size={19} className="text-emerald-700" />Quick swap report</h3>
        <p className="mt-1 text-sm text-slate-600">After exchanging a battery, record it here for EVUDDY.</p></div>
      {summary && <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">{summary.payPerUse ? `${summary.used} today` : `${summary.used} / ${summary.included} today`}</span>}
    </div>
    {summary && summary.remaining === 0 && <p className="mt-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Daily {summary.payPerUse ? "BatterySmart cap" : "plan allowance"} used. Contact EVUDDY for help with a further swap. You can still report an exchange that already happened.</p>}
    <details className="mt-3 text-sm" open={details} onToggle={e => setDetails(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold text-emerald-800">Add optional photo, readings or location</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label>Battery %<input type="number" min="0" max="100" step="0.1" value={percentage} onChange={e => setPercentage(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
        <label>Odometer km<input type="number" min="0" max="2000000" step="0.1" value={km} onChange={e => setKm(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2" /></label>
        <label>Optional photo<input type="file" accept="image/*" capture="environment" onChange={e => setPhoto(e.target.files?.[0] || null)} className="mt-1 block w-full text-xs" /></label>
        <button type="button" onClick={shareLocation} className="flex items-center gap-2 rounded-lg border bg-white p-2 text-emerald-800"><MapPin size={15} />{location ? "Location added" : "Add current location"}</button>
      </div>
    </details>
    <button type="button" disabled={busy || !summary} onClick={() => void save()} className="mt-4 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">{busy ? "Saving…" : "Record completed swap"}</button>
    {message && <p role="status" className="mt-2 text-sm text-slate-700">{message}</p>}
    <p className="mt-2 text-xs text-slate-500">Rider-reported. Use either this quick report or the detailed station-code flow for the same exchange.</p>
  </section>;
}
