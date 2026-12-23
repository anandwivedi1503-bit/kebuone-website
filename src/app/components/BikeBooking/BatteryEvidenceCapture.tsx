"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { BatteryCharging, Camera, CheckCircle2, Gauge } from "lucide-react";
import { optimizeCashPhoto } from "@/lib/optimizeCashPhoto";

type EvidenceRecord = {
  evidenceId?: string;
  batteryPercentage?: number;
  odometerKm?: number;
  capturedAt?: string;
  batteryPhotoUrl?: string;
  meterPhotoUrl?: string;
};

function PhotoPreview({ file, label }: { file: File | null; label: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) { setUrl(""); return; }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <img src={url} alt={label} className="mt-2 h-28 w-full rounded-lg object-cover" /> : null;
}

export default function BatteryEvidenceCapture({
  bookingId,
  stage,
  token,
  onSaved,
}: {
  bookingId: string;
  stage: "RIDE_START" | "YARD_RETURN";
  token: string;
  onSaved: () => void;
}) {
  const onSavedRef = useRef(onSaved);
  const [batteryPhoto, setBatteryPhoto] = useState<File | null>(null);
  const [meterPhoto, setMeterPhoto] = useState<File | null>(null);
  const [batteryPercentage, setBatteryPercentage] = useState("");
  const [odometerKm, setOdometerKm] = useState("");
  const [batteryId, setBatteryId] = useState("");
  const [saved, setSaved] = useState<EvidenceRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { onSavedRef.current = onSaved; }, [onSaved]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    fetch(`/api/battery-evidence?bookingId=${encodeURIComponent(bookingId)}&stage=${stage}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || "Could not check saved battery evidence.");
        return data.data as EvidenceRecord[];
      })
      .then((rows) => {
        if (!live) return;
        const record = Array.isArray(rows) && rows.length ? rows[rows.length - 1] : null;
        setSaved(record);
        if (record) onSavedRef.current();
      })
      .catch((reason) => {
        if (live) setError(reason instanceof Error ? reason.message : "Could not check saved battery evidence.");
      })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [bookingId, stage, token]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!batteryPhoto || !meterPhoto) {
      setError("Add a clear photo of the battery and the scooter meter to continue.");
      return;
    }
    const percentage = Number(batteryPercentage);
    const odometer = Number(odometerKm);
    if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
      setError("Enter the battery percentage shown on the meter (0 to 100).");
      return;
    }
    if (!Number.isFinite(odometer) || odometer < 0) {
      setError("Enter the odometer reading shown on the scooter meter.");
      return;
    }

    setSaving(true);
    try {
      const [batteryImage, meterImage] = await Promise.all([
        optimizeCashPhoto(batteryPhoto),
        optimizeCashPhoto(meterPhoto),
      ]);
      const body = new FormData();
      body.set("bookingId", bookingId);
      body.set("stage", stage);
      body.set("batteryPercentage", String(percentage));
      body.set("odometerKm", String(odometer));
      body.set("batteryId", batteryId.trim());
      body.set("batteryPhoto", batteryImage);
      body.set("meterPhoto", meterImage);
      const res = await fetch("/api/battery-evidence", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Could not save battery evidence.");
      setSaved(data.data as EvidenceRecord);
      onSavedRef.current();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save battery evidence.");
    } finally {
      setSaving(false);
    }
  };

  const title = stage === "RIDE_START" ? "Starting battery check" : "Battery check at yard return";
  if (loading) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Checking this booking’s battery record…</div>;
  }
  if (saved) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
        <p className="flex items-center gap-2 font-bold"><CheckCircle2 size={18} /> {title} recorded</p>
        <p className="mt-1 text-sm">{Number(saved.batteryPercentage ?? 0)}% · {Number(saved.odometerKm ?? 0).toLocaleString("en-IN")} km{saved.capturedAt ? ` · ${new Date(saved.capturedAt).toLocaleString("en-IN")}` : ""}</p>
        <p className="mt-1 text-xs text-emerald-800">Battery and meter photos are saved with booking {bookingId}.</p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {saved.batteryPhotoUrl ? <a href={saved.batteryPhotoUrl} target="_blank" rel="noreferrer"><img src={saved.batteryPhotoUrl} alt="Saved battery photo" className="h-28 w-full rounded-lg object-cover" /></a> : null}
          {saved.meterPhotoUrl ? <a href={saved.meterPhotoUrl} target="_blank" rel="noreferrer"><img src={saved.meterPhotoUrl} alt="Saved meter photo" className="h-28 w-full rounded-lg object-cover" /></a> : null}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 sm:p-5">
      <div>
        <h3 className="flex items-center gap-2 font-bold text-slate-950"><BatteryCharging size={19} className="text-emerald-700" />{title}</h3>
        <p className="mt-1 text-sm leading-6 text-slate-600">{stage === "RIDE_START" ? "Photograph the fitted battery and scooter meter immediately after starting." : "After the yard accepts the scooter, photograph the fitted battery and final meter reading."}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-800">
          <span className="flex items-center gap-2"><Camera size={16} /> Battery photo *</span>
          <input className="mt-2 block w-full text-xs" type="file" accept="image/*" capture="environment" required onChange={(e) => setBatteryPhoto(e.target.files?.[0] || null)} />
          {batteryPhoto ? <span className="mt-1 block truncate text-xs font-normal text-emerald-800">{batteryPhoto.name}</span> : null}
          <PhotoPreview file={batteryPhoto} label="Battery photo preview" />
        </label>
        <label className="rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-800">
          <span className="flex items-center gap-2"><Gauge size={16} /> Scooter meter photo *</span>
          <input className="mt-2 block w-full text-xs" type="file" accept="image/*" capture="environment" required onChange={(e) => setMeterPhoto(e.target.files?.[0] || null)} />
          {meterPhoto ? <span className="mt-1 block truncate text-xs font-normal text-emerald-800">{meterPhoto.name}</span> : null}
          <PhotoPreview file={meterPhoto} label="Meter photo preview" />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Battery % *
          <input className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal normal-case" type="number" min="0" max="100" step="0.1" required value={batteryPercentage} onChange={(e) => setBatteryPercentage(e.target.value)} placeholder="Shown on meter" />
        </label>
        <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Odometer km *
          <input className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal normal-case" type="number" min="0" step="0.1" required value={odometerKm} onChange={(e) => setOdometerKm(e.target.value)} placeholder="Shown on meter" />
        </label>
        <label className="text-xs font-bold uppercase tracking-wide text-slate-600">BatterySmart pack ID
          <input className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal normal-case" value={batteryId} onChange={(e) => setBatteryId(e.target.value)} placeholder="If visible" />
        </label>
      </div>
      {error ? <p role="alert" className="text-sm font-semibold text-rose-700">{error}</p> : null}
      <button type="submit" disabled={saving} className="rounded-xl bg-slate-950 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
        {saving ? "Saving photos…" : "Save battery check"}
      </button>
      <p className="text-xs text-slate-500">Photos are limited to 5 MB each and are visible to authorized EVUDDY operations staff.</p>
    </form>
  );
}
