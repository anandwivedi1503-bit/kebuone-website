"use client";

import { useEffect, useRef, useState } from "react";

import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import DashboardCard from "../DashboardUI/DashboardCard";
import SectionHeader from "../DashboardUI/SectionHeader";
import StatusBadge from "../DashboardUI/StatusBadge";
import DashboardActions from "../DashboardUI/DashboardActions";
import ActionButton from "../DashboardUI/ActionButton";
import VehicleRideOtpCell from "../YardRideDesk/VehicleRideOtpCell";
import OpsMoneyStrip from "../DashboardUI/OpsMoneyStrip";
import YardQueueStrip from "../DashboardUI/YardQueueStrip";

import { startOpsPoll } from "@/lib/opsPoll";
import { formatVehicleStickerCode } from "@/lib/vehicleStickerCode";

function hasFreshBattery(vehicle: any) {
  return Boolean(vehicle.telemetryFresh) &&
    vehicle.batteryPercentage !== null &&
    Number.isFinite(Number(vehicle.batteryPercentage));
}

export default function FleetDashboard() {

const [vehicles, setVehicles] = useState<any[]>([]);
const [bookings, setBookings] = useState<any[]>([]);
const [editingVehicle, setEditingVehicle] = useState<any>(null);
const vehicleCursorRef = useRef("");
const [hasMoreVehicles, setHasMoreVehicles] = useState(false);
const [loadingMoreVehicles, setLoadingMoreVehicles] = useState(false);
const [fleetSummary, setFleetSummary] = useState<any>({});

const [searchTerm, setSearchTerm] = useState("");

const [statusFilter, setStatusFilter] =
useState("All");

const loadFleet = (appendVehicles = false) => {
  if (appendVehicles && (!vehicleCursorRef.current || loadingMoreVehicles)) return;
  if (appendVehicles) setLoadingMoreVehicles(true);
  const params = new URLSearchParams({ limit: "100" });
  if (appendVehicles) params.set("cursor", vehicleCursorRef.current);
  Promise.all([
    fetch(`/api/vehicles?${params.toString()}`, { cache: "no-store" }).then((res) => res.json()),
    fetch("/api/ops/yard-queue", { cache: "no-store" }).then((res) => res.json()),
  ])
    .then(([vehicleData, bookingData]) => {
      if (vehicleData.success) {
        const rows = Array.isArray(vehicleData.data) ? vehicleData.data : [];
        setVehicles((current) => {
          if (appendVehicles) {
            const seen = new Set(current.map((row) => String(row._id)));
            return [...current, ...rows.filter((row: any) => !seen.has(String(row._id)))];
          }
          const seen = new Set(rows.map((row: any) => String(row._id)));
          return [...rows, ...current.filter((row) => !seen.has(String(row._id)))];
        });
        if (vehicleData.summary) setFleetSummary(vehicleData.summary);
        if (appendVehicles || !vehicleCursorRef.current) {
          vehicleCursorRef.current = String(vehicleData.pagination?.nextCursor || "");
        }
        setHasMoreVehicles(Boolean(vehicleData.pagination?.hasMore));
      }
      if (bookingData.success) setBookings(bookingData.liveBookings || []);
    })
    .catch(() => undefined)
    .finally(() => {
      if (appendVehicles) setLoadingMoreVehicles(false);
    });
};

useEffect(() => {
loadFleet();
return startOpsPoll(loadFleet);
}, []);

const totalVehicles = Number(fleetSummary.total ?? vehicles.length);

const availableVehicles = Number(fleetSummary.available ?? vehicles.filter(
(vehicle) =>
vehicle.vehicleStatus === "Available"
).length);

const inRideVehicles = Number(fleetSummary.inRide ?? vehicles.filter(
(vehicle) =>
vehicle.vehicleStatus === "In Ride"
).length);

const maintenanceVehicles = Number(fleetSummary.maintenance ?? vehicles.filter(
(vehicle) =>
vehicle.vehicleStatus === "Maintenance"
).length);

const damagedVehicles = Number(fleetSummary.damaged ?? vehicles.filter(
(vehicle) =>
vehicle.vehicleStatus === "Damaged"
).length);

const lowBatteryVehicles = Number(fleetSummary.lowBattery ?? vehicles.filter(
(vehicle) =>
hasFreshBattery(vehicle) && Number(vehicle.batteryPercentage) < 20
).length);

const filteredVehicles = vehicles.filter(
(vehicle) => {

const query = searchTerm.toLowerCase();

const matchesSearch =
vehicle.stickerCode?.toLowerCase().includes(query) ||
vehicle.vehicleId?.toLowerCase().includes(query) ||
vehicle.registrationNumber?.toLowerCase().includes(query) ||
vehicle.vehicleModel?.toLowerCase().includes(query) ||
vehicle.vehicleColor?.toLowerCase().includes(query) ||
vehicle.controllerNumber?.toLowerCase().includes(query) ||
vehicle.chassisNumber?.toLowerCase().includes(query) ||
vehicle.currentHub?.toLowerCase().includes(query);

const matchesStatus =

statusFilter === "All"

? true

: statusFilter === "Low Battery"

? hasFreshBattery(vehicle) && Number(vehicle.batteryPercentage) < 20

: vehicle.vehicleStatus === statusFilter;

return matchesSearch && matchesStatus;

});

const deleteVehicle = async (id: string) => {

const confirmDelete = confirm(
"Are you sure you want to delete this vehicle?"
);

if (!confirmDelete) return;

const vehicle = vehicles.find((v) => v._id === id);

if (
  vehicle &&
  (
    vehicle.vehicleStatus === "In Ride" ||
    vehicle.vehicleStatus === "Booked" ||
    vehicle.vehicleStatus === "Ready For Pickup"
  )
) {
  alert("This vehicle cannot be deleted because it is currently active.");
  return;
}

const res = await fetch(`/api/vehicles/${id}`,{
method:"DELETE",
});

const data = await res.json();

if(data.success){

setVehicles(

vehicles.filter(
(vehicle)=>vehicle._id!==id
)

);

alert("Vehicle Deleted Successfully");

}

};

return (

<PageContainer>

<DashboardHeader
title="Fleet Dashboard"
subtitle="Same vehicles and booking money as Hub and Booking Management. Yard cash and Razorpay both update the live booking."
/>

<OpsMoneyStrip />
<YardQueueStrip />

<DashboardActions
  filename="fleet-vehicles"
  rows={filteredVehicles.map((vehicle) => ({
    stickerCode: vehicle.stickerCode ? formatVehicleStickerCode(vehicle.stickerCode) : "",
    vehicleId: vehicle.vehicleId,
    chassisNumber: vehicle.chassisNumber,
    hubName: vehicle.hubName,
    status: vehicle.vehicleStatus,
    battery: hasFreshBattery(vehicle) ? vehicle.batteryPercentage : "No live reading",
  }))}
  onRefresh={() => loadFleet()}
/>

<KPIGrid>

<KPICard
title="Total Vehicles"
value={totalVehicles}
subtitle="Fleet Registered"
icon="🚲"
color="pink"
selected={statusFilter === "All"}
onClick={() => setStatusFilter("All")}
/>

<KPICard
title="Available"
value={availableVehicles}
subtitle="Ready for Booking"
icon="✅"
color="green"
selected={statusFilter === "Available"}
onClick={() => setStatusFilter("Available")}
/>

<KPICard
title="In Ride"
value={inRideVehicles}
subtitle="Currently Running"
icon="🛣️"
color="blue"
selected={statusFilter === "In Ride"}
onClick={() => setStatusFilter("In Ride")}
/>

<KPICard
title="Maintenance"
value={maintenanceVehicles}
subtitle="Workshop Queue"
icon="🛠️"
color="yellow"
selected={statusFilter === "Maintenance"}
onClick={() => setStatusFilter("Maintenance")}
/>

<KPICard
title="Damaged"
value={damagedVehicles}
subtitle="Held from booking"
icon="⚠️"
color="red"
selected={statusFilter === "Damaged"}
onClick={() => setStatusFilter("Damaged")}
/>

<KPICard
title="Low Battery"
value={lowBatteryVehicles}
subtitle="Needs Charging"
icon="🔋"
color="red"
selected={statusFilter === "Low Battery"}
onClick={() => setStatusFilter("Low Battery")}
/>

</KPIGrid>

<SectionHeader
title="Vehicle Management"
subtitle="Search, filter, edit and manage every vehicle from one place."
/>

<DashboardCard
title="Fleet Vehicles"
subtitle="Live data coming from MongoDB"
>
  <div className="flex flex-col lg:flex-row gap-4 mb-8">

  <input
    type="text"
    placeholder="Search Vehicle ID or Hub..."
    value={searchTerm}
    onChange={(e) => setSearchTerm(e.target.value)}
    className="
      flex-1
      h-14
      rounded-2xl
      border
      border-pink-100
      bg-pink-50/40
      px-5
      outline-none
      focus:border-[#FF165E]
      focus:ring-2
      focus:ring-pink-200
      transition
    "
  />

  <select
    value={statusFilter}
    onChange={(e) => setStatusFilter(e.target.value)}
    className="
      h-14
      rounded-2xl
      border
      border-pink-100
      bg-white
      px-5
      outline-none
      focus:border-[#FF165E]
      focus:ring-2
      focus:ring-pink-200
    "
  >
    <option value="All">All Status</option>

<option value="Available">Available</option>

<option value="Booked">Booked</option>

<option value="Ready For Pickup">
Ready For Pickup
</option>

<option value="In Ride">In Ride</option>

<option value="Maintenance">Maintenance</option>

<option value="Damaged">Damaged</option>

<option value="Low Battery">Low Battery</option>
  </select>

</div>

<div className="overflow-x-auto rounded-3xl">

  <table className="min-w-full">

    <thead>

      <tr className="border-b border-pink-100 bg-pink-50">

        <th className="text-left px-6 py-5 font-bold text-[#0A1134]">
          Vehicle ID
        </th>

        <th className="text-left px-6 py-5 font-bold text-[#0A1134]">
          Vehicle details
        </th>

        <th className="text-left px-6 py-5 font-bold text-[#0A1134]">
          Battery
        </th>

        <th className="text-left px-6 py-5 font-bold text-[#0A1134]">
          GPS
        </th>

        <th className="text-left px-6 py-5 font-bold text-[#0A1134]">
          Lock
        </th>

        <th className="text-left px-6 py-5 font-bold text-[#0A1134]">
          Current Hub
        </th>

        <th className="text-left px-6 py-5 font-bold text-[#0A1134]">
          Status
        </th>

        <th className="text-left px-6 py-5 font-bold text-[#0A1134]">
          Yard OTP
        </th>

        <th className="text-left px-6 py-5 font-bold text-[#0A1134]">
          Actions
        </th>

      </tr>

    </thead>

    <tbody>

      {filteredVehicles.length === 0 ? (

<tr>

<td
colSpan={9}
className="text-center py-16 text-gray-500"
>

No Vehicles Found

<br />

Register a vehicle to start fleet operations.

</td>

</tr>

) : (

filteredVehicles.map((vehicle) => (

        <tr
          key={vehicle._id}
          className="
            border-b
            border-pink-50
            hover:bg-pink-50/50
            transition
          "
        >

          <td className="px-6 py-5 font-semibold">
            <span className="block text-emerald-800">Sticker {vehicle.stickerCode ? formatVehicleStickerCode(vehicle.stickerCode) : "—"}</span>
            <span className="text-xs text-slate-600">{vehicle.vehicleId}</span>
          </td>

          <td className="px-6 py-5 text-sm">
            <div className="font-semibold text-slate-900">
              {vehicle.vehicleModel || "Electric Scooter"}
              {vehicle.vehicleColor ? ` · ${vehicle.vehicleColor}` : ""}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Chassis: {vehicle.chassisNumber || "—"}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Controller: {vehicle.controllerNumber || "Not supplied"}
            </div>
          </td>

          <td
            className={`px-6 py-5 font-bold ${
              hasFreshBattery(vehicle) && Number(vehicle.batteryPercentage) < 20
                ? "text-red-600"
                : hasFreshBattery(vehicle)
                  ? "text-green-600"
                  : "text-slate-400"
            }`}
          >
            {hasFreshBattery(vehicle) ? `${vehicle.batteryPercentage}%` : "No live reading"}
          </td>

          <td className="px-6 py-5">
            {vehicle.gpsStatus}
          </td>

          <td className="px-6 py-5">
            {vehicle.lockStatus}
          </td>

          <td className="px-6 py-5">
            {vehicle.currentHub}
          </td>

          <td className="px-6 py-5">

           {vehicle.vehicleStatus === "Available" && (
  <StatusBadge status="active" />
)}

{vehicle.vehicleStatus === "Booked" && (
  <StatusBadge status="warning" />
)}

{vehicle.vehicleStatus === "Ready For Pickup" && (
  <StatusBadge status="active" />
)}

{vehicle.vehicleStatus === "In Ride" && (
  <StatusBadge status="active" />
)}

{vehicle.vehicleStatus === "Maintenance" && (
  <StatusBadge status="warning" />
)}

{vehicle.vehicleStatus === "Damaged" && (
  <StatusBadge status="danger" />
)}

{vehicle.vehicleStatus === "Low Battery" && (
  <StatusBadge status="danger" />
)}

          </td>

          <td className="px-6 py-5 align-top">
            <VehicleRideOtpCell
              vehicle={vehicle}
              booking={bookings.find(
                (item) =>
                  Boolean(vehicle.currentBookingId) &&
                  item.bookingId === vehicle.currentBookingId
              )}
              onDone={loadFleet}
            />
          </td>

          <td className="px-6 py-5">

            <div className="flex flex-wrap gap-3">

              <ActionButton
                onClick={() => setEditingVehicle(vehicle)}
              >
                Edit
              </ActionButton>

              <button
                onClick={() => deleteVehicle(vehicle._id)}
                className="
                  px-6
                  py-3
                  rounded-2xl
                  bg-red-500
                  text-white
                  font-semibold
                  hover:bg-red-600
                  transition
                "
              >
                Delete
              </button>

            </div>

          </td>

        </tr>

            ))

)}

    </tbody>

  </table>

</div>

</DashboardCard>

{hasMoreVehicles ? (
  <div className="mt-5 flex justify-center">
    <button
      type="button"
      disabled={loadingMoreVehicles}
      onClick={() => loadFleet(true)}
      className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 disabled:opacity-60"
    >
      {loadingMoreVehicles ? "Loading…" : "Load older fleet records"}
    </button>
  </div>
) : null}

{editingVehicle && (

<div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">

<div className="w-full max-w-2xl rounded-[32px] bg-white shadow-2xl border border-pink-100 overflow-hidden">

<div className="px-8 py-6 bg-gradient-to-r from-[#D6006E] via-[#FF165E] to-[#FF5556]">

<h2 className="text-2xl sm:text-3xl font-black text-white">
Edit Vehicle
</h2>

<p className="text-pink-100 mt-2">
Update vehicle information
</p>

</div>

<div className="p-5 sm:p-8 space-y-6">

<div>

<label className="block text-sm font-semibold text-gray-600 mb-2">
Vehicle ID
</label>

<input
type="text"
disabled
value={editingVehicle.vehicleId}
onChange={(e)=>
setEditingVehicle({
...editingVehicle,
vehicleId:e.target.value,
})
}
className="w-full h-14 rounded-2xl border border-pink-100 px-5 focus:outline-none focus:border-[#FF165E]"
/>

</div>

<div>

<label className="block text-sm font-semibold text-gray-600 mb-2">
Vehicle Model
</label>

<input
type="text"
value={editingVehicle.vehicleModel}
onChange={(e)=>
setEditingVehicle({
...editingVehicle,
vehicleModel:e.target.value,
})
}
className="w-full h-14 rounded-2xl border border-pink-100 px-5 focus:outline-none focus:border-[#FF165E]"
/>

</div>

<div>

<label className="block text-sm font-semibold text-gray-600 mb-2">
Vehicle Status
</label>

<select
value={editingVehicle.vehicleStatus}
onChange={(e)=>
setEditingVehicle({
...editingVehicle,
vehicleStatus:e.target.value,
})
}
className="w-full h-14 rounded-2xl border border-pink-100 px-5 focus:outline-none focus:border-[#FF165E]"
>

 <option>Available</option>

<option>Booked</option>

<option>Ready For Pickup</option>

<option>In Ride</option>

<option>Maintenance</option>

<option>Damaged</option>

<option>Low Battery</option>

</select>

</div>

<div className="flex flex-col sm:flex-row gap-4 pt-4">

  <ActionButton
onClick={async()=>{
  if (!editingVehicle.vehicleId?.trim()) {
  alert("Vehicle ID is required.");
  return;
}

if (!editingVehicle.vehicleModel?.trim()) {
  alert("Vehicle Model is required.");
  return;
}

const res = await fetch(
`/api/vehicles/${editingVehicle._id}`,
{
method:"PATCH",
headers:{
"Content-Type":"application/json",
},
body:JSON.stringify(editingVehicle),
}
);

const data = await res.json();

if (!data.success) {

alert(
data.errors?.join("\n") ||
"Unable to update vehicle."
);

return;

}

setEditingVehicle(null);

const refreshed = await fetch("/api/vehicles");
const refreshedData = await refreshed.json();

setVehicles(refreshedData.data || []);
alert("Vehicle updated successfully.");

}}
>
Save Changes
</ActionButton>

<button
onClick={()=>setEditingVehicle(null)}
className="
flex-1
h-14
rounded-2xl
border
border-gray-300
font-semibold
hover:bg-gray-100
transition
"
>
Cancel
</button>

</div>

</div>

</div>

</div>

)}

</PageContainer>

);

}
