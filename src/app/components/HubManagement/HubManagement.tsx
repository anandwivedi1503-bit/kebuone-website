"use client";

import { useEffect, useState } from "react";

import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import DashboardCard from "../DashboardUI/DashboardCard";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import SectionHeader from "../DashboardUI/SectionHeader";
import ActionButton from "../DashboardUI/ActionButton";

type HubManagementProps = {
  canOpenYardDesk?: boolean;
  onOpenYardDesk?: () => void;
};

export default function HubManagement({
  canOpenYardDesk = false,
  onOpenYardDesk,
}: HubManagementProps) {

const [saving, setSaving] = useState(false);

const [cities, setCities] = useState<Array<{ cityName: string }>>([]);
const [hubs, setHubs] = useState<Array<{ status?: string; capacity?: number }>>([]);

useEffect(() => {
  const load = async () => {
    try {
      const [cityRes, hubRes] = await Promise.all([
        fetch("/api/cities", { cache: "no-store" }),
        fetch("/api/hubs", { cache: "no-store" }),
      ]);
      const cityData = await cityRes.json();
      const hubData = await hubRes.json();
      if (cityData.success) setCities(cityData.data || []);
      if (hubData.success) setHubs(hubData.data || []);
    } catch (error) {
      console.error(error);
    }
  };

  void load();
}, []);

const [formData,setFormData]=useState({

hubName:"",

hubCode:"",

hubLocation:"",

city:"",

latitude:0,

longitude:0,

geofenceRadius:20,

capacity:0,

availableBikes:0,

readyBatteries:0,

status:"Active",

});

const handleSubmit=async(e:any)=>{

e.preventDefault();

if (!formData.hubName.trim()) {
  alert("Hub Name is required.");
  return;
}

if (!formData.hubCode.trim()) {
  alert("Hub Code is required.");
  return;
}

if (!formData.city.trim()) {
  alert("City is required.");
  return;
}

if (!formData.hubLocation.trim()) {
  alert("Hub Location is required.");
  return;
}

setSaving(true);

const res=await fetch("/api/hubs",{

method:"POST",

headers:{
"Content-Type":"application/json",
},

body:JSON.stringify({
  hubName: formData.hubName,
  hubCode: formData.hubCode,
  hubLocation: formData.hubLocation,
  city: formData.city,
  latitude: formData.latitude,
  longitude: formData.longitude,
  geofenceRadius: formData.geofenceRadius,
  capacity: formData.capacity,
  status: formData.status,
}),

});

const data=await res.json();

if (!data.success) {

setSaving(false);

alert("Unable to add hub.");

return;

}

alert("Hub Added Successfully");

setFormData({

hubName:"",

hubCode:"",

hubLocation:"",

city:"",

latitude:0,

longitude:0,

geofenceRadius:20,

capacity:0,

availableBikes:0,

readyBatteries:0,

status:"Active",

});

setSaving(false);



};

return(

<PageContainer>

<DashboardHeader

title="Hub Management"

subtitle="Register and configure operational hubs across the EVUDDY network."

/>

<div className="mb-5 flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
  <div>
    <p className="font-bold text-emerald-950">Pickup and return OTPs are in Hub Dashboard</p>
    <p className="mt-1 text-sm text-emerald-800">
      Hub Management is for hub setup. Open the yard desk to view vehicles, prepare pickup OTPs, and verify ride returns.
    </p>
  </div>
  {canOpenYardDesk ? (
    <button
      type="button"
      onClick={onOpenYardDesk}
      className="min-h-11 shrink-0 rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white hover:bg-emerald-800"
    >
      Open Hub Dashboard
    </button>
  ) : (
    <span className="text-sm font-semibold text-emerald-900">Ask the super admin to grant Hub Dashboard access.</span>
  )}
</div>

<KPIGrid>

<KPICard
title="Hubs"
value={hubs.length}
subtitle="Registered"
icon="🏢"
color="green"
/>

<KPICard
title="Active"
value={hubs.filter((hub) => hub.status === "Active").length}
subtitle="Operational"
icon="📍"
color="blue"
/>

<KPICard
title="Cities"
value={cities.length}
subtitle="Coverage"
icon="🅿️"
color="yellow"
/>

<KPICard
title="Capacity"
value={hubs.reduce((sum, hub) => sum + Number(hub.capacity || 0), 0)}
subtitle="Parking slots"
icon="🔋"
color="pink"
/>

</KPIGrid>

<SectionHeader

title="Hub Registration"

subtitle="Fill all required hub information."

/>

<DashboardCard

title="Hub Information"

subtitle="Connected directly with MongoDB"

>

<form

onSubmit={handleSubmit}

className="grid grid-cols-1 lg:grid-cols-2 gap-8"
>
  <div>

<label className="block mb-3 font-bold text-[#0A1134]">
Hub Name
</label>

<input
type="text"
value={formData.hubName}
onChange={(e)=>
setFormData({
...formData,
hubName:e.target.value,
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
Hub Code
</label>

<input
type="text"
value={formData.hubCode}
onChange={(e)=>
setFormData({
...formData,
hubCode:e.target.value,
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
Hub Location
</label>

<input
type="text"
value={formData.hubLocation}
onChange={(e)=>
setFormData({
...formData,
hubLocation:e.target.value,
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
City
</label>

<select
  value={formData.city}
  onChange={(e) =>
    setFormData({
      ...formData,
      city: e.target.value,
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
  <option value="">Select city</option>
  {cities.map((item) => (
    <option key={item.cityName} value={item.cityName}>
      {item.cityName}
    </option>
  ))}
</select>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Geofence Radius (Meters)
</label>

<input
type="number"
value={formData.geofenceRadius}
onChange={(e)=>
setFormData({
...formData,
geofenceRadius: Math.max(
10,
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

<div className="lg:col-span-2 mt-8">

<SectionHeader
title="Location Information"
subtitle="Configure GPS coordinates for the hub."
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Latitude
</label>

<input
type="number"
value={formData.latitude}
onChange={(e)=>
setFormData({
...formData,
latitude:Number(e.target.value),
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
Longitude
</label>

<input
type="number"
value={formData.longitude}
onChange={(e)=>
setFormData({
...formData,
longitude:Number(e.target.value),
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

<div className="lg:col-span-2 mt-8">

<SectionHeader
title="Hub Capacity & Inventory"
subtitle="Configure operational capacity and battery inventory."
/>

</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Capacity
</label>

<input
type="number"
value={formData.capacity}
onChange={(e)=>
setFormData({
...formData,
capacity: Math.max(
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

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Available scooters (live)
</label>
<p className="flex h-14 items-center rounded-2xl border border-slate-200 bg-slate-50 px-5 text-sm font-semibold text-slate-700">
  Counted from vehicles at this hub — not typed here.
</p>
</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Ready batteries (live)
</label>
<p className="flex h-14 items-center rounded-2xl border border-slate-200 bg-slate-50 px-5 text-sm font-semibold text-slate-700">
  Counted from battery inventory — not typed here.
</p>
</div>

<div>

<label className="block mb-3 font-bold text-[#0A1134]">
Hub Status
</label>

<select
value={formData.status}
onChange={(e)=>
setFormData({
...formData,
status:e.target.value,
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

<option>Active</option>

<option>Inactive</option>

<option>Maintenance</option>

</select>

</div>

<div className="lg:col-span-3 pt-6">

<ActionButton
type="submit"
disabled={saving}
>

{saving ? "Adding Hub..." : "Add Hub"}

</ActionButton>

</div>

</form>

</DashboardCard>

</PageContainer>

);

}
