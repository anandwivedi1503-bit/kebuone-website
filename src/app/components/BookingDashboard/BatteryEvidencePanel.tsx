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
  photosRemovedAt?: string;
  photoRemovalReason?: string;
};

const labels: Record<string, string> = {
  RIDE_START: "Ride start",
  SWAP_OUTGOING: "Battery removed",
  SWAP_INCOMING: "Battery installed",
  YARD_RETURN: "Yard return",
};

function EvidencePhoto({ url, label }: { url?: string; label: string }) {
  const [failed, setFailed] = useState(false);
  if (!url) return <p className="rounded-lg bg-slate-100 p-3 text-xs text-slate-600">{label} unavailable</p>;
  const thumbnail = url.includes("res.cloudinary.com/")
    ? url.replace("/image/upload/", "/image/upload/f_auto,q_auto,w_480,c_limit/") : url;
  return <a href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200">
    {failed ? <span className="flex h-28 items-center justify-center bg-slate-100 p-2 text-xs text-slate-600">Preview unavailable · open original</span> :
      <img src={thumbnail} alt={label} className="h-28 w-full object-cover" loading="lazy" onError={() => setFailed(true)} />}
    <span className="block px-2 py-1 text-[11px] font-semibold text-slate-600">{label}</span>
  </a>;
}

function StaffEvidenceUpload({ bookingId, onSaved }: { bookingId: string; onSaved: () => void }) {
  const [stage, setStage] = useState("RIDE_START");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    form.set("bookingId", bookingId);
    const date = new Date(String(form.get("capturedAt") || ""));
    if (!Number.isFinite(date.getTime())) { setMessage("Enter the original capture time."); return; }
    form.set("capturedAt", date.toISOString());
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/battery-evidence/photos", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not save photos.");
      element.reset(); setStage("RIDE_START"); setMessage("Staff photos saved."); onSaved();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save photos."); }
    finally { setBusy(false); }
  };
  return <details className="mt-4 rounded-xl border border-emerald-200 bg-white p-3 text-sm">
    <summary className="cursor-pointer font-semibold text-emerald-900">Upload photos held by staff</summary>
    <p className="mt-2 text-xs text-slate-600">Use this for existing photos. Enter the actual capture time and readings. The source will be marked CRM.</p>
    <form onSubmit={submit} className="mt-3 grid gap-2 sm:grid-cols-2">
      <label>Stage<select name="stage" value={stage} onChange={e => setStage(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-2">
        {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {stage.startsWith("SWAP_") && <label>Existing swap ID<input name="swapId" required className="mt-1 w-full rounded-lg border p-2" /></label>}
      <label>Capture time<input name="capturedAt" type="datetime-local" required className="mt-1 w-full rounded-lg border p-2" /></label>
      <label>Battery ID, if known<input name="batteryId" className="mt-1 w-full rounded-lg border p-2" /></label>
      <label>Battery percentage<input name="batteryPercentage" type="number" min="0" max="100" step="0.1" required className="mt-1 w-full rounded-lg border p-2" /></label>
      <label>Odometer km<input name="odometerKm" type="number" min="0" max="2000000" step="0.1" required className="mt-1 w-full rounded-lg border p-2" /></label>
      <label>Battery photo<input name="batteryPhoto" type="file" accept="image/jpeg,image/png,image/webp,image/heic" required className="mt-1 w-full text-xs" /></label>
      <label>Meter photo<input name="meterPhoto" type="file" accept="image/jpeg,image/png,image/webp,image/heic" required className="mt-1 w-full text-xs" /></label>
      <button disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white disabled:opacity-60">{busy ? "Uploading…" : "Save staff photos"}</button>
    </form>
    {message && <p role="status" className="mt-2 text-xs">{message}</p>}
  </details>;
}

export default function BatteryEvidencePanel({ bookingId }: { bookingId: string }) {
  const [rows, setRows] = useState<Evidence[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [lastUpdatedAt, setLastUpdatedAt] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [removeId, setRemoveId] = useState("");
  const [reason, setReason] = useState("");
  const [removing, setRemoving] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const olderLoaded = useRef(false);

  const removePhotos = async () => {
    setRemoving(true); setActionMessage("");
    try {
      const response = await fetch("/api/battery-evidence/photos", { method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, evidenceId: removeId, reason }) });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not remove photos.");
      setActionMessage(data.message + (data.legacyStorageUnconfirmed ? " Some legacy files lacked storage IDs and may remain in storage." : ""));
      setRemoveId(""); setReason(""); setRefreshVersion(v => v + 1);
    } catch (error) { setActionMessage(error instanceof Error ? error.message : "Could not remove photos."); }
    finally { setRemoving(false); }
  };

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
                  <span className="inline-flex items-center gap-1"><BatteryCharging size={13} />{row.batteryPercentage == null ? "Percentage not recorded" : `${Number(row.batteryPercentage).toFixed(1)}%`}</span>
                  <span className="inline-flex items-center gap-1"><Gauge size={13} />{row.odometerKm == null ? "Odometer not recorded" : `${Number(row.odometerKm).toLocaleString("en-IN")} km`}</span>
                  {row.capturedAt ? <span>{new Date(row.capturedAt).toLocaleString("en-IN")}</span> : null}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">{row.source || "RECORDED"}{row.recordedBy ? ` · ${row.recordedBy}` : ""}{row.swapId ? ` · ${row.swapId}` : ""}</p>
              </div>
              <ImageIcon size={17} className="text-slate-400" />
            </div>
            {row.photosRemovedAt ? <p className="mt-3 text-xs text-slate-600">Photos removed · {new Date(row.photosRemovedAt).toLocaleString("en-IN")} · {row.photoRemovalReason}</p> : <>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:max-w-sm">
                <EvidencePhoto url={row.batteryPhotoUrl} label="Battery photo" />
                <EvidencePhoto url={row.meterPhotoUrl} label="Meter photo" />
              </div>
              {(row.batteryPhotoUrl || row.meterPhotoUrl) && (removeId === row.evidenceId ? <div className="mt-3 space-y-2 rounded-lg bg-red-50 p-3 text-xs">
                <p>{row.swapId ? "This removes both sides of this swap and the shared meter photo." : "This removes the battery and meter photos."} Readings and history remain.</p>
                <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason for removal" className="w-full rounded-lg border bg-white p-2" />
                <div className="flex gap-2"><button type="button" disabled={removing || reason.trim().length < 5} onClick={() => void removePhotos()} className="rounded-lg bg-red-700 px-3 py-2 font-semibold text-white disabled:opacity-50">Confirm removal</button>
                  <button type="button" onClick={() => { setRemoveId(""); setReason(""); }} className="px-3">Cancel</button></div>
              </div> : <button type="button" onClick={() => { setRemoveId(row.evidenceId); setReason(""); }} className="mt-2 text-xs font-semibold text-red-700">Remove photos</button>)}
            </>}
          </article>
        ))}
      </div>
      {actionMessage && <p role="status" className="mt-2 text-xs text-slate-700">{actionMessage}</p>}
      <StaffEvidenceUpload bookingId={bookingId} onSaved={() => setRefreshVersion(v => v + 1)} />
      {hasMore && rows.length > 0 ? <button type="button" disabled={loadingOlder} onClick={() => void loadOlder()} className="mt-3 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 disabled:opacity-60">{loadingOlder ? "Loading…" : "Load older photos"}</button> : null}
    </section>
  );
}
