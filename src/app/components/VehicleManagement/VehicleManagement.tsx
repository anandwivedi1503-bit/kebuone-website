"use client";

import { useEffect, useState } from "react";

import { startOpsPoll } from "@/lib/opsPoll";
import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import DashboardCard from "../DashboardUI/DashboardCard";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import SectionHeader from "../DashboardUI/SectionHeader";
import ActionButton from "../DashboardUI/ActionButton";
import { CATALOG_RATES, COMPANY_SECURITY_DEPOSIT, MINIMUM_SECURITY_DEPOSIT, RENTAL_PLAN_TIERS, RTO_PLAN } from "@/lib/rentalPlans";
import { useHomeCatalog } from "../HomeCatalog/useHomeCatalog";

function parseCsvRows(source: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '"') {
      if (quoted && source[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      row.push(value);
      value = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(value);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      value = "";
    } else {
      value += character;
    }
  }

  row.push(value);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

export default function VehicleManagement() {
  const { catalog } = useHomeCatalog();

        const [saving, setSaving] = useState(false);
const [importFile, setImportFile] = useState<File | null>(null);
const [importing, setImporting] = useState(false);
const [importSummary, setImportSummary] = useState("");

const [hubs, setHubs] = useState<
  Array<{ hubCode: string; hubName: string; city?: string }>
>([]);
const [fleetStats, setFleetStats] = useState({
  total: 0,
  available: 0,
  online: 0,
  locked: 0,
  rto: 0,
});

useEffect(() => {
  const loadHubs = async () => {
    try {
      const res = await fetch("/api/hubs", { cache: "no-store" });
      const data = await res.json();

      if (data.success) {
        setHubs(data.data || []);
      }
    } catch (error) {
      console.error(error);
    }
  };

  const loadFleetStats = async () => {
    try {
      const res = await fetch("/api/vehicles?limit=1", { cache: "no-store" });
      const data = await res.json();
      const summary = data.summary || {};
      setFleetStats({
        total: Number(summary.total || 0),
        available: Number(summary.available || 0),
        online: Number(summary.online || 0),
        locked: Number(summary.locked || 0),
        rto: Number(summary.rto || 0),
      });
    } catch {
      /* keep last known stats */
    }
  };

  void loadHubs();
  void loadFleetStats();
  return startOpsPoll(loadFleetStats);
}, []);

const [formData, setFormData] = useState({
vehicleId: "",

registrationNumber: "",

registrationType: "Non-RTO",

chassisNumber: "",

vehicleType: "Electric Scooter",

vehicleModel: "",

vehicleColor: "",

controllerNumber: "",

batteryType: "Chargeable",

dailyRate: CATALOG_RATES.Daily,
hourlyRate: CATALOG_RATES.Hourly,
weeklyRate: CATALOG_RATES.Weekly,
monthlyRate: CATALOG_RATES.Monthly,
rentToOwnDailyRate: RTO_PLAN.dailyRate,
rentToOwnMonths: Number(RTO_PLAN.tenureMonths),

securityDeposit: COMPANY_SECURITY_DEPOSIT,

gpsStatus: "OFFLINE",

lockStatus: "Locked",

currentHub: "",

vehicleStatus: "Available",

assignedRider: "",

odometer: 0,

lastServiceDate: "",

insuranceExpiry: "",

fitnessExpiry: "",

pollutionExpiry: "",

remarks: "",

});

const handleSubmit = async (e:any)=>{

e.preventDefault();
if (saving) return;
if (!formData.vehicleId.trim()) {
  alert("Vehicle ID is required.");
  return;
}

if (!formData.registrationNumber.trim()) {
  alert("Registration Number is required.");
  return;
}

if (!formData.vehicleModel.trim()) {
  alert("Vehicle Model is required.");
  return;
}

if (!formData.currentHub.trim()) {
  alert("Current Hub is required.");
  return;
}
   setSaving(true);

try {

const res = await fetch("/api/vehicles", {

method: "POST",

headers: {
"Content-Type": "application/json",
},

body: JSON.stringify({
  ...formData,
  hourlyRate: CATALOG_RATES.Hourly,
  dailyRate: CATALOG_RATES.Daily,
  weeklyRate: CATALOG_RATES.Weekly,
  monthlyRate: CATALOG_RATES.Monthly,
  rentToOwnDailyRate: RTO_PLAN.dailyRate,
  securityDeposit: formData.securityDeposit || COMPANY_SECURITY_DEPOSIT,
}),

});

const data = await res.json();

if (!data.success) {

alert(data.errors?.join("\n") || "Unable to add vehicle.");

return;

}

 alert("Vehicle Added Successfully");

 setFormData({

vehicleId:"",

registrationNumber:"",

registrationType:"Non-RTO",

chassisNumber:"",

vehicleType:"Electric Scooter",

vehicleModel:"",

vehicleColor:"",

controllerNumber:"",

batteryType:"Chargeable",

dailyRate: CATALOG_RATES.Daily,

hourlyRate: CATALOG_RATES.Hourly,

weeklyRate: CATALOG_RATES.Weekly,

monthlyRate: CATALOG_RATES.Monthly,

rentToOwnDailyRate: RTO_PLAN.dailyRate,

rentToOwnMonths:Number(RTO_PLAN.tenureMonths),

securityDeposit: COMPANY_SECURITY_DEPOSIT,

gpsStatus:"OFFLINE",

lockStatus:"Locked",

currentHub:"",

vehicleStatus:"Available",

assignedRider:"",

odometer:0,

lastServiceDate:"",

insuranceExpiry:"",

fitnessExpiry:"",

pollutionExpiry:"",

remarks:"",

});

}
catch (error) {

console.error(error);

alert("Something went wrong while adding the vehicle.");

}
finally {

setSaving(false);

}

};

const handleCsvImport = async () => {
  if (!importFile) {
    setImportSummary("Choose the prepared supplier CSV first.");
    return;
  }
  if (!formData.currentHub.trim()) {
    setImportSummary("Choose the active yard in Current Hub before importing.");
    return;
  }

  setImporting(true);
  setImportSummary("");
  try {
    const rows = parseCsvRows((await importFile.text()).replace(/^\uFEFF/, ""));
    const headers = rows[0]?.map((header) => header.trim()) || [];
    const required = ["FleetId", "RegistrationReference", "RegistrationType", "VehicleType", "Model", "Color", "ChassisNumber", "ControllerNumber"];
    const missing = required.filter((header) => !headers.includes(header));
    if (missing.length) {
      setImportSummary(`CSV is missing required columns: ${missing.join(", ")}.`);
      return;
    }
    const records = rows.slice(1);
    if (!records.length || records.length > 50) {
      setImportSummary("The CSV must contain between 1 and 50 vehicle rows.");
      return;
    }

    const column = (record: string[], name: string) => record[headers.indexOf(name)]?.trim() || "";
    let created = 0;
    const failed: string[] = [];
    for (const [index, record] of records.entries()) {
      const vehicleId = column(record, "FleetId");
      const chassisNumber = column(record, "ChassisNumber");
      const response = await fetch("/api/vehicles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vehicleId,
          registrationNumber: column(record, "RegistrationReference"),
          registrationType: column(record, "RegistrationType"),
          chassisNumber,
          controllerNumber: column(record, "ControllerNumber"),
          vehicleType: column(record, "VehicleType"),
          vehicleModel: column(record, "Model"),
          color: column(record, "Color"),
          batteryType: "Swappable",
          currentHub: formData.currentHub,
          vehicleStatus: formData.vehicleStatus,
          remarks: `Supplier inventory import; yard readiness set to ${formData.vehicleStatus}.`,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.success) {
        created += 1;
      } else {
        failed.push(`row ${index + 2} (${vehicleId || chassisNumber || "missing ID"}): ${result.errors?.join(" ") || result.message || "request failed"}`);
      }
    }

    setImportSummary(
      failed.length
        ? `Created ${created} of ${records.length}. Failed: ${failed.join("; ")}`
        : `Created ${created} vehicles as ${formData.vehicleStatus}. Battery and GPS will show as unavailable until their providers send live readings.`
    );
  } catch (error) {
    console.error("Vehicle CSV import failed:", error);
    setImportSummary("Could not read this CSV. Choose the prepared EVUDDY inventory file and retry.");
  } finally {
    setImporting(false);
  }
};

return(

<PageContainer>

<DashboardHeader

title="Vehicle Management"

subtitle="Register, configure and manage every vehicle across the EVUDDY mobility platform."

/>

<KPIGrid>

<KPICard

title="Vehicles"

value={String(fleetStats.total)}

subtitle={`${fleetStats.available} available`}

icon="🚲"

color="pink"

/>

<KPICard

title="Registration"

value={String(fleetStats.rto)}

subtitle="RTO vehicles in fleet"

icon="📄"

color="blue"

/>

<KPICard

title="GPS online"

value={String(fleetStats.online)}

subtitle="IoT connected"

icon="📡"

color="purple"

/>

<KPICard

title="Locked"

value={String(fleetStats.locked)}

subtitle="Smart lock"

icon="🔒"

color="green"

/>

</KPIGrid>

<SectionHeader

title="Vehicle Registration"

subtitle="Complete all required information before adding a new vehicle."

/>

<DashboardCard

title="Vehicle Registration Form"

subtitle="Every field is directly connected to your MongoDB architecture."

>

<form

onSubmit={handleSubmit}

className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-2"
>

<div className="lg:col-span-2">
<SectionHeader
  title="Vehicle identity & hub"
  subtitle="Add the legal identity and starting hub before configuring operations."
/>
</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Vehicle ID
</label>

<input
type="text"
value={formData.vehicleId}
onChange={(e)=>
setFormData({
...formData,
vehicleId:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Registration Number
</label>

<input
type="text"
value={formData.registrationNumber}
onChange={(e)=>
setFormData({
...formData,
registrationNumber:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Registration Type
</label>

<select
value={formData.registrationType}
onChange={(e)=>
setFormData({
...formData,
registrationType:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-white
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
"
>

<option>RTO</option>

<option>Non-RTO</option>

</select>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Chassis Number
</label>

<input
type="text"
value={formData.chassisNumber}
onChange={(e)=>
setFormData({
...formData,
chassisNumber:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Vehicle Model
</label>

<input
type="text"
value={formData.vehicleModel}
onChange={(e)=>
setFormData({
...formData,
vehicleModel:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Vehicle Color
</label>

<input
type="text"
value={formData.vehicleColor}
onChange={(e) =>
setFormData({
...formData,
vehicleColor: e.target.value,
})
}
placeholder="For example, Yellow + Teal"
className="w-full h-14 rounded-2xl border border-pink-100 bg-pink-50/40 px-5 focus:outline-none focus:ring-2 focus:ring-pink-200 focus:border-[#FF165E] transition"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Controller Number
</label>

<input
type="text"
value={formData.controllerNumber}
onChange={(e) =>
setFormData({
...formData,
controllerNumber: e.target.value,
})
}
placeholder="Optional"
className="w-full h-14 rounded-2xl border border-pink-100 bg-pink-50/40 px-5 focus:outline-none focus:ring-2 focus:ring-pink-200 focus:border-[#FF165E] transition"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Current Hub
</label>

<select
  value={formData.currentHub}
  onChange={(e) =>
    setFormData({
      ...formData,
      currentHub: e.target.value,
    })
  }
  className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-white
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
>
  <option value="">Select hub</option>
  {hubs.map((hub) => (
    <option key={hub.hubCode} value={hub.hubCode}>
      {hub.hubName} ({hub.hubCode}) - {hub.city}
    </option>
  ))}
</select>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Vehicle Type
</label>

<select
value={formData.vehicleType}
onChange={(e)=>
setFormData({
...formData,
vehicleType:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-white
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
"
>

<option>Electric Scooter</option>

<option>Electric Bike</option>

<option>Delivery Bike</option>

</select>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Battery Type
</label>

<select
value={formData.batteryType}
onChange={(e)=>
setFormData({
...formData,
batteryType:e.target.value,
 })
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-white
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
"
>

<option>Chargeable</option>

<option>Swappable</option>

</select>

</div>

<div className="lg:col-span-2">
<SectionHeader
  title="Plans & fare settings"
  subtitle="Shared catalogue rates below are the same values used by website checkout, app checkout and booking records."
/>
</div>

<div className="lg:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
  <div className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 to-white p-4">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-bold text-slate-900">Hourly</h3>
      <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-800">GST included</span>
    </div>
    <p className="mt-3 text-2xl font-black text-slate-900">₹{catalog.rates.hourly}<span className="text-sm font-semibold text-slate-500"> / hour</span></p>
  </div>
  {catalog.rentalPlans.map((plan, index) => (
    <div key={plan.id} className={`rounded-2xl border p-4 ${[
      "border-emerald-100 bg-gradient-to-br from-emerald-50 to-white",
      "border-cyan-100 bg-gradient-to-br from-cyan-50 to-white",
      "border-violet-100 bg-gradient-to-br from-violet-50 to-white",
      "border-amber-100 bg-gradient-to-br from-amber-50 to-white",
    ][index]}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-slate-900">{plan.name}</h3>
        <span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-bold text-slate-600">GST included</span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <p><span className="block text-xs text-slate-500">Daily</span><b>₹{plan.rates.Daily}</b></p>
        <p><span className="block text-xs text-slate-500">Weekly</span><b>₹{plan.rates.Weekly}</b></p>
        <p><span className="block text-xs text-slate-500">Monthly</span><b>₹{plan.rates.Monthly}</b></p>
      </div>
      <p className="mt-3 text-xs font-medium text-slate-600">{plan.batterySwapLabel} · {plan.serviceLabel}</p>
    </div>
  ))}
  <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-100 to-white p-4">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-bold text-slate-900">Rent to Own</h3>
      <span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-bold text-slate-600">GST included</span>
    </div>
    <p className="mt-3 text-2xl font-black text-slate-900">₹{RTO_PLAN.dailyRate}<span className="text-sm font-semibold text-slate-500"> / day</span></p>
    <p className="mt-2 text-xs font-medium text-slate-600">{RTO_PLAN.tenureMonths}-month term · refundable deposit</p>
  </div>
</div>

<div className="hidden">

<label className="block mb-3 font-bold text-[#0A1134]">
Daily Rate (₹)
</label>

<input
type="number"
value={CATALOG_RATES.Daily}
disabled
readOnly
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div className="hidden">

<label className="block mb-3 font-bold text-[#0A1134]">
Weekly Rate (₹)
</label>

<input
type="number"
value={CATALOG_RATES.Weekly}
disabled
readOnly
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div className="hidden">

<label className="block mb-3 font-bold text-[#0A1134]">
Monthly Rate (₹)
</label>

<input
type="number"
value={CATALOG_RATES.Monthly}
disabled
readOnly
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div className="hidden">

<label className="block mb-3 font-bold text-[#0A1134]">
Hourly Rate (₹)
</label>

<input
type="number"
value={CATALOG_RATES.Hourly}
disabled
readOnly
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div className="hidden">

<label className="block mb-3 font-bold text-[#0A1134]">
Rent to Own Daily (₹)
</label>

<input
type="number"
value={RTO_PLAN.dailyRate}
disabled
readOnly
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>
<p className="mt-2 text-xs text-slate-500">
  Locked company rate: ₹{RTO_PLAN.dailyRate}/day GST included. Booking always uses this fare.
</p>

</div>

<div className="hidden">

<label className="block mb-3 font-bold text-[#0A1134]">
Rent to Own Months
</label>

<input
type="number"
value={formData.rentToOwnMonths}
onChange={(e)=>
setFormData({
...formData,
rentToOwnMonths: Math.max(1, Number(e.target.value)),
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Security Deposit
</label>

<input
type="number"
min={MINIMUM_SECURITY_DEPOSIT}
step="0.01"
value={formData.securityDeposit}
onChange={(e)=>
setFormData({
...formData,
securityDeposit:Number(e.target.value),
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
"
/>
<p className="mt-2 text-xs text-slate-500">
Minimum ₹1,500; the chosen deposit is shown to the rider before payment.
</p>

</div>

<div className="lg:col-span-2">
<SectionHeader
title="Vehicle Status & IoT"
subtitle="Yard readiness controls booking availability. Missing battery or GPS telemetry does not hide an otherwise ready scooter."
/>
</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
GPS Status
</label>

<div className="flex min-h-14 items-center rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-600">Waiting for first authenticated device ping</div><p className="mt-2 text-xs text-slate-500">A form entry cannot mark a scooter online.</p>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Lock Status
</label>

<div className="flex min-h-14 items-center rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-600">Locked at registration</div>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Vehicle Status
</label>

<select
  value={formData.vehicleStatus}
  onChange={(e) => setFormData({ ...formData, vehicleStatus: e.target.value })}
  className="h-14 w-full rounded-2xl border border-pink-100 bg-white px-4 font-semibold text-slate-800 focus:border-[#FF165E] focus:outline-none focus:ring-2 focus:ring-pink-200"
>
  <option value="Available">Available · show on rider booking</option>
  <option value="Maintenance">Maintenance · hide from booking</option>
</select>
<p className="mt-2 text-xs text-slate-500">Choose Available after the yard has checked the scooter is physically ready. Battery Smart and Nexular readings can arrive later.</p>

</div>



<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Odometer (KM)
</label>

<input
type="number"
value={formData.odometer}
onChange={(e)=>
setFormData({
...formData,
odometer: Math.max(
0,
Number(e.target.value)
),
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-pink-50/40
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div className="lg:col-span-2">
<SectionHeader
title="Documents & Service Information"
subtitle="Keep legal and maintenance records up to date."
/>
</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Last Service Date
</label>

<input
type="date"
value={formData.lastServiceDate}
onChange={(e)=>
setFormData({
...formData,
lastServiceDate:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-white
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Insurance Expiry
</label>

<input
type="date"
value={formData.insuranceExpiry}
onChange={(e)=>
setFormData({
...formData,
insuranceExpiry:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-white
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Fitness Expiry
</label>

<input
type="date"
value={formData.fitnessExpiry}
onChange={(e)=>
setFormData({
...formData,
fitnessExpiry:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-white
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Pollution Expiry
</label>

<input
type="date"
value={formData.pollutionExpiry}
onChange={(e)=>
setFormData({
...formData,
pollutionExpiry:e.target.value,
})
}
className="
w-full
h-14
rounded-2xl
border
border-pink-100
bg-white
px-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
"
/>

</div>

<div className="lg:col-span-2">

<label className="block mb-3 font-bold text-[#0A1134]">
Remarks
</label>

<textarea
rows={5}
value={formData.remarks}
onChange={(e)=>
setFormData({
...formData,
remarks:e.target.value,
})
}
className="
w-full
rounded-2xl
border
border-pink-100
bg-pink-50/30
p-5
focus:outline-none
focus:ring-2
focus:ring-pink-200
focus:border-[#FF165E]
transition
resize-none
"
/>

</div>

<div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-slate-50 p-5">
  <h3 className="font-bold text-[#0A1134]">Import supplier vehicle CSV</h3>
  <p className="mt-2 text-sm text-slate-600">Select the active yard above. Imported scooters start in Maintenance and stay hidden from riders until they pass inspection and report fresh battery telemetry.</p>
  <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
    <input type="file" accept=".csv,text/csv" onChange={(event) => { setImportFile(event.target.files?.[0] || null); setImportSummary(""); }} className="block w-full text-sm" />
    <button type="button" onClick={() => void handleCsvImport()} disabled={importing || saving} className="min-h-12 shrink-0 rounded-xl bg-[#0A1134] px-5 font-bold text-white disabled:opacity-60">
      {importing ? "Importing vehicles…" : "Import CSV"}
    </button>
  </div>
  {importSummary ? <p role="status" className="mt-3 break-words text-sm font-medium text-slate-700">{importSummary}</p> : null}
</div>

<div className="lg:col-span-2 pt-6">

<ActionButton
type="submit"
disabled={saving}
>
{saving ? "Adding Vehicle..." : "Add Vehicle"}
</ActionButton>

</div>

</form>

</DashboardCard>

</PageContainer>

);

}
