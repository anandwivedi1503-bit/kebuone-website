"use client";

import { useEffect, useRef, useState } from "react";
import { BatteryCharging, Gauge, Image as ImageIcon, RefreshCw } from "lucide-react";

type Evidence = {
  _id?: string;
  evidenceId: string;
  stage: string;
  batteryId?: string;
  batteryPercentage: number;
  odometerKm: number;
  batteryPhotoUrl: string;
  meterPhotoUrl: string;
  recordedBy?: string;
  source?: string;
  capturedAt?: string;
  swapId?: string;
};

const labels: Record<string, string> = {
  RIDE_START: "Ride start",
  SWAP_OUTGOING: "Battery removed",
  SWAP_INCOMING: "Battery installed",
  YARD_RETURN: "Yard return",
};

export default function BatteryEvidencePanel({ bookingId }: { bookingId: string }) {
  const [rows, setRows] = useState<Evidence[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [lastUpdatedAt, setLastUpdatedAt] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const olderLoaded = useRef(false);

  useEffect(() => {
    let current = true;
    let firstLoad = true;
    olderLoaded.current = false;
    setRows([]);
    const load = async () => {
      if (firstLoad && current) setLoading(true);
      try {
        const res = await fetch(`/api/battery-evidence?bookingId=${encodeURIComponent(bookingId)}&view=recent`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || "Could not load battery evidence.");
        if (current) {
          const recent = Array.isArray(data.data) ? data.data as Evidence[] : [];
          setRows((previous) => {
            if (!olderLoaded.current) return recent;
            const ids = new Set(recent.map((row) => row.evidenceId));
            return [...recent, ...previous.filter((row) => !ids.has(row.evidenceId))];
          });
          if (!olderLoaded.current) setHasMore(Boolean(data.hasMore));
          setLastUpdatedAt(new Date().toISOString());
          setMessage("");
        }
      } catch (error) {
        if (current) setMessage(error instanceof Error ? error.message : "Could not load battery evidence.");
      } finally {
        if (current) setLoading(false);
        firstLoad = false;
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => { current = false; window.clearInterval(timer); };
  }, [bookingId, refreshVersion]);

  const loadOlder = async () => {
    const last = rows[rows.length - 1];
    if (!last?.capturedAt || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const query = new URLSearchParams({ bookingId, view: "recent", before: last.capturedAt });
      if (last._id) query.set("beforeId", last._id);
      const res = await fetch(`/api/battery-evidence?${query}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Could not load older photos.");
      const next: Evidence[] = Array.isArray(data.data) ? data.data : [];
      olderLoaded.current = true;
      setRows((previous) => {
        const ids = new Set(previous.map((row) => row.evidenceId));
        return [...previous, ...next.filter((row) => !ids.has(row.evidenceId))];
      });
      setHasMore(Boolean(data.hasMore));
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load older photos.");
    } finally { setLoadingOlder(false); }
  };

  return (
    <section className="mt-4 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-950">
        <div className="flex items-center gap-2">
          <BatteryCharging size={19} className="text-emerald-700" />
          <h3 className="font-bold">Battery evidence timeline</h3>
        </div>
        <button
          type="button"
          onClick={() => { setLoading(true); setRefreshVersion((version) => version + 1); }}
          disabled={loading}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 disabled:cursor-wait disabled:opacity-60"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Refresh photos
        </button>
      </div>
      {loading ? <p className="mt-3 text-sm text-slate-600">Loading saved photos…</p> : null}
      {message ? <p className="mt-3 text-sm text-rose-700">{message}</p> : null}
      {!loading && !message && rows.length === 0 ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">No uploaded battery evidence is saved for this booking yet.</p>
          <p className="mt-1 text-xs">The rider must finish the camera steps in the latest app and see the “saved” confirmation. Start/return checks need both a battery photo and a meter photo; each swap saves outgoing and incoming battery photos.</p>
        </div>
      ) : null}
      {lastUpdatedAt ? <p className="mt-2 text-[11px] text-slate-500">Checked {new Date(lastUpdatedAt).toLocaleTimeString("en-IN")}; this timeline refreshes automatically every 15 seconds.</p> : null}
      <div className="mt-3 space-y-3">
        {rows.map((row) => (
          <article key={row.evidenceId} className="rounded-xl border border-white bg-white/90 p-3 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-slate-900">{labels[row.stage] || row.stage}{row.batteryId ? ` · ${row.batteryId}` : ""}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1"><BatteryCharging size={13} />{Number(row.batteryPercentage).toFixed(1)}%</span>
                  <span className="inline-flex items-center gap-1"><Gauge size={13} />{Number(row.odometerKm).toLocaleString("en-IN")} km</span>
                  {row.capturedAt ? <span>{new Date(row.capturedAt).toLocaleString("en-IN")}</span> : null}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">{row.source || "RECORDED"}{row.recordedBy ? ` · ${row.recordedBy}` : ""}{row.swapId ? ` · ${row.swapId}` : ""}</p>
              </div>
              <ImageIcon size={17} className="text-slate-400" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:max-w-sm">
              <a href={row.batteryPhotoUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200">
                {/* Remote evidence is served by the configured image host. */}
                <img src={row.batteryPhotoUrl} alt={`${labels[row.stage] || row.stage} battery`} className="h-28 w-full object-cover" loading="lazy" onError={(event) => { event.currentTarget.alt = "Battery photo unavailable; open to retry"; event.currentTarget.className = "h-28 w-full bg-slate-100 object-contain text-xs"; }} />
                <span className="block px-2 py-1 text-[11px] font-semibold text-slate-600">Battery photo</span>
              </a>
              <a href={row.meterPhotoUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200">
                <img src={row.meterPhotoUrl} alt={`${labels[row.stage] || row.stage} meter`} className="h-28 w-full object-cover" loading="lazy" onError={(event) => { event.currentTarget.alt = "Meter photo unavailable; open to retry"; event.currentTarget.className = "h-28 w-full bg-slate-100 object-contain text-xs"; }} />
                <span className="block px-2 py-1 text-[11px] font-semibold text-slate-600">Meter photo</span>
              </a>
            </div>
          </article>
        ))}
      </div>
      {hasMore && rows.length > 0 ? <button type="button" disabled={loadingOlder} onClick={() => void loadOlder()} className="mt-3 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 disabled:opacity-60">{loadingOlder ? "Loading…" : "Load older photos"}</button> : null}
    </section>
  );
}
