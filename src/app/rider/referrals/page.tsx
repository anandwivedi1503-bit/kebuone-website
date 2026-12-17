"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Gift, Copy, Share2, ArrowLeft, ShieldCheck } from "lucide-react";
import { firebaseAuth } from "@/lib/firebase";

type ReferralData = {
  referralCode: string;
  shareUrl: string;
  approvedReferrals: number;
  availableRewardDays: number;
  lifetimeRewardDays: number;
  redeemedRewardDays: number;
  tiers: Array<{ referrals: number; totalDays: number }>;
  referrals: Array<{ name: string; phone: string; status: string; qualifyingPaidDays: number; claimedAt?: string }>;
  ledger: Array<{ type: string; days: number; note: string; createdAt: string; bookingId?: string }>;
};

export default function RiderReferralPage() {
  const [data, setData] = useState<ReferralData | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = await firebaseAuth?.currentUser?.getIdToken();
      if (!token) throw new Error("Sign in with your rider mobile to view referral rewards.");
      const response = await fetch("/api/referrals", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const json = await response.json();
      if (!response.ok || json.success !== true) throw new Error(json.message || "Could not load your referral rewards.");
      setData(json.data);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load your referral rewards.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const copy = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.shareUrl);
      setMessage("Referral link copied. Share it with a new driver.");
    } catch { setMessage("Copy is unavailable in this browser. Select and copy the link below."); }
  };

  const share = async () => {
    if (!data) return;
    const text = `Join EVUDDY as a new rider using my referral link: ${data.shareUrl}. Complete KYC and 7 paid ride days to qualify under the referral policy.`;
    if (navigator.share) {
      try { await navigator.share({ title: "EVUDDY Rider Referral", text, url: data.shareUrl }); } catch {}
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_right,_#e5f7ee,_#f8fafc_42%,_#eef2f7)] px-4 pb-16 pt-28 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <Link href="/ride-options" className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-emerald-700"><ArrowLeft size={16} />Back to EVUDDY</Link>
        <section className="overflow-hidden rounded-[30px] bg-slate-950 text-white shadow-xl">
          <div className="grid gap-8 p-6 sm:p-10 md:grid-cols-[1.2fr_0.8fr] md:items-center">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full bg-emerald-300/15 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.16em] text-emerald-200"><Gift size={15} /> EVUDDY rider referral</p>
              <h1 className="mt-4 text-3xl font-black leading-tight sm:text-5xl">Invite a new rider.<br />Earn free rental days.</h1>
              <p className="mt-4 max-w-xl text-sm leading-6 text-slate-300">The new driver must be new to EVUDDY, complete KYC and onboarding, and finish at least seven days of paid rides. Rewards are non-cash and non-transferable, and apply to daily, weekly or monthly rental charges only. Battery swaps, deposits and other charges remain payable.</p>
            </div>
            <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
              <p className="text-xs font-bold uppercase tracking-[0.15em] text-slate-400">Your referral code</p>
              <p className="mt-2 select-all font-mono text-3xl font-black tracking-[0.18em] text-emerald-300">{loading ? "············" : data?.referralCode || "—"}</p>
              {data ? <input readOnly value={data.shareUrl} className="mt-3 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-300" aria-label="Referral link" /> : null}
              <div className="mt-3 flex gap-2">
                <button onClick={() => void copy()} disabled={!data} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-3 text-sm font-extrabold text-slate-950 disabled:opacity-50"><Copy size={16} />Copy link</button>
                <button onClick={() => void share()} disabled={!data} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/20 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"><Share2 size={16} />Share</button>
              </div>
            </div>
          </div>
        </section>

        {message ? <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900">{message}</p> : null}
        {!data && !loading ? <button onClick={() => void load()} className="rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white">Try again</button> : null}

        <section className="grid gap-3 sm:grid-cols-3">
          {[
            ["Approved referrals", data?.approvedReferrals ?? "—"],
            ["Free rental days available", data?.availableRewardDays ?? "—"],
            ["Free days earned", data?.lifetimeRewardDays ?? "—"],
          ].map(([label, value]) => <div key={label} className="rounded-2xl border border-white bg-white/90 p-5 shadow-sm"><p className="text-xs font-bold uppercase tracking-[0.13em] text-slate-500">{label}</p><p className="mt-2 text-3xl font-black text-slate-950">{loading ? "…" : value}</p></div>)}
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 text-emerald-600" /><div><h2 className="text-xl font-extrabold text-slate-950">Reward milestones</h2><p className="mt-1 text-sm text-slate-500">Total free rental days after the required number of referred drivers are verified.</p></div></div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{data?.tiers.map((tier) => <div key={tier.referrals} className="rounded-2xl bg-slate-50 p-4"><p className="text-sm font-bold text-slate-500">{tier.referrals} eligible {tier.referrals === 1 ? "driver" : "drivers"}</p><p className="mt-1 text-2xl font-black text-emerald-700">{tier.totalDays} days total</p></div>)}</div>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <h2 className="text-xl font-extrabold text-slate-950">Your referrals</h2>
          {loading ? <p className="py-8 text-sm text-slate-500">Loading…</p> : data?.referrals.length ? <div className="mt-4 divide-y divide-slate-100">{data.referrals.map((item, index) => <div key={`${item.name}-${index}`} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold text-slate-900">{item.name} · {item.phone}</p><p className="text-sm text-slate-500">{item.qualifyingPaidDays.toFixed(2)} of 7 completed paid ride days</p></div><span className="w-fit rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">{item.status}</span></div>)}</div> : <p className="py-8 text-sm text-slate-500">No referred riders yet. Share your link to get started.</p>}
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <h2 className="text-xl font-extrabold text-slate-950">Reward history</h2>
          {data?.ledger.length ? <div className="mt-3 divide-y divide-slate-100">{data.ledger.map((entry, index) => <div key={`${entry.createdAt}-${index}`} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold capitalize text-slate-800">{entry.type} · {entry.days} day(s)</p><p className="text-xs text-slate-500">{entry.note}{entry.bookingId ? ` · ${entry.bookingId}` : ""}</p></div><time className="text-xs text-slate-400">{new Date(entry.createdAt).toLocaleDateString()}</time></div>)}</div> : <p className="py-6 text-sm text-slate-500">No reward activity yet.</p>}
        </section>
      </div>
    </main>
  );
}
