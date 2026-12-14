"use client";

import { useCallback, useEffect, useState } from "react";

type Scope = "fleet.read" | "telemetry.read" | "battery.read" | "battery-swaps.read";
type Grant = {
  _id: string;
  vendorName: string;
  contactEmail: string;
  purpose: string;
  requestedScopes: Scope[];
  grantedScopes: Scope[];
  status: "Pending" | "Approved" | "Rejected" | "Revoked";
  expiresAt: string;
  tokenPrefix?: string;
  useCount?: number;
  lastUsedAt?: string;
};

const scopes: Array<{ id: Scope; label: string; detail: string }> = [
  { id: "fleet.read", label: "Fleet status", detail: "Vehicle sticker, model, status, and hub." },
  { id: "telemetry.read", label: "Vehicle telemetry", detail: "Precise vehicle GPS, speed, battery, lock, and alerts." },
  { id: "battery.read", label: "Battery inventory", detail: "Battery ID, vehicle or hub, charge, health, and status." },
  { id: "battery-swaps.read", label: "Battery swap records", detail: "Swap IDs, vehicles, batteries, percentages, and status." },
];

export default function DataSharingPanel() {
  const [rows, setRows] = useState<Grant[]>([]);
  const [vendorName, setVendorName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [purpose, setPurpose] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<Scope[]>([]);
  const [expiresInDays, setExpiresInDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [issuedToken, setIssuedToken] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/data-access", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || "Unable to load data access requests.");
    setRows(Array.isArray(data.data) ? data.data : []);
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(String(e.message || e)));
  }, [load]);

  const createRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    setIssuedToken("");
    try {
      const res = await fetch("/api/admin/data-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendorName, contactEmail, purpose, scopes: selectedScopes, expiresInDays }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Could not create request.");
      setVendorName("");
      setContactEmail("");
      setPurpose("");
      setSelectedScopes([]);
      setNotice("Request recorded as pending. The vendor has no access until you approve it.");
      await load();
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  const actOnRequest = async (id: string, action: "approve" | "reject" | "revoke") => {
    const grant = rows.find((row) => row._id === id);
    if (action === "approve" && grant) {
      const scopesText = grant.requestedScopes.map((scope) => scopes.find((entry) => entry.id === scope)?.label || scope).join(", ");
      if (!window.confirm(`Approve ${grant.vendorName} for ${scopesText} until ${new Date(grant.expiresAt).toLocaleDateString()}? This creates a vendor API key. Rider identity, KYC, and payment data remain blocked.`)) return;
    }
    if (action === "revoke" && grant && !window.confirm(`Revoke ${grant.vendorName}'s vendor API access now?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    setIssuedToken("");
    try {
      const res = await fetch(`/api/admin/data-access/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || `Could not ${action} access.`);
      if (data.data?.token) {
        setIssuedToken(String(data.data.token));
        setNotice("Token issued once. Copy it now and send it only to the approved vendor through your secure channel.");
      } else {
        setNotice(action === "revoke" ? "Vendor access revoked." : `Request ${action}ed.`);
      }
      await load();
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-7 rounded-3xl border border-amber-200 bg-white p-5 shadow-sm sm:p-7">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-emerald-700">Super admin control</p>
          <h2 className="mt-1 text-2xl font-black text-slate-950">External data access</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
            Vendor API access starts disabled. Record the request, approve only the required scopes, set an expiry, and revoke access at any time. Every data read is audited.
          </p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">Nexular inbound key stays separate</span>
      </div>

      <form onSubmit={(event) => void createRequest(event)} className="mt-5 grid gap-3 rounded-2xl bg-slate-50 p-4 sm:grid-cols-2">
        <input required maxLength={120} value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="Vendor / company name" className="min-h-11 rounded-xl border border-slate-200 bg-white px-3" />
        <input required type="email" maxLength={160} value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="Business contact email" className="min-h-11 rounded-xl border border-slate-200 bg-white px-3" />
        <textarea required minLength={10} maxLength={500} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Why is this vendor requesting EVUDDY data?" className="min-h-20 rounded-xl border border-slate-200 bg-white px-3 py-2 sm:col-span-2" />
        <fieldset className="rounded-xl border border-slate-200 bg-white p-3 sm:col-span-2">
          <legend className="px-1 text-sm font-bold text-slate-800">Requested data scopes</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {scopes.map((scope) => (
              <label key={scope.id} className="flex gap-2 rounded-lg bg-slate-50 p-2 text-sm">
                <input type="checkbox" checked={selectedScopes.includes(scope.id)} onChange={(e) => setSelectedScopes((current) => e.target.checked ? [...current, scope.id] : current.filter((item) => item !== scope.id))} className="mt-1" />
                <span><strong>{scope.label}</strong><span className="block text-xs text-slate-600">{scope.detail}</span></span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs font-semibold text-amber-800">Rider names, phone numbers, KYC, payment, wallet, and agreement records are not available through the vendor API.</p>
        </fieldset>
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          Access expires in
          <input type="number" min={1} max={90} value={expiresInDays} onChange={(e) => setExpiresInDays(Number(e.target.value))} className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-2" />
          days (max 90)
        </label>
        <button disabled={busy} className="min-h-11 rounded-xl bg-slate-950 px-4 font-bold text-white disabled:opacity-60">Record request · no access yet</button>
      </form>

      {error ? <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p> : null}
      {notice ? <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">{notice}</p> : null}
      {issuedToken ? (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
          <label className="block text-sm font-bold text-amber-950">One-time vendor token — copy and store securely</label>
          <textarea readOnly value={issuedToken} onFocus={(e) => e.currentTarget.select()} className="mt-2 min-h-20 w-full rounded-lg border border-amber-200 bg-white p-3 font-mono text-sm" />
          <p className="mt-1 text-xs text-amber-900">EVUDDY stores only a hash. This token cannot be displayed again; revoke it if it is lost or exposed.</p>
        </div>
      ) : null}

      <div className="mt-5 space-y-3">
        {rows.length ? rows.map((row) => (
          <article key={row._id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><strong>{row.vendorName}</strong><span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-bold">{row.status}</span></div>
              <p className="mt-1 text-sm text-slate-600">{row.contactEmail} · expires {new Date(row.expiresAt).toLocaleDateString()}</p>
              <p className="mt-1 text-sm text-slate-700">{row.purpose}</p>
              <p className="mt-1 text-xs text-slate-500">Scopes: {(row.grantedScopes?.length ? row.grantedScopes : row.requestedScopes).join(", ") || "none"}{row.tokenPrefix ? ` · token ${row.tokenPrefix}…` : ""}{row.useCount ? ` · ${row.useCount} API reads` : ""}</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {row.status === "Pending" ? <>
                <button type="button" disabled={busy} onClick={() => void actOnRequest(row._id, "approve")} className="min-h-10 rounded-xl bg-emerald-700 px-3 font-bold text-white">Approve & issue token</button>
                <button type="button" disabled={busy} onClick={() => void actOnRequest(row._id, "reject")} className="min-h-10 rounded-xl border border-slate-300 px-3 font-bold">Reject</button>
              </> : null}
              {row.status === "Approved" ? <button type="button" disabled={busy} onClick={() => void actOnRequest(row._id, "revoke")} className="min-h-10 rounded-xl border border-red-200 bg-red-50 px-3 font-bold text-red-800">Revoke access</button> : null}
            </div>
          </article>
        )) : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No vendor data requests are recorded. No vendor can use EVUDDY’s vendor data API until a super admin approves a request.</p>}
      </div>
    </section>
  );
}
