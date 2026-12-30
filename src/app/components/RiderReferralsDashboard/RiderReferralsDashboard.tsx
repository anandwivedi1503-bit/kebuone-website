"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Clock3, Gift, RefreshCw, ShieldCheck, X } from "lucide-react";

type ReferralRow = {
  riderId: string;
  fullName: string;
  phone: string;
  onboardingStatus: string;
  kycStatus: string;
  referralCodeUsed: string;
  referralStatus: "In Progress" | "Eligible" | "Approved" | "Rejected";
  qualifyingPaidDays: number;
  claimedAt?: string;
  reviewedAt?: string | null;
  reviewedBy?: string;
  reviewNote?: string;
  referrer?: { riderId: string; fullName: string; phone: string; approvedReferrals: number; availableRewardDays: number; lifetimeRewardDays: number } | null;
};

const statuses = ["all", "Eligible", "In Progress", "Approved", "Rejected"];

export default function RiderReferralsDashboard() {
  const [rows, setRows] = useState<ReferralRow[]>([]);
  const [tiers, setTiers] = useState<Array<{ referrals: number; totalDays: number }>>([]);
  const [filter, setFilter] = useState("all");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [referrerRiderId, setReferrerRiderId] = useState("");
  const [referredRiderId, setReferredRiderId] = useState("");
  const [referralDate, setReferralDate] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  });
  const [linkBusy, setLinkBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch(`/api/referrals?status=${encodeURIComponent(filter)}`, { cache: "no-store" });
      const json = await response.json();
      if (!response.ok || json.success !== true) throw new Error(json.message || "Could not load referrals.");
      setRows(Array.isArray(json.data) ? json.data : []);
      setTiers(Array.isArray(json.tiers) ? json.tiers : []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load referrals.");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => ({
    eligible: rows.filter((row) => row.referralStatus === "Eligible").length,
    inProgress: rows.filter((row) => row.referralStatus === "In Progress").length,
    approved: rows.filter((row) => row.referralStatus === "Approved").length,
  }), [rows]);

  const review = async (row: ReferralRow, action: "approve" | "reject") => {
    if (action === "reject" && (notes[row.riderId] || "").trim().length < 5) {
      setMessage("Add a short reason before rejecting a referral.");
      return;
    }
    setBusyId(row.riderId);
    setMessage("");
    try {
      const response = await fetch("/api/referrals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ riderId: row.riderId, action, note: notes[row.riderId] || "" }),
      });
      const json = await response.json();
      if (!response.ok || json.success !== true) throw new Error(json.message || "Could not save review.");
      setMessage(action === "approve"
        ? `Referral approved. ${Number(json.data?.daysGranted || 0)} free rental day(s) were added at the policy milestone.`
        : "Referral rejected and the decision was recorded.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save review.");
    } finally {
      setBusyId("");
    }
  };

  const linkStaffReferral = async () => {
    const referrerId = referrerRiderId.trim().toUpperCase();
    const referredId = referredRiderId.trim().toUpperCase();
    if (!/^RDR-\d{6}$/.test(referrerId) || !/^RDR-\d{6}$/.test(referredId) || referrerId === referredId) {
      setMessage("Enter two different rider IDs in the RDR-000000 format.");
      return;
    }
    setLinkBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/referrals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "link", referrerRiderId: referrerId, referredRiderId: referredId, referralDate, note: "Staff-reported referral" }),
      });
      const json = await response.json();
      if (!response.ok || json.success !== true) throw new Error(json.message || "Could not link this referral.");
      const successMessage = json.data?.alreadyLinked
        ? `This pair is already linked (${json.data.status}). No duplicate was created.`
        : `Referral recorded as ${json.data.status}. ${Number(json.data?.qualifyingPaidDays || 0).toFixed(2)} of 7 required paid ride days are complete; the policy reward will appear after eligibility and approval.`;
      await load();
      setMessage(successMessage);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not link this referral.");
    } finally {
      setLinkBusy(false);
    }
  };

  return (
    <section className="space-y-5">
      <header className="flex flex-col gap-3 rounded-3xl border border-emerald-100 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-600">Rider growth</p>
          <h1 className="mt-1 text-2xl font-extrabold text-slate-950 sm:text-3xl">Referral review</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">Review referred riders after seven completed, fully paid ride days and successful KYC/onboarding. Approvals issue rental-only days according to the approved referral count.</p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          <RefreshCw size={16} /> Refresh
        </button>
      </header>

      <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4 sm:p-5" aria-label="Record an offline referral">
        <h2 className="font-bold text-sky-950">Record a phone or yard referral</h2>
        <p className="mt-1 text-sm leading-6 text-sky-900">Use this when staff confirms that a new rider was referred offline. This records attribution only; rewards remain gated by the policy qualification and the review button below.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_180px_auto]">
          <input aria-label="Referring rider ID" value={referrerRiderId} onChange={event => setReferrerRiderId(event.target.value.toUpperCase())} placeholder="Referrer · RDR-000000" className="min-h-11 rounded-xl border border-sky-200 bg-white px-3 text-sm" />
          <input aria-label="Referred rider ID" value={referredRiderId} onChange={event => setReferredRiderId(event.target.value.toUpperCase())} placeholder="New rider · RDR-000000" className="min-h-11 rounded-xl border border-sky-200 bg-white px-3 text-sm" />
          <input aria-label="Referral date" type="date" value={referralDate} onChange={event => setReferralDate(event.target.value)} className="min-h-11 rounded-xl border border-sky-200 bg-white px-3 text-sm" />
          <button type="button" disabled={linkBusy} onClick={() => void linkStaffReferral()} className="rounded-xl bg-sky-800 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{linkBusy ? "Recording…" : "Record referral"}</button>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: "Eligible to review", value: counts.eligible, icon: ShieldCheck },
          { label: "Still qualifying", value: counts.inProgress, icon: Clock3 },
          { label: "Approved in view", value: counts.approved, icon: Gift },
        ].map((card) => <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-sm font-semibold text-slate-500"><span>{card.label}</span><card.icon size={18} className="text-emerald-600" /></div>
          <p className="mt-3 text-3xl font-extrabold text-slate-950">{card.value}</p>
        </div>)}
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Reward milestones</h2>
            <p className="text-sm text-slate-500">Milestone totals are cumulative targets; only the difference is granted at each threshold.</p>
          </div>
          <div className="flex flex-wrap gap-2">{tiers.map((tier) => <span key={tier.referrals} className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">{tier.referrals} referrals · {tier.totalDays} days total</span>)}</div>
        </div>

        <div className="my-4 flex flex-wrap gap-2">{statuses.map((status) => <button key={status} onClick={() => setFilter(status)} className={`rounded-full px-3.5 py-2 text-xs font-bold ${filter === status ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{status === "all" ? "All" : status}</button>)}</div>
        {message ? <p role="status" className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">{message}</p> : null}
        {loading ? <p className="py-12 text-center text-sm text-slate-500">Loading referral records…</p> : rows.length === 0 ? <p className="py-12 text-center text-sm text-slate-500">No referral records in this view.</p> : (
          <div className="space-y-3">
            {rows.map((row) => <article key={row.riderId} className="rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="grid flex-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  <div><p className="text-xs font-bold uppercase tracking-wider text-slate-400">Referred rider</p><p className="mt-1 font-bold text-slate-900">{row.fullName} · {row.riderId}</p><p className="text-sm text-slate-600">{row.phone}</p><p className="mt-1 text-xs text-slate-500">KYC {row.kycStatus} · onboarding {row.onboardingStatus}</p></div>
                  <div><p className="text-xs font-bold uppercase tracking-wider text-slate-400">Referrer</p><p className="mt-1 font-bold text-slate-900">{row.referrer?.fullName || "Referrer unavailable"}</p><p className="text-sm text-slate-600">{row.referrer?.phone || ""} · {row.referrer?.riderId || ""}</p><p className="mt-1 text-xs text-slate-500">{row.referrer?.approvedReferrals || 0} approved · {row.referrer?.availableRewardDays || 0} days available</p></div>
                  <div><p className="text-xs font-bold uppercase tracking-wider text-slate-400">Qualification</p><p className="mt-1 font-bold text-slate-900">{row.qualifyingPaidDays.toFixed(2)} / 7.00 paid ride days</p><p className="mt-1 text-sm text-slate-600">Code {row.referralCodeUsed} · {row.referralStatus}</p><p className="mt-1 text-xs text-slate-500">Claimed {row.claimedAt ? new Date(row.claimedAt).toLocaleString() : "—"}</p></div>
                </div>
                {row.referralStatus === "Eligible" ? <div className="flex min-w-0 flex-col gap-2 xl:w-64">
                  <input value={notes[row.riderId] || ""} onChange={(event) => setNotes((old) => ({ ...old, [row.riderId]: event.target.value }))} maxLength={500} placeholder="Optional approval note" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500" />
                  <div className="flex gap-2"><button disabled={!!busyId} onClick={() => void review(row, "approve")} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Check size={16} />Approve</button><button disabled={!!busyId} onClick={() => void review(row, "reject")} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2.5 text-sm font-bold text-rose-700 disabled:opacity-50"><X size={16} />Reject</button></div>
                  {busyId === row.riderId ? <span className="text-xs text-slate-500">Saving review…</span> : null}
                </div> : row.reviewedAt ? <p className="text-xs text-slate-500">Reviewed by {row.reviewedBy || "staff"} · {new Date(row.reviewedAt).toLocaleString()} {row.reviewNote ? `· ${row.reviewNote}` : ""}</p> : null}
              </div>
            </article>)}
          </div>
        )}
      </div>
    </section>
  );
}
