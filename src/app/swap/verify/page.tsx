"use client";

import { useEffect, useState, type FormEvent } from "react";
import { BatteryCharging, CheckCircle2, CircleAlert, LoaderCircle, ShieldCheck } from "lucide-react";

type Authorization = {
  authorizationId: string;
  status: string;
  vehicleStickerCode?: string;
  planName?: string;
  usageNumber?: number;
  includedSwaps?: number;
  usedToday?: number;
  expiresAt?: string;
  stationName?: string;
};

export default function SwapVerifyPage() {
  const [code, setCode] = useState("");
  const [stationName, setStationName] = useState("");
  const [authorization, setAuthorization] = useState<Authorization | null>(null);
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const initialCode = new URLSearchParams(window.location.search).get("code") || "";
    if (!initialCode) return;
    setCode(initialCode.toUpperCase());
    void checkCode(initialCode);
    // A station operator scans this one-time link; a new URL should be checked once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function checkCode(value = code) {
    const normalized = value.trim().toUpperCase();
    if (!/^[A-F0-9]{24}$/.test(normalized)) {
      setError("Enter the complete 24-character EVUDDY code.");
      return;
    }
    setBusy(true);
    setError("");
    setAuthorization(null);
    setApproved(false);
    try {
      const response = await fetch(`/api/swap-authorizations/verify?code=${encodeURIComponent(normalized)}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "This code could not be checked.");
      setAuthorization(data.data as Authorization);
      setApproved(data.data?.status === "REDEEMED" || data.data?.status === "COMPLETED");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "This code could not be checked.");
    } finally {
      setBusy(false);
    }
  }

  async function authorize(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/swap-authorizations/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, stationName }),
        credentials: "same-origin",
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "EVUDDY did not approve this swap.");
      setAuthorization(data.data as Authorization);
      setApproved(true);
    } catch (reason) {
      setError(reason instanceof Error && /Unauthorized admin request|cannot run that ops action/i.test(reason.message)
        ? "EVUDDY could not authorize this station code. Scan the rider’s current code and retry."
        : reason instanceof Error ? reason.message : "EVUDDY did not approve this swap.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,#dcfce7,white_48%,#e0f2fe)] px-4 py-10 text-slate-950">
      <section className="mx-auto w-full max-w-xl rounded-3xl border border-white/80 bg-white/90 p-6 shadow-2xl shadow-emerald-950/10 sm:p-9">
        <div className="flex items-center gap-3">
          <span className="grid size-12 place-items-center rounded-2xl bg-emerald-100 text-emerald-800"><BatteryCharging size={25} /></span>
          <div><p className="text-xs font-black uppercase tracking-[.18em] text-emerald-800">EVUDDY station check</p><h1 className="text-2xl font-black">Battery swap approval</h1></div>
        </div>
        <p className="mt-4 text-sm leading-6 text-slate-600">A station operator can scan the rider’s QR on their own phone to check plan eligibility. EVUDDY staff must approve the code in the CRM before one replacement battery is handed over.</p>
        <form onSubmit={(event) => { event.preventDefault(); void checkCode(); }} className="mt-6 space-y-3">
          <label className="block text-xs font-bold uppercase tracking-wide text-slate-600">One-time code
            <input autoComplete="off" spellCheck={false} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} maxLength={24} placeholder="24-character code" className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm tracking-wide outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100" />
          </label>
          <button type="submit" disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 font-bold text-slate-800 disabled:opacity-60">{busy ? <LoaderCircle size={17} className="animate-spin" /> : <ShieldCheck size={17} />}Check code</button>
        </form>
        {authorization && authorization.status === "ISSUED" ? (
          <form onSubmit={authorize} className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="font-bold text-emerald-950">Eligible for one swap</p>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm text-slate-700">
              <p>Vehicle <strong>{authorization.vehicleStickerCode ? `EVS-${authorization.vehicleStickerCode}` : "EVUDDY scooter"}</strong></p>
              <p>Plan <strong>{authorization.planName || "Rental plan"}</strong></p>
              <p>Swap today <strong>{authorization.usageNumber} of {authorization.includedSwaps}</strong></p>
              <p>Expires <strong>{authorization.expiresAt ? new Date(authorization.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "soon"}</strong></p>
            </div>
            <label className="mt-4 block text-xs font-bold uppercase tracking-wide text-slate-600">BatterySmart station / area
              <input required value={stationName} onChange={(event) => setStationName(event.target.value)} minLength={2} maxLength={120} className="mt-1 h-10 w-full rounded-lg border border-emerald-200 bg-white px-3 text-sm font-normal normal-case" placeholder="Station name or area" />
            </label>
            <button disabled={busy} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 font-extrabold text-white disabled:opacity-60">{busy ? <LoaderCircle size={17} className="animate-spin" /> : <ShieldCheck size={17} />}EVUDDY staff: authorize one swap</button>
          </form>
        ) : null}
        {approved ? (
          <div role="status" className="mt-5 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950">
            <p className="flex items-center gap-2 font-black"><CheckCircle2 size={20} />EVUDDY approved one swap</p>
            <p className="mt-2 text-sm leading-6">Do not reuse this code. After the battery is changed, ask the rider to photograph the removed pack, replacement pack, and scooter meter in the EVUDDY app.</p>
          </div>
        ) : null}
        {error ? <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-800"><CircleAlert size={18} className="mt-0.5 shrink-0" />{error}</p> : null}
        <p className="mt-6 text-xs leading-5 text-slate-500">Station scans are read-only and do not need a BatterySmart app change or EVUDDY login. EVUDDY staff approval reserves one daily allowance and requires a staff account with Battery Swap dashboard access. The station should scan on its own phone, refresh after EVUDDY staff approves, and proceed only if the page shows “EVUDDY approved one swap.” BatterySmart’s normal station process still applies.</p>
      </section>
    </main>
  );
}
