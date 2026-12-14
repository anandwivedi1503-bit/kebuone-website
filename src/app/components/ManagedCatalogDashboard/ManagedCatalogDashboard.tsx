"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save, SlidersHorizontal } from "lucide-react";

type PlanRate = { id: string; daily: number; weekly: number; monthly: number };
type CatalogSettings = { revision: number; hourlyRate: number; planRates: PlanRate[]; features: { showRentToOwnPromo: boolean }; updatedAt?: string; updatedBy?: string };
type CatalogHistory = { revision: number; hourlyRate: number; planRates: PlanRate[]; features: { showRentToOwnPromo: boolean }; createdAt?: string; updatedBy?: string };

const labels: Record<string, string> = {
  lite: "EVUDDY Lite",
  plus: "EVUDDY Plus",
  pro: "EVUDDY Pro",
  prime: "EVUDDY Prime",
};

export default function ManagedCatalogDashboard() {
  const [catalog, setCatalog] = useState<CatalogSettings | null>(null);
  const [history, setHistory] = useState<CatalogHistory[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/client-catalog", { cache: "no-store", credentials: "include" });
      const json = await response.json();
      if (!response.ok || json?.success !== true || !json.data) throw new Error(json?.message || "Could not load the rental catalogue.");
      setCatalog(json.data as CatalogSettings);
      setHistory(Array.isArray(json.history) ? json.history as CatalogHistory[] : []);
      setNotice("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the rental catalogue.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const change = (id: string, key: "daily" | "weekly" | "monthly", value: string) => {
    const next = Number(value);
    if (!catalog || !Number.isSafeInteger(next) || next < 1 || next > 100_000) return;
    setCatalog({ ...catalog, planRates: catalog.planRates.map((row) => row.id === id ? { ...row, [key]: next } : row) });
  };

  const save = async () => {
    if (!catalog) return;
    if (!window.confirm("Publish these rates and promotion visibility to new bookings and compatible app versions?")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/client-catalog", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: catalog.revision,
          catalog: { hourlyRate: catalog.hourlyRate, planRates: catalog.planRates, features: catalog.features },
        }),
      });
      const json = await response.json();
      if (!response.ok || json?.success !== true || !json.data) throw new Error(json?.message || "Catalogue update failed.");
      setCatalog(json.data as CatalogSettings);
      setHistory(Array.isArray(json.history) ? json.history as CatalogHistory[] : []);
      setNotice("Saved. New catalogue values are now served to the website and compatible app versions. Existing booking totals remain protected by server-side pricing.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Catalogue update failed.");
      if (err instanceof Error && err.message.includes("another session")) await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-5xl space-y-6">
      <header className="rounded-3xl border border-emerald-100 bg-gradient-to-br from-white to-emerald-50 p-6 shadow-sm sm:p-8">
        <div className="flex items-start gap-4">
          <span className="rounded-2xl bg-emerald-100 p-3 text-emerald-800"><SlidersHorizontal size={22} /></span>
          <div>
            <p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-800">Super admin · server managed</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">Rental catalogue</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Update published hourly, daily, weekly and monthly rates in one place. The booking API uses the same values when it calculates a reservation. The refundable deposit and first-ride rules are deliberately not editable here.</p>
          </div>
        </div>
      </header>

      {notice ? <p role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-900">{notice}</p> : null}
      {error ? <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</p> : null}

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Published rental rates</h2>
            <p className="mt-1 text-xs text-slate-500">Whole rupees only · maximum ₹100,000 per rate · revision {catalog?.revision ?? "—"}</p>
          </div>
          <button type="button" disabled={busy} onClick={() => void load()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-50"><RefreshCw size={15} /> Reload</button>
        </div>

        {!catalog ? <p className="py-10 text-center text-sm text-slate-500">{busy ? "Loading rates…" : "Catalogue unavailable."}</p> : (
          <>
            <label className="mb-5 block max-w-xs text-sm font-semibold text-slate-700">Hourly rate (₹ / hour)
              <input type="number" min={1} max={100000} step={1} value={catalog.hourlyRate} onChange={(event) => { const value = Number(event.target.value); if (Number.isSafeInteger(value) && value > 0 && value <= 100000) setCatalog({ ...catalog, hourlyRate: value }); }} className="mt-2 min-h-12 w-full rounded-xl border border-slate-300 px-4 text-base text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
            </label>
            <label className="mb-5 flex max-w-2xl items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800">
              <input type="checkbox" checked={catalog.features.showRentToOwnPromo} onChange={(event) => setCatalog({ ...catalog, features: { ...catalog.features, showRentToOwnPromo: event.target.checked } })} className="mt-0.5 h-4 w-4 accent-emerald-700" />
              <span><strong className="block">Show Rent to Own promotion</strong><span className="mt-1 block text-xs leading-5 text-slate-500">Controls the promotional entry on compatible app and website home screens. It does not cancel existing Rent to Own bookings or alter their billing.</span></span>
            </label>
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full min-w-[650px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Plan</th><th className="px-4 py-3">Per day</th><th className="px-4 py-3">Per week</th><th className="px-4 py-3">Per month</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {catalog.planRates.map((plan) => <tr key={plan.id}>
                    <th className="px-4 py-3 font-semibold text-slate-900">{labels[plan.id] || plan.id}</th>
                    {(["daily", "weekly", "monthly"] as const).map((key) => <td key={key} className="px-4 py-3"><label className="sr-only">{labels[plan.id]} {key} rate</label><input aria-label={`${labels[plan.id]} ${key} rate`} type="number" min={1} max={100000} step={1} value={plan[key]} onChange={(event) => change(plan.id, key, event.target.value)} className="min-h-10 w-28 rounded-lg border border-slate-300 px-3 text-right font-semibold text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" /></td>)}
                  </tr>)}
                </tbody>
              </table>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-xs leading-5 text-slate-500">Changes are revision-checked and recorded in Audit Logs. A booking already created keeps its saved price; new reservations use the latest server rates.</p>
              <button type="button" disabled={busy} onClick={() => void save()} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-700 px-5 font-bold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"><Save size={16} /> {busy ? "Saving…" : "Publish rates"}</button>
            </div>
            {catalog.updatedAt ? <p className="mt-3 text-[11px] text-slate-400">Last update {new Date(catalog.updatedAt).toLocaleString("en-IN")} by {catalog.updatedBy || "admin"}</p> : null}
            {history.length > 0 ? <div className="mt-6 border-t border-slate-100 pt-5">
              <h3 className="text-sm font-bold text-slate-900">Recent published versions</h3>
              <p className="mt-1 text-xs text-slate-500">Up to 10 versions are retained. Load an earlier version into the form, review it, then publish to restore it.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {[...history].reverse().map((version) => <button key={version.revision} type="button" disabled={busy} onClick={() => {
                  if (!window.confirm(`Load saved rates from revision ${version.revision} into this form? This does not publish them.`)) return;
                  setCatalog((current) => current ? { ...current, hourlyRate: version.hourlyRate, planRates: version.planRates, features: version.features } : current);
                  setNotice(`Revision ${version.revision} loaded into the form. Review and publish to restore it.`);
                }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-50">Load revision {version.revision}{version.createdAt ? ` · ${new Date(version.createdAt).toLocaleDateString("en-IN")}` : ""}</button>)}
              </div>
            </div> : null}
          </>
        )}
      </section>
    </main>
  );
}
