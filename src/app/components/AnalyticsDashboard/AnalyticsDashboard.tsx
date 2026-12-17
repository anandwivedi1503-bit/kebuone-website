"use client";

import { useEffect, useRef, useState } from "react";
import { startOpsPoll } from "@/lib/opsPoll";

import {
  Users,
  Bike,
  MapPinned,
  ClipboardList,
  Activity,
  IndianRupee,
  BatteryCharging,
  Wrench,
  CreditCard,
  UserCheck,
  XCircle,
} from "lucide-react";

import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import DashboardCard from "../DashboardUI/DashboardCard";
import SectionHeader from "../DashboardUI/SectionHeader";

export default function AnalyticsDashboard(){

const [analytics, setAnalytics] = useState<any>(null);
const [lastUpdated, setLastUpdated] = useState("");
const [period, setPeriod] = useState("all");

const [loading, setLoading] = useState(true);
const [error, setError] = useState("");
const hasAnalyticsRef = useRef(false);

useEffect(() => {
  const loadAnalytics = async () => {
  try {
    if (!hasAnalyticsRef.current) setLoading(true);
    setError("");

    const res = await fetch(`/api/analytics?period=${period}`, {
  cache: "no-store",
});

    const data = await res.json();

    if (!data.success) {
      setError("Unable to load analytics.");
      return;
    }

    setAnalytics(data.data);
    hasAnalyticsRef.current = true;

    setLastUpdated(
      new Date().toLocaleTimeString()
    );

  } catch {

    setError("Unable to load analytics.");

  } finally {

    setLoading(false);

  }
};

  loadAnalytics();

  return startOpsPoll(loadAnalytics);

}, [period]);



return(

<PageContainer>

  {loading && (
  <div className="mb-6 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-blue-700">
    Loading latest analytics...
  </div>
)}

{error && (
  <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">
    {error}
  </div>
)}

<DashboardHeader

title="Business Intelligence"

subtitle="Live Mongo — same riders, bookings, refunds and wallets as the other desks. A zero means no records in that period, not a placeholder."

/>

<div className="mb-8 flex items-center justify-end gap-3">

<span className="h-2.5 w-2.5 rounded-full bg-green-500 animate-pulse"></span>

<p className="text-sm font-medium text-slate-500">

Live • Updated

{" "}

{loading ? "just now..." : lastUpdated || "--"}

</p>

</div>

<KPIGrid>

<KPICard
title="Riders"
value={analytics?.totalRiders || 0}
subtitle="Registered"
icon={<Users size={26} />}
color="pink"
/>

<KPICard
title="Vehicles"
value={analytics?.totalVehicles || 0}
subtitle="Fleet"
icon={<Bike size={26} />}
color="green"
/>

<KPICard
title="Hubs"
value={analytics?.totalHubs || 0}
subtitle="Locations"
icon={<MapPinned size={26} />}
color="blue"
/>

<KPICard
title="Bookings"
value={analytics?.totalBookings || 0}
subtitle="Total"
icon={<ClipboardList size={26} />}
color="yellow"
/>

<KPICard
title="Active"
value={analytics?.activeRides || 0}
subtitle="Current Rides"
icon={<Activity size={26} />}
color="purple"
/>

<KPICard
title="Revenue"
value={`₹${Number(
analytics?.totalRevenue || 0
).toLocaleString("en-IN")}`}
subtitle="Collected"
icon={<IndianRupee size={26} />}
color="red"
/>

<KPICard
title="Wallets"
value={analytics?.walletCount || 0}
subtitle="Rider wallets"
icon={<CreditCard size={26} />}
color="green"
/>

<KPICard
title="Refunds pending"
value={analytics?.pendingRefunds || 0}
subtitle={`${analytics?.refundedCount || 0} already paid`}
icon={<IndianRupee size={26} />}
color="yellow"
/>

</KPIGrid>

<SectionHeader

title="Business Analytics"

subtitle="Overall operational performance."

/>

<div className="mb-6 flex justify-end">
  <select
    value={period}
    onChange={(e) => setPeriod(e.target.value)}
    className="rounded-xl border border-gray-200 px-4 py-3"
  >
    <option value="all">All Time</option>
    <option value="today">Today</option>
    <option value="week">Last 7 Days</option>
    <option value="month">This Month</option>
    <option value="year">This Year</option>
  </select>
</div>

<DashboardCard

title="Analytics Overview"

subtitle="Key Performance Metrics"

>

  <div className="grid md:grid-cols-2 gap-8">

<div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">

<p className="text-sm font-semibold text-slate-500">
Completed Rides
</p>

<h3 className="mt-3 text-3xl font-semibold tracking-tight text-[#0A1134]">
{analytics?.completedRides || 0}
</h3>

<p className="mt-3 text-sm text-slate-500">
Successfully completed trips across the EVUDDY network.
</p>

</div>

<div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">

<p className="text-sm font-semibold text-slate-500">
Successful Transactions
</p>

<h3 className="mt-3 text-3xl font-semibold tracking-tight text-[#0A1134]">
{analytics?.totalTransactions || 0}
</h3>

<p className="mt-3 text-sm text-slate-500">
Processed payments recorded in the system.
</p>

</div>

<div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">

<p className="text-sm font-semibold text-slate-500">
Fleet Utilization
</p>

<h3 className="mt-3 text-3xl font-semibold tracking-tight text-[#0A1134]">

{analytics?.fleetUtilization || 0}%

</h3>

<p className="mt-3 text-sm text-slate-500">
Percentage of fleet currently being utilized.
</p>

</div>

<div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">

<p className="text-sm font-semibold text-slate-500">
Average Revenue / Booking
</p>

<h3 className="mt-3 text-3xl font-semibold tracking-tight text-[#0A1134]">

₹{
Number(
analytics?.averageRevenue || 0
).toLocaleString("en-IN")
}

</h3>

<p className="mt-3 text-sm text-slate-500">
Average earning generated per booking.
</p>

</div>

</div>

</DashboardCard>

<SectionHeader
  title="Operational Insights"
  subtitle="Live operational statistics"
/>

<div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">

  <KPICard
    title="Available Vehicles"
    value={analytics?.availableVehicles || 0}
    subtitle="Ready for booking"
    icon={<Bike size={24} />}
    color="green"
  />

  <KPICard
    title="Vehicles In Ride"
    value={analytics?.inRideVehicles || 0}
    subtitle="Currently active"
    icon={<Activity size={24} />}
    color="blue"
  />

  <KPICard
    title="Maintenance"
    value={analytics?.maintenanceVehicles || 0}
    subtitle="Under service"
    icon={<Wrench size={24} />}
    color="yellow"
  />

  <KPICard
    title="Low Battery"
    value={analytics?.lowBatteryVehicles || 0}
    subtitle="Needs charging"
    icon={<BatteryCharging size={24} />}
    color="red"
  />

  <KPICard
    title="Published ratings"
    value={analytics?.publishedReviews || 0}
    subtitle={
      analytics?.averageRiderStars
        ? `${analytics.averageRiderStars} / 5 average`
        : "No published reviews"
    }
    icon={<UserCheck size={24} />}
    color="yellow"
  />

  <KPICard
    title="Active Riders"
    value={analytics?.activeRiders || 0}
    subtitle="Currently riding"
    icon={<UserCheck size={24} />}
    color="purple"
  />

  <KPICard
    title="Cancelled Bookings"
    value={analytics?.cancelledBookings || 0}
    subtitle="Current period"
    icon={<XCircle size={24} />}
    color="pink"
  />

  <KPICard
    title="Payment Success"
    value={`${analytics?.paymentSuccessRate || 0}%`}
    subtitle="Gateway success"
    icon={<CreditCard size={24} />}
    color="green"
  />

</div>

<SectionHeader
title="Monthly Analytics"
subtitle="Current calendar year from live transactions and bookings"
/>

<div className="grid grid-cols-1 gap-6 lg:grid-cols-2">

<DashboardCard
title="Monthly Revenue"
subtitle="Current Year"
>

<div className="space-y-4">

{[
"Jan",
"Feb",
"Mar",
"Apr",
"May",
"Jun",
"Jul",
"Aug",
"Sep",
"Oct",
"Nov",
"Dec",
].map((month,index)=>(

<div
key={month}
>

<div className="flex justify-between text-sm mb-1">

<span>{month}</span>

<span>

₹{Number(
analytics?.monthlyRevenue?.[index] || 0
).toLocaleString("en-IN")}

</span>

</div>

<div className="h-3 rounded-full bg-pink-100">

<div

style={{
  width: `${
    Math.max(...(analytics?.monthlyRevenue || [1])) === 0
      ? 0
      : (
          ((analytics?.monthlyRevenue?.[index] || 0) /
            Math.max(...(analytics?.monthlyRevenue || [1]))) *
          100
        )
  }%`,
}}

className="h-3 rounded-full bg-pink-500"

/>

</div>

</div>

))}

</div>

</DashboardCard>

<DashboardCard

title="Monthly Bookings"

subtitle="Current Year"

>

<div className="space-y-4">

{[
"Jan",
"Feb",
"Mar",
"Apr",
"May",
"Jun",
"Jul",
"Aug",
"Sep",
"Oct",
"Nov",
"Dec",
].map((month,index)=>(

<div
key={month}
>

<div className="flex justify-between text-sm mb-1">

<span>{month}</span>

<span>

{Number(
  analytics?.monthlyBookings?.[index] || 0
).toLocaleString("en-IN")}

</span>

</div>

<div className="h-3 rounded-full bg-blue-100">

<div

style={{
  width: `${
    Math.max(...(analytics?.monthlyBookings || [1])) === 0
      ? 0
      : (
          ((analytics?.monthlyBookings?.[index] || 0) /
            Math.max(...(analytics?.monthlyBookings || [1]))) *
          100
        )
  }%`,
}}

className="h-3 rounded-full bg-blue-500"

/>

</div>

</div>

))}

</div>

</DashboardCard>

</div>

<SectionHeader
title="Business Insights"
subtitle="Top performing resources"
/>

{analytics &&
analytics.topHubs?.length===0 &&

analytics.topVehicleModels?.length===0 &&

analytics.paymentDistribution?.length===0 && (

<div className="mb-6 rounded-2xl border border-gray-200 bg-gray-50 p-8 text-center text-gray-500">

No analytics available yet.

</div>

)}

<div className="grid gap-6 lg:grid-cols-3">

<DashboardCard
title="Top Hubs"
subtitle="Most bookings"
>

<div className="space-y-4">

{analytics?.topHubs?.length ? (

analytics.topHubs.map((item:any)=>(

<div
key={item[0]}
className="flex justify-between"
>

<span>{item[0]}</span>

<b>{item[1]}</b>

</div>

))

) : (

<p className="text-center text-gray-500">
No hub data available.
</p>

)}

</div>

</DashboardCard>

<DashboardCard
title="Vehicle Models"
subtitle="Most booked"
>

<div className="space-y-4">

{analytics?.topVehicleModels?.length ? (

analytics.topVehicleModels.map((item:any)=>(

<div
key={item[0]}
className="flex justify-between"
>

<span>{item[0]}</span>

<b>{item[1]}</b>

</div>

))

) : (

<p className="text-center text-gray-500">
No vehicle statistics available.
</p>

)}

</div>

</DashboardCard>

<DashboardCard
title="Payment Methods"
subtitle="Distribution"
>

<div className="space-y-4">

{analytics?.paymentDistribution?.length ? (

analytics.paymentDistribution.map((item:any)=>(

<div
key={item[0]}
className="flex justify-between"
>

<span>{item[0]}</span>

<b>{item[1]}</b>

</div>

))

) : (

<p className="text-center text-gray-500">
No payment data available.
</p>

)}

</div>

</DashboardCard>

</div>


</PageContainer>
);
}
