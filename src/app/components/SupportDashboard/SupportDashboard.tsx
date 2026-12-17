"use client";

import { useEffect, useRef, useState } from "react";

import { startOpsPoll } from "@/lib/opsPoll";
import { consumeOpsFocus } from "@/lib/opsFocus";
import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import DashboardCard from "../DashboardUI/DashboardCard";
import DashboardActions from "../DashboardUI/DashboardActions";
import SectionHeader from "../DashboardUI/SectionHeader";
import StatusBadge from "../DashboardUI/StatusBadge";

export default function SupportDashboard(){

const [tickets,setTickets]=useState<any[]>([]);
const ticketCursorRef=useRef("");
const loadingMoreTicketsRef=useRef(false);
const [loadingMoreTickets,setLoadingMoreTickets]=useState(false);
const [ticketCounts,setTicketCounts]=useState({
  open: 0,
  inProgress: 0,
  resolved: 0,
  closed: 0,
  critical: 0,
});
const [websiteTicketCounts,setWebsiteTicketCounts]=useState({
  open: 0,
  inProgress: 0,
  resolved: 0,
  closed: 0,
  critical: 0,
});
const [hasMoreTickets,setHasMoreTickets]=useState(false);
const [refunds,setRefunds]=useState<any[]>([]);
const refundCursorRef=useRef("");
const loadingMoreRefundsRef=useRef(false);
const [loadingMoreRefunds,setLoadingMoreRefunds]=useState(false);
const [hasMoreRefunds,setHasMoreRefunds]=useState(false);
const [refundSummary,setRefundSummary]=useState({ pendingCount: 0, refundedCount: 0, refundedAmount: 0 });
const [selectedTicket,setSelectedTicket]=useState<any>(null);
const [editingTicket,setEditingTicket]=useState<any>(null);

const [showEditModal,setShowEditModal]=useState(false);
const [statusFilter,setStatusFilter]=useState("ALL");
const [categoryFilter,setCategoryFilter]=useState("ALL");
const [priorityFilter,setPriorityFilter]=useState<"ALL" | "CRITICAL">("ALL");
const [search,setSearch]=useState(() => consumeOpsFocus());
const [ticketQueue,setTicketQueue]=useState<"riders" | "website">("riders");

const isWebsiteEnquiry = (ticket: { bookingId?: string; ticketSource?: string }) =>
  !String(ticket.bookingId || "").trim() || ticket.ticketSource === "Website";

const queueTickets = tickets.filter((ticket) =>
  ticketQueue === "website" ? isWebsiteEnquiry(ticket) : !isWebsiteEnquiry(ticket)
);

const fetchTickets = async (loadOlder = false) => {
  if (loadOlder && (!ticketCursorRef.current || loadingMoreTicketsRef.current)) return [];
  if (loadOlder) {
    loadingMoreTicketsRef.current = true;
    setLoadingMoreTickets(true);
  }
  try {
  const params = new URLSearchParams({ limit: "100" });
  if (loadOlder) params.set("cursor", ticketCursorRef.current);
  const ticketRes = await fetch(`/api/tickets?${params.toString()}`, { cache: "no-store" });
  const ticketData = await ticketRes.json();
  const rows = Array.isArray(ticketData.data) ? ticketData.data : [];
  setTickets((current) => {
    const key = (ticket: any) => String(ticket._id || ticket.ticketId);
    if (loadOlder) {
      const seen = new Set(current.map(key));
      return [...current, ...rows.filter((ticket: any) => !seen.has(key(ticket)) && Boolean(seen.add(key(ticket))))];
    }
    const seen = new Set(rows.map(key));
    return [...rows, ...current.filter((ticket) => !seen.has(key(ticket)))];
  });
  if (loadOlder || !ticketCursorRef.current) {
    ticketCursorRef.current = String(ticketData.pagination?.nextCursor || "");
  }
  setHasMoreTickets(Boolean(ticketData.pagination?.hasMore));
  const riderCounts = ticketData.activeBookingCounts || ticketData.counts;
  if (riderCounts) {
    setTicketCounts({
      open: Number(riderCounts.open || 0),
      inProgress: Number(riderCounts.inProgress || 0),
      resolved: Number(riderCounts.resolved || 0),
      closed: Number(riderCounts.closed || 0),
      critical: Number(riderCounts.critical || 0),
    });
  }
  if (ticketData.websiteCounts) {
    setWebsiteTicketCounts({
      open: Number(ticketData.websiteCounts.open || 0),
      inProgress: Number(ticketData.websiteCounts.inProgress || 0),
      resolved: Number(ticketData.websiteCounts.resolved || 0),
      closed: Number(ticketData.websiteCounts.closed || 0),
      critical: Number(ticketData.websiteCounts.critical || 0),
    });
  }
  return rows;
  } finally {
    if (loadOlder) {
      loadingMoreTicketsRef.current = false;
      setLoadingMoreTickets(false);
    }
  }
};

const fetchRefunds = async (loadOlder = false) => {
  if (loadOlder && (!refundCursorRef.current || loadingMoreRefundsRef.current)) return;
  if (loadOlder) {
    loadingMoreRefundsRef.current = true;
    setLoadingMoreRefunds(true);
  }
  try {
    const params = new URLSearchParams({ limit: "100" });
    if (loadOlder) params.set("cursor", refundCursorRef.current);
    const [refundRes, summaryRes] = await Promise.all([
      fetch(`/api/refunds?${params.toString()}`, { cache: "no-store" }),
      loadOlder ? Promise.resolve(null) : fetch("/api/refunds?summary=1", { cache: "no-store" }),
    ]);
    const refundData = await refundRes.json();
    const summaryData = summaryRes ? await summaryRes.json() : null;
    const rows = Array.isArray(refundData.data) ? refundData.data : [];
    if (refundData.success) {
      setRefunds((current) => {
        const key = (refund: any) => String(refund._id || refund.refundId);
        if (loadOlder) {
          const seen = new Set(current.map(key));
          return [...current, ...rows.filter((refund: any) => !seen.has(key(refund)))];
        }
        const seen = new Set(rows.map(key));
        return [...rows, ...current.filter((refund) => !seen.has(key(refund)))];
      });
      if (loadOlder || !refundCursorRef.current) {
        refundCursorRef.current = String(refundData.pagination?.nextCursor || "");
      }
      setHasMoreRefunds(Boolean(refundData.pagination?.hasMore));
    }
    if (summaryData.success && summaryData.summary) {
      setRefundSummary({
        pendingCount: Number(summaryData.summary.pendingCount || 0),
        refundedCount: Number(summaryData.summary.refundedCount || 0),
        refundedAmount: Number(summaryData.summary.refundedAmount || 0),
      });
    }
  } catch (error) {
    console.error("SUPPORT REFUND LOAD ERROR:", error);
  } finally {
    if (loadOlder) {
      loadingMoreRefundsRef.current = false;
      setLoadingMoreRefunds(false);
    }
  }
};

const loadData = async () => {
  await Promise.all([fetchTickets(), fetchRefunds()]);
};

useEffect(() => {
  void loadData();
  return startOpsPoll(loadData);
}, []);

const saveTicket = async () => {

if(!editingTicket) return;

const res = await fetch(
`/api/tickets/${editingTicket._id}`,
{
method:"PATCH",
headers:{
"Content-Type":"application/json",
},
body:JSON.stringify(editingTicket),
}
);

const data = await res.json();

if (data.success) {

  const latest = await fetchTickets();

  const found = latest.find(
    (t: any) => t._id === editingTicket._id
  );

  setSelectedTicket(found || null);

  setShowEditModal(false);

  setEditingTicket(null);

}

};

const queueCounts = ticketQueue === "website" ? websiteTicketCounts : ticketCounts;
const openTickets=queueCounts.open;

const inProgressTickets=queueCounts.inProgress;

const resolvedTickets=queueCounts.resolved;

const pendingRefunds=refundSummary.pendingCount;

const criticalTickets=queueCounts.critical;

const totalRefundAmount=refundSummary.refundedAmount;

const closedTickets=queueCounts.closed;

const ticketMatchesDesk = (ticket: any) => {
  const keyword = search.toLowerCase();
  const matchesSearch =
    ticket.ticketId?.toLowerCase().includes(keyword) ||
    ticket.userId?.toLowerCase().includes(keyword) ||
    ticket.bookingId?.toLowerCase().includes(keyword) ||
    ticket.vehicleId?.toLowerCase().includes(keyword) ||
    ticket.category?.toLowerCase().includes(keyword);
  const matchesStatus = statusFilter === "ALL" || ticket.status === statusFilter;
  const matchesCategory = categoryFilter === "ALL" || ticket.category === categoryFilter;
  const matchesPriority =
    priorityFilter === "ALL" || ticket.priority === "Critical";
  return matchesSearch && matchesStatus && matchesCategory && matchesPriority;
};

const visibleTickets = queueTickets.filter(ticketMatchesDesk);

return(

<PageContainer>

<DashboardHeader

title="Support Dashboard"

subtitle="Rider booking complaints and website Contact Us are stored separately in this CRM (same tickets database, different queue)."

/>

<KPIGrid>

<KPICard
title="Open Tickets"
value={openTickets}
subtitle="Needs Attention"
icon="🎫"
color="yellow"
selected={statusFilter === "OPEN" && priorityFilter === "ALL"}
onClick={() => {
  setStatusFilter("OPEN");
  setPriorityFilter("ALL");
}}
/>

<KPICard
title="In Progress"
value={inProgressTickets}
subtitle="Being handled"
icon="🛠️"
color="blue"
selected={statusFilter === "IN-PROGRESS" && priorityFilter === "ALL"}
onClick={() => {
  setStatusFilter("IN-PROGRESS");
  setPriorityFilter("ALL");
}}
/>

<KPICard
title="Critical"
value={criticalTickets}
subtitle="Highest Priority"
icon="🚨"
color="red"
selected={priorityFilter === "CRITICAL"}
onClick={() => {
  setStatusFilter("ALL");
  setPriorityFilter("CRITICAL");
}}
/>

<KPICard
title="Resolved"
value={resolvedTickets}
subtitle="Completed"
icon="✅"
color="green"
selected={statusFilter === "RESOLVED" && priorityFilter === "ALL"}
onClick={() => {
  setStatusFilter("RESOLVED");
  setPriorityFilter("ALL");
}}
/>

<KPICard
title="Closed"
value={closedTickets}
subtitle="Finished"
icon="📦"
color="blue"
selected={statusFilter === "CLOSED" && priorityFilter === "ALL"}
onClick={() => {
  setStatusFilter("CLOSED");
  setPriorityFilter("ALL");
}}
/>

<KPICard
title="Refunds"
value={pendingRefunds}
subtitle="Processing"
icon="💳"
color="yellow"
/>

<KPICard
title="Refund Amount"
value={`₹${totalRefundAmount}`}
subtitle="Paid out (REFUNDED only)"
icon="💰"
color="green"
/>

</KPIGrid>

<SectionHeader

title="Support Tickets"

subtitle="Monitor and manage customer issues."

rightContent={
  <DashboardActions
    filename="SupportTickets.csv"
    onRefresh={() => void loadData()}
    rows={visibleTickets.map((ticket) => ({
      TicketID: ticket.ticketId,
      Source: ticket.ticketSource || (ticket.bookingId ? "Booking" : "Website"),
      BookingID: ticket.bookingId || "",
      User: ticket.userId,
      Category: ticket.category,
      Priority: ticket.priority,
      Status: ticket.status,
      AssignedTo: ticket.assignedTo,
    }))}
  />
}

/>

<DashboardCard

title="Ticket Management"

subtitle="Live Support Tickets"

>

  <div className="mb-4 flex flex-wrap gap-2">
    <button
      type="button"
      onClick={() => setTicketQueue("riders")}
      className={`rounded-full px-4 py-2 text-sm font-bold ${
        ticketQueue === "riders" ? "bg-[#18B368] text-white" : "bg-white text-slate-600"
      }`}
    >
      Rider complaints
    </button>
    <button
      type="button"
      onClick={() => setTicketQueue("website")}
      className={`rounded-full px-4 py-2 text-sm font-bold ${
        ticketQueue === "website" ? "bg-[#0F172A] text-white" : "bg-white text-slate-600"
      }`}
    >
      Contact Us / website
    </button>
  </div>

  <div
className="
mb-8
flex
flex-col
lg:flex-row
gap-4
justify-between
items-stretch
lg:items-center
"
>

    <input
type="text"
placeholder="Search Ticket, Booking, Vehicle..."
value={search}
onChange={(e)=>setSearch(e.target.value)}
className="
w-full
lg:max-w-lg
rounded-2xl
border
border-slate-200
bg-white/90
backdrop-blur-xl
px-5
py-3.5
shadow-sm
transition-all
duration-300
focus:border-[#00C853]
focus:ring-4
focus:ring-[#00C853]/10
focus:outline-none
"
/>

<select

value={statusFilter}

onChange={(e)=>{
setStatusFilter(e.target.value);
setPriorityFilter("ALL");
}}

className="
rounded-2xl
border
border-slate-200
bg-white
px-5
py-3.5
shadow-sm
transition-all
duration-300
focus:border-[#00C853]
focus:ring-4
focus:ring-[#00C853]/10
focus:outline-none
"

>

<option value="ALL">All</option>

<option value="OPEN">Open</option>

<option value="IN-PROGRESS">In Progress</option>

<option value="RESOLVED">Resolved</option>

<option value="CLOSED">Closed</option>

</select>

<select
value={categoryFilter}
onChange={(e)=>setCategoryFilter(e.target.value)}
className="
rounded-2xl
border
border-slate-200
bg-white
px-5
py-3.5
shadow-sm
transition-all
duration-300
focus:border-[#00C853]
focus:ring-4
focus:ring-[#00C853]/10
focus:outline-none
"
>
<option value="ALL">All issues</option>
<option value="VEHICLE_BREAKDOWN">Scooter breakdown</option>
<option value="BATTERY_ISSUE">Battery / swap</option>
<option value="UNLOCK_ISSUE">Unlock / OTP</option>
<option value="PAYMENT_ISSUE">Payment</option>
<option value="REFUND_REQUEST">Refund</option>
<option value="BOOKING_ISSUE">Booking</option>
<option value="OTHER">Other</option>
</select>

</div>

  <div className="overflow-x-auto rounded-3xl">

<table className="min-w-full">

<thead>

<tr className="bg-[#18B368]/8 border-b border-[#18B368]/15">

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Ticket ID
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Source
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Booking
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
User ID
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Trip ID
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Category
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Priority
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Assigned To
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Status
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Created
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Action
</th>

</tr>

</thead>

<tbody>

  {visibleTickets.length===0 && (

<tr>

<td
colSpan={11}
className="py-16 text-center"
>

<div>

<div className="text-5xl mb-4">
🎫
</div>

<h3 className="text-xl font-bold text-slate-700">
No Support Tickets Found
</h3>

<p className="mt-2 text-gray-500">
New customer issues will automatically appear here.
</p>

</div>

</td>

</tr>

)}

{visibleTickets

.map((ticket)=>(

<tr
key={ticket._id}
onClick={()=>setSelectedTicket(ticket)}
className="
cursor-pointer
border-b border-[#18B368]/10 hover:bg-[#18B368]/5
transition
"
>

<td className="px-6 py-5 font-semibold">
{ticket.ticketId}
</td>

<td className="px-6 py-5 text-sm">
{ticket.ticketSource || (ticket.bookingId ? "Mobile App" : "Website")}
</td>

<td className="px-6 py-5 text-sm">
{ticket.bookingId || "—"}
</td>

<td className="px-6 py-5">
{ticket.userId}
</td>

<td className="px-6 py-5">
{ticket.tripId}
</td>

<td className="px-6 py-5 text-center">
{String(ticket.category || "").replace(/_/g, " ")}
</td>

<td className="px-6 py-5 text-center font-semibold">
{ticket.priority}
</td>

<td className="px-6 py-5 text-center">
{ticket.assignedTo}
</td>

<td className="px-6 py-5 text-center">

<select

onClick={(e)=>e.stopPropagation()}

value={ticket.status}

onChange={async(e)=>{
  if(
!confirm(
"Are you sure you want to change this ticket status?"
)
){
return;
}

await fetch(`/api/tickets/${ticket._id}`,{

method:"PATCH",

headers:{

"Content-Type":"application/json"

},

body:JSON.stringify({

status:e.target.value

})

});

 const latest = await fetchTickets();

if (
  selectedTicket &&
  selectedTicket._id === ticket._id
) {
  const found = latest.find(
    (t: any) => t._id === ticket._id
  );

  setSelectedTicket(found || null);
}

}}

className="rounded-lg border border-gray-200 px-3 py-2"

>

<option value="OPEN">OPEN</option>

<option value="IN-PROGRESS">IN-PROGRESS</option>

<option value="RESOLVED">RESOLVED</option>

<option value="CLOSED">CLOSED</option>

</select>

</td>

<td className="px-6 py-5 text-center">
{new Date(ticket.createdAt).toLocaleDateString()}
</td>

<td className="px-6 py-5">
<div className="flex justify-center gap-2">

<button
onClick={(e)=>{
e.stopPropagation();
setEditingTicket({...ticket});
setShowEditModal(true);
}}
className="
rounded-xl
bg-gradient-to-r
from-blue-500
to-blue-600
px-5
py-2.5
font-semibold
text-white
shadow-md
transition-all
duration-300
hover:scale-[1.04]
hover:shadow-xl
"
>
Edit
</button>

<button
onClick={async(e)=>{
e.stopPropagation();

if(!confirm("Delete this ticket?")) return;

await fetch(`/api/tickets/${ticket._id}`,{
method:"DELETE",
});

const latest = await fetchTickets();

if (selectedTicket?._id === ticket._id) {
  setSelectedTicket(null);
}

}}
className="
rounded-xl
bg-gradient-to-r
from-red-500
to-red-600
px-5
py-2.5
font-semibold
text-white
shadow-md
transition-all
duration-300
hover:scale-[1.04]
hover:shadow-xl
"
>
Delete
</button>

</div>
</td>

</tr>

))}

</tbody>

</table>

</div>

{hasMoreTickets ? (
  <div className="mt-6 flex justify-center">
    <button
      type="button"
      disabled={loadingMoreTickets}
      onClick={() => void fetchTickets(true)}
      className="rounded-xl border border-[#18B368]/20 bg-white/90 px-6 py-3 font-bold text-[#0A1134] shadow-sm backdrop-blur-md hover:bg-[#18B368]/5"
    >
      {loadingMoreTickets ? "Loading…" : "Load older tickets"}
    </button>
  </div>
) : null}

</DashboardCard>

{selectedTicket && (

<>

<SectionHeader

title="Ticket Details"

subtitle="Live selected ticket."

/>

<DashboardCard

title="Issue Details"

subtitle="Selected Ticket"

>

<div className="grid md:grid-cols-2 gap-8">

<div className="rounded-3xl border border-[#18B368]/15 bg-white/70 p-8 shadow-sm backdrop-blur-md">

<p className="text-sm font-semibold text-gray-500 mb-3">
Description
</p>

<p className="text-[#0A1134] font-semibold leading-7">
{selectedTicket.description}
</p>

</div>

<div className="rounded-3xl border border-[#18B368]/20 bg-[#18B368]/5 p-8 shadow-sm backdrop-blur-md">

<p className="text-sm font-semibold text-gray-500 mb-3">
Admin remarks (rider sees this on Book EV)
</p>

<p className="text-[#0A1134] font-semibold leading-7">

{selectedTicket.adminRemarks || "No remarks added yet."}

</p>

</div>

</div>

<div
className="
mt-10
grid
grid-cols-2
xl:grid-cols-4
gap-5
"
>

<div
className="
rounded-2xl
border
border-slate-200
bg-gradient-to-br
from-white
to-slate-50
p-5
shadow-sm
"
>
<p className="text-xs uppercase tracking-wide text-gray-500">
Priority
</p>

<h3 className="mt-2 text-lg font-bold text-[#07111F]">
{selectedTicket.priority}
</h3>
</div>

<div
className="
rounded-2xl
border
border-slate-200
bg-gradient-to-br
from-white
to-slate-50
p-5
shadow-sm
"
>
<p className="text-xs uppercase tracking-wide text-gray-500">
Status
</p>

<h3 className="mt-2 text-lg font-bold text-[#07111F]">
{selectedTicket.status}
</h3>
</div>

<div
className="
rounded-2xl
border
border-slate-200
bg-gradient-to-br
from-white
to-slate-50
p-5
shadow-sm
"
>
<p className="text-xs uppercase tracking-wide text-gray-500">
Assigned To
</p>

<h3 className="mt-2 text-lg font-bold text-[#07111F]">
{selectedTicket.assignedTo}
</h3>
</div>

<div
className="
rounded-2xl
border
border-slate-200
bg-gradient-to-br
from-white
to-slate-50
p-5
shadow-sm
"
>
<p className="text-xs uppercase tracking-wide text-gray-500">
Vehicle
</p>

<h3 className="mt-2 text-lg font-bold text-[#07111F]">
{selectedTicket.vehicleId || "-"}
</h3>
</div>

</div>

</DashboardCard>

</>

)}

<SectionHeader

title="Refund Requests"

subtitle="Monitor refund processing and payment gateway status."

/>

<DashboardCard

title="Refund Management"

subtitle="Live Refund Records"

>

  <div className="overflow-x-auto rounded-3xl">

<table className="min-w-full">

<thead>

<tr className="bg-[#18B368]/8 border-b border-[#18B368]/15">

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Refund ID
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Ticket ID
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Amount
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Gateway Ref
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Status
</th>

</tr>

</thead>

<tbody>

{refunds.map((refund)=>(

<tr
key={refund._id}
className="
border-b border-[#18B368]/10 hover:bg-[#18B368]/5
transition
"
>

<td className="px-6 py-5 font-semibold">
{refund.refundId}
</td>

<td className="px-6 py-5">
{refund.ticketId}
</td>

<td className="px-6 py-5 text-center font-bold">
₹{refund.amount}
</td>

<td className="px-6 py-5 text-center">
{refund.gatewayTxnId}
</td>

<td className="px-6 py-5 text-center">

{refund.refundStatus==="REFUNDED"&&(
<StatusBadge status="active"/>
)}

{refund.refundStatus==="PROCESSING"&&(
<StatusBadge status="warning"/>
)}

{refund.refundStatus==="REJECTED"&&(
<StatusBadge status="inactive"/>
)}

</td>

</tr>

))}

</tbody>

</table>

</div>

{hasMoreRefunds ? (
  <div className="mt-6 flex justify-center">
    <button
      type="button"
      disabled={loadingMoreRefunds}
      onClick={() => void fetchRefunds(true)}
      className="rounded-xl border border-[#18B368]/20 bg-white/90 px-6 py-3 font-bold text-[#0A1134] shadow-sm disabled:opacity-60"
    >
      {loadingMoreRefunds ? "Loading…" : "Load older refunds"}
    </button>
  </div>
) : null}

</DashboardCard>

{showEditModal && editingTicket && (

<div
className="
fixed
inset-0
z-[100]
flex
items-center
justify-center
bg-black/60
backdrop-blur-md
px-4
py-6
lg:pl-[272px]
"
>

<div
className="
relative
w-full
max-w-3xl
max-h-[90vh]
overflow-y-auto
rounded-[32px]
ops-glass-card
border
border-[#18B368]/20
shadow-[0_40px_120px_rgba(10,17,52,0.22)]
p-6
md:p-8
"
>

<h2 className="mb-6 text-3xl font-black text-[#0A1134]">
Edit Support Ticket
</h2>

<div className="grid gap-5 md:grid-cols-2">

<input
value={editingTicket.assignedTo || ""}
onChange={(e)=>
setEditingTicket({
...editingTicket,
assignedTo:e.target.value,
})
}
placeholder="Assigned To"
className="rounded-xl border border-gray-200 px-4 py-3"
/>

<input
value={editingTicket.adminRemarks || ""}
onChange={(e)=>
setEditingTicket({
...editingTicket,
adminRemarks:e.target.value,
})
}
placeholder="What the rider should see when this is resolved"
className="rounded-xl border border-gray-200 px-4 py-3"
/>

<select
value={editingTicket.category || "BOOKING_ISSUE"}
onChange={(e)=>
setEditingTicket({
...editingTicket,
category:e.target.value,
})
}
className="rounded-xl border border-gray-200 px-4 py-3"
>
<option value="UNLOCK_ISSUE">Unlock / OTP</option>
<option value="VEHICLE_BREAKDOWN">Scooter breakdown</option>
<option value="BATTERY_ISSUE">Battery / swap</option>
<option value="PAYMENT_ISSUE">Payment</option>
<option value="REFUND_REQUEST">Refund</option>
<option value="BOOKING_ISSUE">Booking</option>
<option value="OVERCHARGING">Overcharging</option>
<option value="OTHER">Other</option>
</select>

<select
value={editingTicket.priority}
onChange={(e)=>
setEditingTicket({
...editingTicket,
priority:e.target.value,
})
}
className="rounded-xl border border-gray-200 px-4 py-3"
>

<option>Low</option>
<option>Medium</option>
<option>High</option>
<option>Critical</option>

</select>

<select
value={editingTicket.status}
onChange={(e)=>
setEditingTicket({
...editingTicket,
status:e.target.value,
})
}
className="rounded-xl border border-gray-200 px-4 py-3"
>

<option value="OPEN">OPEN</option>
<option value="IN-PROGRESS">IN-PROGRESS</option>
<option value="RESOLVED">RESOLVED</option>
<option value="CLOSED">CLOSED</option>

</select>

</div>

<div className="mt-8 flex justify-end gap-4">

<button
onClick={()=>{
setShowEditModal(false);
setEditingTicket(null);
}}
className="
rounded-xl
border
border-slate-300
bg-white
px-6
py-3
font-semibold
transition-all
duration-300
hover:bg-slate-100
"
>
Cancel
</button>

<button
onClick={saveTicket}
className="
rounded-xl
bg-gradient-to-r
from-[#00C853]
to-[#00E676]
px-8
py-3
font-bold
text-[#07111F]
shadow-lg
transition-all
duration-300
hover:scale-[1.03]
hover:shadow-2xl
"
>
Save Changes
</button>

</div>

</div>
</div>

)}

</PageContainer>
 );
  }
