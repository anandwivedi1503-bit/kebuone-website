"use client";

import { useState, type FormEvent } from "react";
import { BatteryCharging, Camera, CheckCircle2, Gauge } from "lucide-react";
import { optimizeCashPhoto } from "@/lib/optimizeCashPhoto";

type Props = {
  bookingId: string;
  token: string;
  planName: string;
  used: number;
  included: number;
  unlimited: boolean;
  payPerUse: boolean;
  onSaved: (used: number) => void;
};

function PhotoField({
  label,
  onChange,
}: {
  label: string;
  onChange: (file: File | null) => void;
}) {
  return (
    <label className="rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-800">
      <span className="flex items-center gap-2"><Camera size={16} />{label} *</span>
      <input
        className="mt-2 block w-full text-xs"
        type="file"
        accept="image/*"
        capture="environment"
        required
        onChange={(event) => onChange(event.target.files?.[0] || null)}
      />
    </label>
  );
}

export default function BatterySwapCapture({
  bookingId,
  token,
  planName,
  used,
  included,
  unlimited,
  payPerUse,
  onSaved,
}: Props) {
  const [open, setOpen] = useState(false);
  const [outPhoto, setOutPhoto] = useState<File | null>(null);
  const [inPhoto, setInPhoto] = useState<File | null>(null);
  const [meterPhoto, setMeterPhoto] = useState<File | null>(null);
  const [outId, setOutId] = useState("");
  const [inId, setInId] = useState("");
  const [outPercentage, setOutPercentage] = useState("");
  const [inPercentage, setInPercentage] = useState("");
  const [odometerKm, setOdometerKm] = useState("");
  const [stationName, setStationName] = useState("");
  const [saving, setSaving] = useState(false);
  const [authorizationBusy, setAuthorizationBusy] = useState(false);
  const [authorizationCode, setAuthorizationCode] = useState("");
  const [authorizationId, setAuthorizationId] = useState("");
  const [verifyUrl, setVerifyUrl] = useState("");
  const [stationApproved, setStationApproved] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [usedCount, setUsedCount] = useState(used);

  const generateStationCode = async () => {
    setAuthorizationBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/rider/battery-swap-authorizations", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not create a station code.");
      setAuthorizationCode(String(data.data?.code || ""));
      setAuthorizationId(String(data.data?.authorizationId || ""));
      setVerifyUrl(String(data.data?.verifyUrl || ""));
      setStationApproved(false);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create a station code.");
    } finally {
      setAuthorizationBusy(false);
    }
  };

  const checkStationApproval = async () => {
    if (!authorizationId) return;
    setAuthorizationBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/rider/battery-swap-authorizations?authorizationId=${encodeURIComponent(authorizationId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not check station approval.");
      const status = String(data.data?.status || "");
      if (status === "REDEEMED" || status === "COMPLETED") {
        setStationApproved(true);
        setUsedCount(Math.max(usedCount, Number(data.data?.usageNumber || 0)));
        setNotice("The station approved this one-time swap. Capture the battery and meter evidence now.");
      } else if (status === "EXPIRED" || status === "CANCELLED") {
        setAuthorizationCode("");
        setAuthorizationId("");
        setVerifyUrl("");
        throw new Error("This code expired or was replaced. Generate a fresh station code.");
      } else {
        setNotice("Waiting for the station to approve this code.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not check station approval.");
    } finally {
      setAuthorizationBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!outPhoto || !inPhoto || !meterPhoto) {
      setError("Capture the outgoing battery, incoming battery, and scooter meter photos.");
      return;
    }
    if (!outId.trim() || !inId.trim()) {
      setError("Enter the pack ID shown on each battery label.");
      return;
    }
    if (!authorizationCode || !stationApproved) {
      setError("Have the station approve a fresh EVUDDY code before saving swap evidence.");
      return;
    }
    const outCharge = Number(outPercentage);
    const inCharge = Number(inPercentage);
    const odometer = Number(odometerKm);
    if (!Number.isFinite(outCharge) || outCharge < 0 || outCharge > 100 || !Number.isFinite(inCharge) || inCharge < 0 || inCharge > 100) {
      setError("Enter the displayed charge for both battery packs (0 to 100%).");
      return;
    }
    if (!Number.isFinite(odometer) || odometer < 0) {
      setError("Enter the scooter odometer reading in kilometres.");
      return;
    }

    setSaving(true);
    try {
      const [outImage, inImage, meterImage] = await Promise.all([
        optimizeCashPhoto(outPhoto),
        optimizeCashPhoto(inPhoto),
        optimizeCashPhoto(meterPhoto),
      ]);
      const body = new FormData();
      body.set("bookingId", bookingId);
      body.set("authorizationCode", authorizationCode);
      body.set("swapId", `RIDER-${bookingId}-${crypto.randomUUID()}`);
      body.set("batteryOutId", outId.trim());
      body.set("batteryInId", inId.trim());
      body.set("batteryOutPercentage", String(outCharge));
      body.set("batteryInPercentage", String(inCharge));
      body.set("odometerKm", String(odometer));
      body.set("stationName", stationName.trim());
      body.set("batteryOutPhoto", outImage);
      body.set("batteryInPhoto", inImage);
      body.set("meterPhoto", meterImage);
      const response = await fetch("/api/rider/battery-swaps", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Could not save this swap record.");

      const nextUsed = Number(data.usage?.used ?? usedCount + 1);
      setUsedCount(nextUsed);
      onSaved(nextUsed);
      setOutPhoto(null);
      setInPhoto(null);
      setMeterPhoto(null);
      setOutId("");
      setInId("");
      setOutPercentage("");
      setInPercentage("");
      setOdometerKm("");
      setStationName("");
      setAuthorizationCode("");
      setAuthorizationId("");
      setVerifyUrl("");
      setStationApproved(false);
      setNotice(data.message || "Swap photos and readings saved for EVUDDY review.");
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this swap record.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-sky-50 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-bold text-slate-950"><BatteryCharging size={19} className="text-emerald-700" />Battery swap record</h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            {unlimited
              ? `${planName || "Your plan"} allows up to 4 swaps per day. Record each station visit.`
              : payPerUse
                ? `${planName || "Your plan"} is pay-per-swap. Record every station visit; applicable charges are handled separately.`
                : `${planName || "Your plan"}: ${usedCount} of ${included} allowed swaps used today. The limit resets at midnight India time.`}
          </p>
          {!unlimited && !payPerUse ? <p className="mt-1 text-xs font-semibold text-emerald-800">{Math.max(0, included - usedCount)} swaps remaining today</p> : null}
        </div>
        <span className="rounded-full border border-emerald-200 bg-white px-3 py-1 text-xs font-bold text-emerald-800">
          {unlimited ? "Unlimited" : payPerUse ? `${usedCount} recorded` : `${usedCount}/${included}`}
        </span>
      </div>

      {notice ? <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-emerald-800"><CheckCircle2 size={16} />{notice}</p> : null}
      {error && !open ? <p role="alert" className="mt-3 text-sm font-semibold text-rose-700">{error}</p> : null}

      {!stationApproved ? (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-white p-4">
          <p className="text-sm leading-6 text-slate-700">Get a short-lived code, then ask the BatterySmart station operator to open the EVUDDY check page and approve it before changing the battery. Each approval counts against today’s plan allowance.</p>
          {authorizationCode ? (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">One-time station code</p>
              <p className="mt-1 break-all font-mono text-base font-extrabold tracking-wider text-slate-950">{authorizationCode}</p>
              {verifyUrl ? <a className="mt-2 inline-block text-sm font-bold text-emerald-800 underline" href={verifyUrl} target="_blank" rel="noreferrer">Open station verification page</a> : null}
              <p className="mt-2 text-xs text-slate-500">The code expires shortly. It can authorize one swap only.</p>
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {!authorizationCode ? <button type="button" disabled={authorizationBusy} onClick={() => void generateStationCode()} className="rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-60">{authorizationBusy ? "Creating code…" : "Generate station code"}</button> : <button type="button" disabled={authorizationBusy} onClick={() => void checkStationApproval()} className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-bold text-white disabled:opacity-60">{authorizationBusy ? "Checking…" : "Check station approval"}</button>}
          </div>
        </div>
      ) : !open ? (
        <button type="button" onClick={() => { setError(""); setOpen(true); }} className="mt-4 rounded-xl bg-slate-950 px-5 py-3 text-sm font-bold text-white">
          Capture approved swap evidence
        </button>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-4 border-t border-emerald-100 pt-4">
          <p className="text-sm font-semibold text-slate-800">At the station, photograph the old pack before removal, the replacement pack after installation, and the scooter meter. Enter the values visible on each label and meter.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <PhotoField label="Outgoing battery" onChange={setOutPhoto} />
            <PhotoField label="Incoming battery" onChange={setInPhoto} />
            <PhotoField label="Scooter meter" onChange={setMeterPhoto} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Station / location
              <input className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal normal-case" maxLength={100} value={stationName} onChange={(e) => setStationName(e.target.value)} placeholder="BatterySmart station" />
            </label>
            <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Outgoing pack ID *
              <input className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal normal-case" required maxLength={80} value={outId} onChange={(e) => setOutId(e.target.value)} placeholder="Read from old pack label" />
            </label>
            <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Outgoing battery % *
              <input className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal normal-case" type="number" min="0" max="100" step="0.1" required value={outPercentage} onChange={(e) => setOutPercentage(e.target.value)} placeholder="Before swap" />
            </label>
            <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Incoming pack ID *
              <input className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal normal-case" required maxLength={80} value={inId} onChange={(e) => setInId(e.target.value)} placeholder="Read from new pack label" />
            </label>
            <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Incoming battery % *
              <input className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal normal-case" type="number" min="0" max="100" step="0.1" required value={inPercentage} onChange={(e) => setInPercentage(e.target.value)} placeholder="After installation" />
            </label>
            <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Odometer km *
              <span className="mt-1 flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3"><Gauge size={15} className="shrink-0 text-slate-500" /><input className="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm font-normal normal-case outline-none ring-0" type="number" min="0" step="0.1" required value={odometerKm} onChange={(e) => setOdometerKm(e.target.value)} placeholder="Shown on meter" /></span>
            </label>
          </div>
          {error ? <p role="alert" className="text-sm font-semibold text-rose-700">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">{saving ? "Uploading evidence…" : "Save this swap"}</button>
            <button type="button" disabled={saving} onClick={() => { setOpen(false); setError(""); }} className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700">Cancel</button>
          </div>
          <p className="text-xs leading-5 text-slate-500">This submission is marked rider-reported and waits in EVUDDY’s CRM for station and pack verification. Percentages and kilometre values are entered from the display; photos are not automatically read.</p>
        </form>
      )}
    </section>
  );
}
