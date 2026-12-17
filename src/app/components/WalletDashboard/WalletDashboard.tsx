"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { startOpsPoll } from "@/lib/opsPoll";
import { consumeOpsFocus } from "@/lib/opsFocus";

import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import DashboardCard from "../DashboardUI/DashboardCard";
import SectionHeader from "../DashboardUI/SectionHeader";
import ActionButton from "../DashboardUI/ActionButton";
import StatusBadge from "../DashboardUI/StatusBadge";
import DashboardActions from "../DashboardUI/DashboardActions";
import { walletLedgerBalance, walletSpendable } from "@/lib/walletMoney";
import OpsMoneyStrip from "../DashboardUI/OpsMoneyStrip";

export default function WalletDashboard() {

const [wallets,setWallets]=useState<any[]>([]);
const [walletSummary,setWalletSummary]=useState({ total: 0, active: 0, blocked: 0, spendable: 0, hold: 0, ledger: 0 });
const [hasMoreWallets,setHasMoreWallets]=useState(false);
const [loadingMoreWallets,setLoadingMoreWallets]=useState(false);
const [transactions,setTransactions]=useState<any[]>([]);
const [walletTxnSummary,setWalletTxnSummary]=useState({ total: 0, successful: 0, credits: 0, debits: 0, refunds: 0, depositReleases: 0, adminDebits: 0 });
const [hasMoreWalletTxns,setHasMoreWalletTxns]=useState(false);
const [loadingMoreWalletTxns,setLoadingMoreWalletTxns]=useState(false);
const walletCursorRef=useRef("");
const walletTxnCursorRef=useRef("");
const loadingWalletMoreRef=useRef(false);
const loadingWalletTxnMoreRef=useRef(false);

const [search,setSearch]=useState(() => consumeOpsFocus());
const [statusFilter, setStatusFilter] = useState("ALL");
const [holdFilter, setHoldFilter] = useState<"ALL" | "HOLD" | "CREDIT">("HOLD");

const [selectedWallet,setSelectedWallet]=useState<any>(null);
const [showDetails,setShowDetails]=useState(false);

const [showDebit,setShowDebit]=useState(false);
const [showHistory,setShowHistory]=useState(false);
const [amount,setAmount]=useState(0);
const [remarks,setRemarks]=useState("");
const [loading,setLoading]=useState(false);
const [history,setHistory]=useState<any[]>([]);
const [pageLoading, setPageLoading] = useState(true);
const [refundBusyId, setRefundBusyId] = useState("");

const settleDepositRefund = async (
  refund: { id: string; amount?: number; bookingId?: string },
  sendToRazorpay: boolean
) => {
  const rupees = Number(refund.amount || 0).toLocaleString("en-IN");
  const ok = confirm(
    sendToRazorpay
      ? `Return ₹${rupees} security deposit for ${refund.bookingId || "this booking"} to the original Razorpay payment?`
      : `Credit ₹${rupees} security deposit to this rider wallet? Use this when there is no Razorpay capture.`
  );
  if (!ok) return;
  setRefundBusyId(refund.id);
  try {
    const res = await fetch(`/api/refunds/${refund.id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        refundStatus: "REFUNDED",
        sendToRazorpay,
        notifyRider: true,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      alert(data.message || "Could not return the security deposit.");
      return;
    }
    if (
      data.pendingGatewayConfirmation ||
      data.data?.refundStatus === "PROCESSING"
    ) {
      alert(
        data.message ||
          "Razorpay accepted the request. The deposit will leave the pending list after the gateway confirms the refund."
      );
      await loadWallets(false);
      return;
    }
    alert(data.message || "Security deposit refund completed.");
    setSelectedWallet((current: { pendingDepositRefunds?: Array<{ id: string }> } | null) =>
      current
        ? {
            ...current,
            pendingDepositRefunds: (current.pendingDepositRefunds || []).filter(
              (row) => row.id !== refund.id
            ),
          }
        : current
    );
    await loadWallets(false);
  } finally {
    setRefundBusyId("");
  }
};

const createIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `wallet-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

useEffect(() => {

    loadWallets(true);
    loadTransactions();

    return startOpsPoll(() =>
      Promise.all([loadWallets(false), loadTransactions()])
    );

}, []);

const loadWallets = async (showPageLoader = false, loadOlder = false) => {
  if (loadOlder && (!walletCursorRef.current || loadingWalletMoreRef.current)) return;
  if (loadOlder) {
    loadingWalletMoreRef.current = true;
    setLoadingMoreWallets(true);
  }
  if (showPageLoader) {
    setPageLoading(true);
  }

  try {
    const params = new URLSearchParams({ limit: "100" });
    if (loadOlder) params.set("cursor", walletCursorRef.current);
    const res = await fetch(`/api/wallet?${params.toString()}`, {
      cache: "no-store",
      credentials: "include",
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(
        data.message || "Unable to load wallets."
      );
    }

    if (data.summary) setWalletSummary((current) => ({ ...current, ...data.summary }));

    const rows = Array.isArray(data.data) ? data.data : [];
    setWallets((current) => {
      const key = (row: any) => String(row._id || row.riderId);
      if (loadOlder) {
        const seen = new Set(current.map(key));
        return [...current, ...rows.filter((row: any) => !seen.has(key(row)) && Boolean(seen.add(key(row))))];
      }
      const seen = new Set(rows.map(key));
      return [...rows, ...current.filter((row) => !seen.has(key(row)))];
    });
    if (loadOlder || !walletCursorRef.current) {
      walletCursorRef.current = String(data.pagination?.nextCursor || "");
    }
    setHasMoreWallets(Boolean(data.pagination?.hasMore));
  } catch (error) {
    console.error("LOAD WALLETS ERROR:", error);
  } finally {
    setPageLoading(false);
    if (loadOlder) {
      loadingWalletMoreRef.current = false;
      setLoadingMoreWallets(false);
    }
  }
};



const loadTransactions = async (loadOlder = false) => {
  if (loadOlder && (!walletTxnCursorRef.current || loadingWalletTxnMoreRef.current)) return;
  if (loadOlder) {
    loadingWalletTxnMoreRef.current = true;
    setLoadingMoreWalletTxns(true);
  }
  try {
    const params = new URLSearchParams({ limit: "100" });
    if (loadOlder) params.set("cursor", walletTxnCursorRef.current);
    const res = await fetch(`/api/wallet-transactions?${params.toString()}`, {
      cache: "no-store",
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(
        data.message ||
          "Unable to load transactions."
      );
    }

    if (data.summary) setWalletTxnSummary((current) => ({ ...current, ...data.summary }));

    const rows = Array.isArray(data.data) ? data.data : [];
    setTransactions((current) => {
      const key = (row: any) => String(row._id || row.transactionId);
      if (loadOlder) {
        const seen = new Set(current.map(key));
        return [...current, ...rows.filter((row: any) => !seen.has(key(row)) && Boolean(seen.add(key(row))))];
      }
      const seen = new Set(rows.map(key));
      return [...rows, ...current.filter((row) => !seen.has(key(row)))];
    });
    if (loadOlder || !walletTxnCursorRef.current) {
      walletTxnCursorRef.current = String(data.pagination?.nextCursor || "");
    }
    setHasMoreWalletTxns(Boolean(data.pagination?.hasMore));
  } catch (error) {
    console.error(
      "LOAD TRANSACTIONS ERROR:",
      error
    );
  } finally {
    if (loadOlder) {
      loadingWalletTxnMoreRef.current = false;
      setLoadingMoreWalletTxns(false);
    }
  }
};

const debitWallet = async () => {
  if (!selectedWallet) return;

  const debitAmount = Number(amount);

  if (
    !Number.isFinite(debitAmount) ||
    debitAmount < 1 ||
    debitAmount > 50000
  ) {
    alert("Amount must be between ₹1 and ₹50,000.");
    return;
  }

  if (remarks.length > 200) {
    alert("Remarks cannot exceed 200 characters.");
    return;
  }

  if (
    debitAmount >
    walletSpendable(selectedWallet)
  ) {
    alert("Insufficient wallet balance.");
    return;
  }

  setLoading(true);

  try {
    const res = await fetch("/api/wallet/debit", {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": createIdempotencyKey(),
      },

      body: JSON.stringify({
        riderId: selectedWallet.riderId,
        amount: debitAmount,
        remarks: remarks.trim(),
      }),
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(
        data.message || "Debit failed."
      );
    }

    setShowDebit(false);
    setAmount(0);
    setRemarks("");

    await Promise.all([
      loadWallets(),
      loadTransactions(),
    ]);

    alert(
      data.duplicate
        ? "This debit was already processed."
        : "Wallet Debited Successfully"
    );
  } catch (error) {
    console.error("DEBIT ERROR:", error);

    alert(
      error instanceof Error
        ? error.message
        : "Unable to debit wallet."
    );
  } finally {
    setLoading(false);
  }
};

const loadHistory = async (riderId: string) => {

  const res = await fetch(`/api/wallet/history/${riderId}`);

  const data = await res.json();

  if (data.success) {
    setHistory(data.data);
  }

};

const toggleWalletStatus = async (
walletId:string,
status:string
)=>{

const res = await fetch(`/api/wallet/${walletId}`, {
  method: "PATCH",
  credentials: "include",
  headers: {
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    status: status === "Active" ? "Blocked" : "Active",
  }),
});

const data = await res.json();

if(data.success){

loadWallets();

}else{

alert(data.message || "Unable to update wallet. Check ops login and desk access.");

}

};

const totalSpendable = walletSummary.spendable;
const totalHold = walletSummary.hold;
const totalLedger = walletSummary.ledger;
const totalCredits = walletTxnSummary.credits;
const totalDebits = walletTxnSummary.debits;
const filteredWallets = useMemo(() => {

  return wallets.filter((wallet) => {

    const keyword = search.toLowerCase();

    const matchesSearch =

      wallet.riderId?.toLowerCase().includes(keyword) ||

      wallet.userName?.toLowerCase().includes(keyword) ||

      wallet.phone?.includes(search);

    const matchesStatus =

      statusFilter === "ALL" ||

      wallet.status === statusFilter;

    const hold = Number(wallet.securityDepositHold || 0);
    const credit = walletSpendable(wallet);
    const matchesHold =
      holdFilter === "ALL" ||
      (holdFilter === "HOLD" && hold > 0) ||
      (holdFilter === "CREDIT" && credit > 0);

    return matchesSearch && matchesStatus && matchesHold;

  });

}, [wallets, search, statusFilter, holdFilter]);

if (pageLoading) {

    return (

        <PageContainer>

            <div className="flex h-[500px] items-center justify-center">

                <div className="text-2xl font-bold">

                    Loading Wallet Dashboard...

                </div>

            </div>

        </PageContainer>

    );

}

return(

<PageContainer>

<DashboardHeader
title="Wallet Dashboard"
subtitle="Wallet tracks each rider’s refundable security-deposit balance. After a completed ride, return the booking’s recorded amount from this rider card (Razorpay or wallet credit) or from Refunds."
/>

<OpsMoneyStrip />

<KPIGrid>

<KPICard
title="Wallets"
value={walletSummary.total}
subtitle="All non-deleted wallets"
icon="👛"
color="pink"
selected={holdFilter === "ALL" && statusFilter === "ALL"}
onClick={() => {
  setHoldFilter("ALL");
  setStatusFilter("ALL");
}}
/>

<KPICard
title="Spendable credit"
value={`₹${totalSpendable.toLocaleString("en-IN")}`}
subtitle="Not for recharge — leftover only"
icon="💰"
color="green"
selected={holdFilter === "CREDIT"}
onClick={() => setHoldFilter("CREDIT")}
/>

<KPICard
title="Credits"
value={`₹${totalCredits.toLocaleString("en-IN")}`}
subtitle={`Successful wallet credits · ${walletTxnSummary.total} ledger entries total`}
icon="⬆️"
color="blue"
/>

<KPICard
title="Debits"
value={`₹${totalDebits.toLocaleString("en-IN")}`}
subtitle="Successful wallet debits"
icon="⬇️"
color="yellow"
/>

<KPICard
title="Ledger"
value={`₹${totalLedger.toLocaleString("en-IN")}`}
subtitle="Gross wallet balance"
icon="📊"
color="blue"
/>

<KPICard
title="Security deposit hold"
value={`₹${totalHold.toLocaleString("en-IN")}`}
subtitle="Held until scooter return — not spendable"
icon="🔒"
color="yellow"
selected={holdFilter === "HOLD"}
onClick={() => setHoldFilter("HOLD")}
/>

</KPIGrid>

<SectionHeader
title="Wallet Search"
subtitle="Search rider wallet by Rider ID, Name or Phone."
/>

<div className="mb-8">

<input
type="text"
placeholder="Search Wallet..."
value={search}
onChange={(e)=>setSearch(e.target.value)}
className="
w-full
rounded-2xl
border
border-pink-100
bg-white
px-5
py-4
focus:outline-none
focus:ring-2
focus:ring-pink-200
"
/>

</div>

<div className="mb-8 flex flex-wrap gap-3">

{[
"ALL",
"Active",
"Blocked",
].map((status)=>(

<button

key={status}

onClick={()=>setStatusFilter(status)}

className={`

rounded-xl

px-5

py-2

font-semibold

transition

${
statusFilter===status

? "bg-[#18B368] text-white"

: "bg-gray-100 hover:bg-emerald-50"

}

`}

>

{status}

</button>

))}

</div>

<SectionHeader
title="Transaction Analytics"
subtitle="Wallet transaction statistics."
/>

<KPIGrid>

<KPICard
title="Deposit returns"
value={
transactions.filter(
t=>t.transactionType==="Refund"
).length
}
subtitle="Razorpay refunds, not top-ups"
icon="↩️"
color="green"
/>

<KPICard
title="Debit"
value={
transactions.filter(
t=>t.transactionType==="Admin Debit"
).length
}
subtitle="Debits"
icon="➖"
color="red"
/>

<KPICard
title="Refund"
value={
transactions.filter(
t=>t.transactionType==="Refund"
).length
}
subtitle="Refunds"
icon="💸"
color="blue"
/>

<KPICard
title="Transactions"
value={transactions.length}
subtitle="Overall"
icon="📊"
color="yellow"
/>

</KPIGrid>

<SectionHeader
title="Wallet records"
subtitle="Tap Security deposit hold or Spendable credit above. Sheet uses the list on screen."
rightContent={
  <DashboardActions
    filename={
      holdFilter === "HOLD"
        ? "wallet-deposit-hold"
        : holdFilter === "CREDIT"
          ? "wallet-spendable-credit"
          : "wallet-riders"
    }
    rows={filteredWallets.map((w) => ({
      RiderID: w.riderId || "",
      Name: w.userName || "",
      Phone: w.phone || "",
      Ledger: walletLedgerBalance(w),
      Spendable: walletSpendable(w),
      SecurityDepositHold: Number(w.securityDepositHold || 0),
      Freeze: Number(w.freezeAmount || 0),
      LiveBooking: w.liveBooking?.bookingId || "",
      BookingPending: w.liveBooking?.pendingAmount ?? "",
      Status: w.status || "",
    }))}
    onRefresh={() => {
      void loadWallets(false);
      void loadTransactions();
    }}
  />
}
/>

<DashboardCard
title="Wallet Records"
subtitle="All registered rider wallets."
>

<div className="overflow-x-auto rounded-3xl">

<table className="min-w-full">

<thead>

<tr className="bg-pink-50 border-b border-pink-100">

<th className="px-6 py-5 text-left">Rider ID</th>

<th className="px-6 py-5 text-left">Name</th>

<th className="px-6 py-5 text-center">Phone</th>

<th className="px-6 py-5 text-center">Ledger</th>

<th className="px-6 py-5 text-center">Spendable</th>

<th className="px-6 py-5 text-center">Deposit Hold</th>

<th className="px-6 py-5 text-center">Live booking</th>

<th className="px-6 py-5 text-center">Booking pending</th>

<th className="px-6 py-5 text-center">Status</th>

<th className="px-6 py-5 text-center">Actions</th>

</tr>

</thead>

<tbody>

{filteredWallets.map((wallet)=>(

<tr
key={wallet._id}
className="border-b border-pink-50 hover:bg-pink-50/40 transition"
>

<td className="px-6 py-5 font-semibold">
{wallet.riderId}
</td>

<td className="px-6 py-5">
{wallet.userName}
</td>

<td className="px-6 py-5 text-center">
{wallet.phone}
</td>

<td className="px-6 py-5 text-center font-bold text-green-600">
₹{Number(wallet.balance || 0).toLocaleString("en-IN")}
</td>

<td className="px-6 py-5 text-center font-bold text-sky-700">
₹{walletSpendable(wallet).toLocaleString("en-IN")}
</td>

<td className="px-6 py-5 text-center">
₹{Number(wallet.securityDepositHold || 0).toLocaleString("en-IN")}
</td>

<td className="px-6 py-5 text-center text-xs font-semibold">
{wallet.liveBooking?.bookingId || "—"}
{wallet.liveBooking?.paymentStatus ? (
  <div className="mt-1 text-[11px] text-slate-500">{wallet.liveBooking.paymentStatus} · {wallet.liveBooking.rideStatus}</div>
) : null}
</td>

<td className="px-6 py-5 text-center font-bold text-orange-600">
{wallet.liveBooking ? `₹${Number(wallet.liveBooking.pendingAmount || 0).toLocaleString("en-IN")}` : "—"}
</td>

<td className="px-6 py-5 text-center">

<StatusBadge
status={wallet.status==="Active"?"active":"inactive"}
/>

</td>

<td className="px-6 py-5">

<div className="flex gap-2 justify-center">

    <button
onClick={()=>{
setSelectedWallet(wallet);
setShowDetails(true);
}}
className="
px-4
py-2
rounded-xl
bg-blue-600
text-white
"
>

View

</button>

<button
onClick={()=>{

setSelectedWallet(wallet);

loadHistory(wallet.riderId);

setShowHistory(true);

}}
className="px-4 py-2 rounded-xl bg-blue-600 text-white"
>
History
</button>

<button

onClick={()=>{

toggleWalletStatus(
wallet._id,
wallet.status
);

}}

className={`
px-4
py-2
rounded-xl
text-white

${
wallet.status==="Active"

? "bg-orange-600"

: "bg-green-600"

}
`}

>

{wallet.status==="Active"

? "Freeze"

: "Unfreeze"}

</button>

</div>

</td>

</tr>

))}

{filteredWallets.length === 0 && (

<tr>

<td
colSpan={7}
className="py-12 text-center text-gray-500"
>

No wallets found.

</td>

</tr>

)}

</tbody>

</table>

</div>

{hasMoreWallets ? (
  <div className="mt-6 flex justify-center">
    <button
      type="button"
      disabled={loadingMoreWallets}
      onClick={() => void loadWallets(false, true)}
      className="rounded-xl border border-pink-100 bg-white px-6 py-3 font-bold text-[#0A1134] hover:bg-pink-50"
    >
      {loadingMoreWallets ? "Loading…" : "Load older wallets"}
    </button>
  </div>
) : null}

</DashboardCard>

{showDebit&&(

<div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">

<div className="bg-white rounded-3xl p-8 w-full max-w-md mx-4">

<h2 className="text-2xl font-bold mb-6">

Debit Wallet

</h2>

<input
  type="number"
  min="1"
  max="50000"
  step="0.01"
  placeholder="Amount"
  value={amount || ""}
  onChange={(e) =>
    setAmount(Number(e.target.value))
  }
  className="w-full border rounded-xl p-3 mb-4"
  disabled={loading}
/>

<textarea
  placeholder="Remarks"
  value={remarks}
  maxLength={200}
  onChange={(e) =>
    setRemarks(e.target.value)
  }
  className="w-full border rounded-xl p-3 mb-6"
  disabled={loading}
/>

<div className="flex gap-4">

<ActionButton
onClick={debitWallet}
disabled={loading}
>

{loading?"Processing...":"Debit"}

</ActionButton>

<button
onClick={()=>{

setShowDebit(false);

setAmount(0);

setRemarks("");

}}
className="px-6 py-3 rounded-xl border"
>

Cancel

</button>

</div>

</div>

</div>

)}

{showHistory&&(

<div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">

<div className="bg-white rounded-3xl p-8 w-full max-w-5xl mx-4 max-h-[80vh] overflow-auto">

<div className="flex justify-between items-center mb-6">

<h2 className="text-2xl font-bold">

Wallet History

</h2>

<button
onClick={()=>setShowHistory(false)}
className="text-xl"
>

✕

</button>

</div>

<table className="min-w-full">

<thead>

<tr className="bg-pink-50">

<th className="px-5 py-4 text-left">

Date

</th>

<th className="px-5 py-4 text-left">

Type

</th>

<th className="px-5 py-4 text-center">

Amount

</th>

<th className="px-5 py-4 text-center">

Balance

</th>

<th className="px-5 py-4">

Remarks

</th>

</tr>

</thead>

<tbody>

{history.map((txn)=>(

<tr
key={txn._id}
className="border-b border-pink-50"
>

<td className="px-5 py-4">

{new Date(txn.createdAt).toLocaleString()}

</td>

<td className="px-5 py-4">

{txn.transactionType}

</td>

<td className="px-5 py-4 text-center font-bold">

₹{Number(txn.amount || 0).toLocaleString("en-IN")}

</td>

<td className="px-5 py-4 text-center">

₹{Number(txn.balanceAfter || 0).toLocaleString("en-IN")}

</td>

<td className="px-5 py-4">

{txn.remarks}

</td>

</tr>

))}

</tbody>

</table>

</div>

{hasMoreWalletTxns ? (
  <div className="mt-4 flex justify-center">
    <button
      type="button"
      disabled={loadingMoreWalletTxns}
      onClick={() => void loadTransactions(true)}
      className="rounded-xl border border-pink-100 bg-white px-6 py-3 font-bold text-[#0A1134] hover:bg-pink-50"
    >
      {loadingMoreWalletTxns ? "Loading…" : "Load older wallet transactions"}
    </button>
  </div>
) : null}

</div>

)}

{showDetails && selectedWallet && (

<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">

<div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-3xl bg-white p-8">

<div className="mb-8 flex items-center justify-between">

<h2 className="text-3xl font-black text-[#0A1134]">

Wallet Details

</h2>

<button

onClick={()=>setShowDetails(false)}

className="rounded-xl bg-red-600 px-4 py-2 font-bold text-white"

>

Close

</button>

</div>

<div className="grid gap-6 md:grid-cols-2">

<div className="rounded-2xl border p-5">

<h3 className="mb-4 text-xl font-bold text-[#FF165E]">

Rider

</h3>

<p><b>Rider ID :</b> {selectedWallet.riderId}</p>

<p><b>Name :</b> {selectedWallet.userName}</p>

<p><b>Phone :</b> {selectedWallet.phone}</p>

<p><b>Status :</b> {selectedWallet.status}</p>

</div>

<div className="rounded-2xl border p-5">

<h3 className="mb-4 text-xl font-bold text-[#FF165E]">

Wallet

</h3>

<p><b>Balance :</b> ₹{selectedWallet.balance}</p>

<p><b>Spendable :</b> ₹{walletSpendable(selectedWallet)}</p>

<p><b>Deposit Hold :</b> ₹{selectedWallet.securityDepositHold}</p>

<p><b>Total Recharge :</b> ₹{selectedWallet.totalRecharge}</p>

<p><b>Total Spent :</b> ₹{selectedWallet.totalSpent}</p>

<p><b>Total Refund :</b> ₹{selectedWallet.totalRefund}</p>

{selectedWallet.liveBooking ? (
  <>
    <p className="mt-3 text-sm font-bold text-[#0A1134]">Live booking (same as Booking dashboard)</p>
    <p><b>Booking :</b> {selectedWallet.liveBooking.bookingId}</p>
    <p><b>Received :</b> ₹{Number(selectedWallet.liveBooking.receivedAmount || 0).toLocaleString("en-IN")}</p>
    <p><b>Pending :</b> ₹{Number(selectedWallet.liveBooking.pendingAmount || 0).toLocaleString("en-IN")}</p>
    <p><b>Deposit on booking :</b> ₹{Number(selectedWallet.liveBooking.securityDeposit || 0).toLocaleString("en-IN")}</p>
  </>
) : (
  <p className="mt-3 text-sm font-semibold text-slate-500">No open booking. Wallet balance is EVUDDY credit only.</p>
)}

{Array.isArray(selectedWallet.pendingDepositRefunds) &&
selectedWallet.pendingDepositRefunds.length > 0 ? (
  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
    <p className="text-sm font-bold text-amber-950">Security deposit ready to return</p>
    <p className="mt-1 text-xs text-amber-900">
      Ride is complete and the refund is queued. Send it to the original Razorpay payment, or credit the wallet when the rider paid cash.
    </p>
    {selectedWallet.pendingDepositRefunds.map((refund: { id: string; refundId?: string; bookingId?: string; amount?: number; refundStatus?: string }) => (
      <div key={refund.id} className="mt-3 flex flex-col gap-2">
        <p className="text-sm font-semibold text-slate-800">
          {refund.refundId || refund.id} · {refund.bookingId} · ₹{Number(refund.amount || 0).toLocaleString("en-IN")} · {refund.refundStatus}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={refundBusyId === refund.id}
            onClick={() => settleDepositRefund(refund, true)}
            className="rounded-xl bg-[#0A1134] px-4 py-2 text-sm font-semibold text-white"
          >
            {refundBusyId === refund.id ? "Working..." : "Refund deposit via Razorpay"}
          </button>
          <button
            type="button"
            disabled={refundBusyId === refund.id}
            onClick={() => settleDepositRefund(refund, false)}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
          >
            Credit deposit to wallet
          </button>
        </div>
      </div>
    ))}
  </div>
) : null}

</div>

<div className="rounded-2xl border p-5 md:col-span-2">

<h3 className="mb-4 text-xl font-bold text-[#FF165E]">

Timeline

</h3>

<p>

<b>Created :</b>

<br/>

{selectedWallet.createdAt

? new Date(selectedWallet.createdAt).toLocaleString("en-IN")

: "-"}

</p>

</div>

</div>

</div>

</div>

)}

</PageContainer>

);

}
