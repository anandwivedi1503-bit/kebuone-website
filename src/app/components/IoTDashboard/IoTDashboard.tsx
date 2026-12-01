"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { startOpsPoll } from "@/lib/opsPoll";

declare global {
  interface Window {
    google: any;
  }
}

import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import DashboardCard from "../DashboardUI/DashboardCard";
import SectionHeader from "../DashboardUI/SectionHeader";
import StatusBadge from "../DashboardUI/StatusBadge";
import NexularIntegrationPanel from "./NexularIntegrationPanel";

export default function IoTDashboard(){

const [iotData,setIotData]=useState<any[]>([]);
const [riderSafety,setRiderSafety]=useState<any[]>([]);
const [nexularConfigured, setNexularConfigured] = useState(false);
const [iotSummary,setIotSummary]=useState<{ total?: number; online?: number; locked?: number; unlocked?: number }>({});
const iotCursorRef = useRef("");
const loadingMoreRef = useRef(false);
const [hasMoreIot, setHasMoreIot] = useState(false);
const [loadingMoreIot, setLoadingMoreIot] = useState(false);
const [googleMapsApiKey, setGoogleMapsApiKey] = useState(
  process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ""
);
const mapRef = useRef<HTMLDivElement | null>(null);
const googleMapRef = useRef<any>(null);
const markerRefs = useRef<any[]>([]);
const mapBoundsInitialized = useRef(false);
const [mapStatus, setMapStatus] = useState("");
const [focusTarget, setFocusTarget] = useState<{
  lat: number;
  lng: number;
  label: string;
} | null>(null);

const formatLastPing = (value: unknown) => {
  if (!value) return "No recent device ping";
  const timestamp = new Date(String(value));
  return Number.isFinite(timestamp.getTime())
    ? timestamp.toLocaleString()
    : "No recent device ping";
};

useEffect(() => {
  const loadMapsKey = async () => {
    try {
      const response = await fetch("/api/admin/maps-config", { cache: "no-store" });
      const data = await response.json();
      if (data?.apiKey) {
        setGoogleMapsApiKey(String(data.apiKey));
        return;
      }
      if (!process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) {
        setMapStatus("Google Maps API key is missing.");
      }
    } catch {
      if (!process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) {
        setMapStatus("Google Maps API key is missing.");
      }
    }
  };

  void loadMapsKey();
}, []);

const validLocations = iotData.filter((iot) => {
  const lat = Number(iot.currentLat);
  const lng = Number(iot.currentLng);

  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat !== 0 &&
    lng !== 0
  );
}).slice(0, 200);

const loadGoogleMapsScript = () => {
  return new Promise<boolean>((resolve) => {
    if (!googleMapsApiKey) {
      setMapStatus("Google Maps API key is missing.");
      resolve(false);
      return;
    }

    if (window.google?.maps) {
      resolve(true);
      return;
    }

    const existingScript = document.querySelector(
      'script[src*="maps.googleapis.com/maps/api/js"]'
    );

    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(true));
      existingScript.addEventListener("error", () => resolve(false));
      return;
    }

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${googleMapsApiKey}`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      setMapStatus("Google Maps failed to load.");
      resolve(false);
    };

    document.body.appendChild(script);
  });
};
const loadIotData = useCallback(async (append = false) => {
  if (append && (!iotCursorRef.current || loadingMoreRef.current)) return;
  if (append) {
    loadingMoreRef.current = true;
    setLoadingMoreIot(true);
  }
  try {
    const params = new URLSearchParams({ limit: "100" });
    if (append) params.set("cursor", iotCursorRef.current);
    const response = await fetch(`/api/iot?${params.toString()}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok || data.success === false) throw new Error("Unable to load IoT vehicles.");
    const rows = Array.isArray(data.data) ? data.data : [];
    setIotData((current) => {
      if (append) {
        const seen = new Set(current.map((row) => String(row._id)));
        return [...current, ...rows.filter((row: any) => !seen.has(String(row._id)))];
      }
      const seen = new Set(rows.map((row: any) => String(row._id)));
      return [...rows, ...current.filter((row) => !seen.has(String(row._id)))];
    });
    if (data.summary) setIotSummary(data.summary);
    setNexularConfigured(Boolean(data.integrations?.nexular?.configured));
    if (append || !iotCursorRef.current) {
      iotCursorRef.current = String(data.pagination?.nextCursor || "");
    }
    setHasMoreIot(Boolean(data.pagination?.hasMore));
    try {
      const safetyRes = await fetch("/api/admin/rider-safety", { cache: "no-store" });
      const safetyJson = await safetyRes.json();
      setRiderSafety(Array.isArray(safetyJson.data) ? safetyJson.data : []);
    } catch {
      setRiderSafety([]);
    }
  } catch (error) {
    console.error("IOT DASHBOARD LOAD ERROR:", error);
  } finally {
    if (append) {
      loadingMoreRef.current = false;
      setLoadingMoreIot(false);
    }
  }
}, []);

useEffect(() => {
  loadIotData();
  return startOpsPoll(loadIotData);
}, [loadIotData]);

useEffect(() => {
  const renderMap = async () => {
    if (!mapRef.current) return;

    if (validLocations.length === 0) {
      const phonePins = riderSafety.filter(
        (r) => r.hasPhoneGps && r.riderPhoneLat && r.riderPhoneLng
      );
      if (phonePins.length === 0) {
        setMapStatus("No vehicle IoT GPS yet. Rider phone GPS appears when a trip is active in the app.");
        return;
      }
    }

    const loaded = await loadGoogleMapsScript();

    if (!loaded || !window.google?.maps) {
      return;
    }

    setMapStatus("");

    const center = validLocations.length
      ? {
          lat: parseFloat(String(validLocations[0].currentLat)),
          lng: parseFloat(String(validLocations[0].currentLng)),
        }
      : {
          lat: Number(riderSafety[0]?.riderPhoneLat) || 26.8467,
          lng: Number(riderSafety[0]?.riderPhoneLng) || 80.9462,
        };

    if (!googleMapRef.current) {
      googleMapRef.current = new window.google.maps.Map(mapRef.current, {
        center,
        zoom: 13,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
        styles: [
          {
            featureType: "poi",
            stylers: [{ visibility: "off" }],
          },
          {
            featureType: "transit",
            stylers: [{ visibility: "off" }],
          },
        ],
      });
    }

    markerRefs.current.forEach((marker) => marker.setMap(null));
    markerRefs.current = [];

    const bounds = new window.google.maps.LatLngBounds();

    validLocations.forEach((iot) => {
      const position = {
  lat: parseFloat(String(iot.currentLat)),
  lng: parseFloat(String(iot.currentLng)),
};

      const marker = new window.google.maps.Marker({
        position,
        map: googleMapRef.current,
        title: iot.vehicleId,
        icon: {
          path: window.google.maps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor:
            String(iot.gpsStatus).toUpperCase() === "ONLINE"
              ? "#00A86B"
              : "#EF4444",
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 3,
        },
      });

      const infoWindow = new window.google.maps.InfoWindow({
        content: `
          <div style="font-family: Arial, sans-serif; min-width: 180px;">
            <strong>${iot.vehicleId || "Vehicle"}</strong>
            <div>Battery: ${iot.telemetryFresh && iot.batteryPercentage != null ? `${iot.batteryPercentage}%` : "No live reading"}</div>
            <div>GPS: ${iot.gpsStatus || "-"}</div>
            <div>Lock: ${iot.lockStatus || "-"}</div>
            <div>Status: ${iot.vehicleStatus || "-"}</div>
          </div>
        `,
      });

      marker.addListener("click", () => {
        infoWindow.open(googleMapRef.current, marker);
      });

      markerRefs.current.push(marker);
      bounds.extend(position);
    });

    riderSafety
      .filter((r) => r.hasPhoneGps && r.riderPhoneLat && r.riderPhoneLng)
      .forEach((r) => {
        const position = {
          lat: Number(r.riderPhoneLat),
          lng: Number(r.riderPhoneLng),
        };
        const marker = new window.google.maps.Marker({
          position,
          map: googleMapRef.current,
          title: `${r.bookingId} phone GPS`,
          icon: {
            path: window.google.maps.SymbolPath.CIRCLE,
            scale: 11,
            fillColor: r.alertLevel === "siren" ? "#DC2626" : "#2563EB",
            fillOpacity: 1,
            strokeColor: "#ffffff",
            strokeWeight: 3,
          },
        });
        const infoWindow = new window.google.maps.InfoWindow({
          content: `<div style="font-family:Arial,sans-serif;min-width:200px">
<strong>Rider phone · ${r.bookingId}</strong>
<div>${r.userName || "Rider"} · +91${r.userPhone || ""}</div>
<div>${r.rentalMode} · ~${r.minutesUntilEnd} min to end</div>
<div>GPS via rider app (safety)</div></div>`,
        });
        marker.addListener("click", () => {
          infoWindow.open(googleMapRef.current, marker);
        });
        markerRefs.current.push(marker);
        bounds.extend(position);
      });

    if (validLocations.length + riderSafety.length > 1) {
      if (!mapBoundsInitialized.current) {
        googleMapRef.current.fitBounds(bounds);
        mapBoundsInitialized.current = true;
      }
    } else if (!mapBoundsInitialized.current) {
      googleMapRef.current.setCenter(center);
      googleMapRef.current.setZoom(15);
      mapBoundsInitialized.current = true;
    }

    if (focusTarget) {
      googleMapRef.current.setCenter({ lat: focusTarget.lat, lng: focusTarget.lng });
      googleMapRef.current.setZoom(16);
    }
  };

  renderMap();
}, [iotData, riderSafety, googleMapsApiKey, focusTarget]);



const getGpsStatus = (
status: unknown,
updatedAt?: string,
createdAt?: string
) => {

const gpsStatus =
String(status || "").trim().toUpperCase();

if (gpsStatus === "OFFLINE") {
  return "OFFLINE";
}

const lastPing = new Date(
updatedAt || createdAt || 0
).getTime();

if (!Number.isFinite(lastPing) || lastPing <= 0) {
  return gpsStatus || "OFFLINE";
}

const minutesSincePing =
(Date.now() - lastPing) / 60000;

if(minutesSincePing > 15){
return "OFFLINE";
}

return gpsStatus || "ONLINE";

};

const getLockStatus = (status: unknown) =>
  String(status || "").trim().toUpperCase();

const onlineVehicles = Number(iotSummary.online ?? iotData.filter(
(iot)=>
getGpsStatus(
iot.gpsStatus,
iot.updatedAt,
iot.createdAt
)==="ONLINE"
).length);

const offlineVehicles = Math.max(0, Number(iotSummary.total ?? iotData.length) - onlineVehicles);

const lockedVehicles = Number(iotSummary.locked ?? iotData.filter(
  (iot) => getLockStatus(iot.lockStatus) === "LOCKED"
).length);

const unlockedVehicles = Number(iotSummary.unlocked ?? iotData.filter(
  (iot) => getLockStatus(iot.lockStatus) === "UNLOCKED"
).length);

return(

<PageContainer>

<DashboardHeader

title="IoT Live Dashboard"

subtitle="Same scooters as Vehicle Management. GPS, lock and battery are shown only from a recent scooter report; stale device values are hidden after 15 minutes. Remote lock commands require the scooter provider integration."

/>

<NexularIntegrationPanel
  configured={nexularConfigured}
  vehicles={iotData}
  onRefresh={() => void loadIotData(false)}
/>

<KPIGrid>

<KPICard
title="Online"
value={onlineVehicles}
subtitle="GPS Connected"
icon="📡"
color="green"
/>

<KPICard
title="Offline"
value={offlineVehicles}
subtitle="No Signal"
icon="📴"
color="red"
/>

<KPICard
title="Locked"
value={lockedVehicles}
subtitle="Secure"
icon="🔒"
color="blue"
/>

<KPICard
title="Unlocked"
value={unlockedVehicles}
subtitle="Accessible"
icon="🔓"
color="yellow"
/>

</KPIGrid>

<SectionHeader

title="Live Vehicle Status"

subtitle="Telemetry from the Vehicle collection, not invented sample rows."

/>

<DashboardCard

title="Vehicle Tracking"

subtitle="Live IoT Feed"

>

  <div className="overflow-x-auto rounded-3xl">

<table className="min-w-full">

<thead>

<tr className="bg-[#18B368]/8 border-b border-[#18B368]/15">

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Vehicle ID
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Hub
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Pack
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Booking
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Battery
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Latitude
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Longitude
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Lock Status
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
GPS Status
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Vehicle Status
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Last Ping
</th>

</tr>

</thead>

<tbody>

{iotData.length===0 ? (

<tr>

<td
colSpan={11}
className="py-16 text-center text-gray-500 font-medium"
>

No IoT devices connected.

</td>

</tr>

) : (

iotData.map((iot)=>(

<tr
key={iot._id}
className="
border-b border-[#18B368]/10 hover:bg-[#18B368]/5 transition
"
>

<td className="px-6 py-5 font-semibold">
{iot.vehicleId}
</td>

<td className="px-6 py-5 text-center text-sm">
{iot.currentHub || "—"}
</td>

<td className="px-6 py-5 text-center text-sm">
{iot.currentBatteryId || "—"}
</td>

<td className="px-6 py-5 text-center text-sm">
{iot.currentBookingId || "—"}
</td>

<td className="px-6 py-5">

<div className="flex flex-col items-center gap-2">

<div className="w-28 h-3 rounded-full bg-gray-200 overflow-hidden">

<div
className="h-full rounded-full bg-gradient-to-r from-[#D6006E] via-[#FF165E] to-[#FF5556]"
style={{
  width: `${Math.min(
    100,
    Math.max(0, Number(iot.batteryPercentage || 0))
  )}%`,
}}
/>

</div>

<div className="text-center">

{iot.telemetryFresh && iot.batteryPercentage != null ? (
  <span className="font-bold text-[#0A1134]">
    {iot.batteryPercentage}%
  </span>
) : (
  <span className="text-xs font-semibold text-slate-500">No live reading</span>
)}

{iot.telemetryFresh && iot.batteryPercentage != null && Number(iot.batteryPercentage) < 20 && (

<div className="mt-1 text-xs font-bold text-red-600">

⚠ Low Battery

</div>

)}

</div>

</div>

</td>

<td className="px-6 py-5 text-center">
{iot.telemetryFresh && iot.currentLat != null ? iot.currentLat : "—"}
</td>

<td className="px-6 py-5 text-center">
{iot.telemetryFresh && iot.currentLng != null ? iot.currentLng : "—"}
</td>

<td className="px-6 py-5 text-center">
{getLockStatus(iot.lockStatus)==="LOCKED"&&(
<StatusBadge status="active"/>
)}

{getLockStatus(iot.lockStatus)==="UNLOCKED"&&(
<StatusBadge status="warning"/>
)}
<div className="mt-2 text-[11px] text-slate-500">
  {iot.telemetryFresh ? "Reported by scooter" : "No recent device report"}
</div>

</td>

<td className="px-6 py-5 text-center">

{getGpsStatus(
iot.gpsStatus,
iot.updatedAt,
iot.createdAt
)==="ONLINE"&&(
<StatusBadge status="active"/>
)}

{getGpsStatus(
iot.gpsStatus,
iot.updatedAt,
iot.createdAt
)==="OFFLINE"&&(
<StatusBadge status="inactive"/>
)}

</td>

<td className="px-6 py-5 text-center">

{iot.vehicleStatus==="Available"&&(
<StatusBadge status="active"/>
)}

{iot.vehicleStatus==="Booked"&&(
<StatusBadge status="warning"/>
)}

{iot.vehicleStatus==="Ready For Pickup"&&(
<StatusBadge status="warning"/>
)}

{iot.vehicleStatus==="In Ride"&&(
<span className="inline-flex rounded-full bg-pink-100 px-3 py-1 text-xs font-bold text-pink-700">
In Ride
</span>
)}

{iot.vehicleStatus==="Maintenance"&&(
<span className="inline-flex rounded-full bg-orange-100 px-3 py-1 text-xs font-bold text-orange-700">
Maintenance
</span>
)}

{iot.vehicleStatus==="Low Battery"&&(
<span className="inline-flex rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-700">
Low Battery
</span>
)}

</td>

<td className="px-6 py-5 text-center">
{formatLastPing(iot.updatedAt)}
</td>

</tr>

))

)}

</tbody>

</table>

</div>

</DashboardCard>

<div className="my-4 flex flex-col items-center justify-center gap-3 text-sm text-slate-500 sm:flex-row">
  <span>Showing {iotData.length} of {Number(iotSummary.total ?? iotData.length)} vehicles; map markers are limited to the first 200 GPS readings.</span>
  {hasMoreIot ? (
    <button
      type="button"
      disabled={loadingMoreIot}
      onClick={() => void loadIotData(true)}
      className="rounded-xl border border-slate-200 bg-white px-5 py-3 font-bold text-slate-700 disabled:opacity-60"
    >
      {loadingMoreIot ? "Loading…" : "Load older vehicle records"}
    </button>
  ) : null}
</div>

<SectionHeader
title="Geofence Alerts"
subtitle="Vehicles operating outside approved service boundaries."
/>

<DashboardCard
title="Alert History"
subtitle="Real-time geofence events"
>

  <div className="overflow-x-auto rounded-3xl">

<table className="min-w-full">

<thead>

<tr className="bg-[#18B368]/8 border-b border-[#18B368]/15">

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Alert ID
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Vehicle ID
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Alert Type
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Latitude
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Longitude
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Time
</th>

</tr>

</thead>

<tbody>

{iotData.filter((iot)=>iot.alertType).length===0 ? (

<tr>

<td
colSpan={6}
className="py-16 text-center text-gray-500 font-medium"
>

No Geofence Alerts.

</td>

</tr>

) : (

iotData
.filter((iot)=>iot.alertType)
.map((iot)=>(

<tr
key={iot._id}
className="
border-b border-[#18B368]/10 hover:bg-[#18B368]/5 transition
"
>

<td className="px-6 py-5 font-semibold">
{String(iot._id).slice(-6)}
</td>

<td className="px-6 py-5">
{iot.vehicleId}
</td>

<td className="px-6 py-5 text-center">

<span className="inline-flex rounded-full bg-red-100 px-3 py-1 text-xs font-bold text-red-700">
  {iot.alertType}
</span>

</td>

<td className="px-6 py-5 text-center">
{iot.currentLat}
</td>

<td className="px-6 py-5 text-center">
{iot.currentLng}
</td>

<td className="px-6 py-5 text-center">
{new Date(iot.updatedAt || iot.createdAt).toLocaleString()}
</td>

</tr>

))

)}

</tbody>

</table>

</div>

</DashboardCard>

<SectionHeader
title="Live Vehicle Tracking"
subtitle="Real-time GPS locations powered by Google Maps."
/>

<DashboardCard
title="Vehicle Map"
subtitle="Interactive live fleet tracking"
>

{riderSafety.filter((r) => r.hasPhoneGps && r.riderPhoneLat && r.riderPhoneLng).length > 0 ? (
  <div className="mb-4 flex flex-wrap gap-2">
    <p className="w-full text-xs font-bold uppercase tracking-widest text-slate-500">
      Active rider phone GPS — click to focus map
    </p>
    {riderSafety
      .filter((r) => r.hasPhoneGps && r.riderPhoneLat && r.riderPhoneLng)
      .map((r) => (
        <button
          key={String(r.bookingId)}
          type="button"
          onClick={() =>
            setFocusTarget({
              lat: Number(r.riderPhoneLat),
              lng: Number(r.riderPhoneLng),
              label: String(r.bookingId),
            })
          }
          className={`rounded-full px-4 py-2 text-xs font-bold ${
            r.alertLevel === "siren"
              ? "bg-gradient-to-r from-rose-600 to-orange-500 text-white"
              : "border border-sky-200 bg-sky-50 text-sky-900"
          }`}
        >
          {r.bookingId} · {r.userName || "Rider"}
        </button>
      ))}
    <button
      type="button"
      onClick={() => {
        setFocusTarget(null);
        mapBoundsInitialized.current = false;
      }}
      className="rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
    >
      Reset map zoom
    </button>
  </div>
) : null}

<div className="relative overflow-hidden rounded-[28px] border border-[#18B368]/15 bg-gray-50">
  <div
    ref={mapRef}
    className="h-[520px] w-full"
  />

  {mapStatus && (
    <div className="absolute inset-0 flex items-center justify-center bg-white/85 px-6 text-center">
      <div>
        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-pink-50 text-4xl">
          🗺️
        </div>

        <h3 className="text-2xl font-black text-[#0A1134]">
          {mapStatus}
        </h3>

        <p className="mt-3 max-w-xl text-gray-500">
          Add Google Maps API key and valid vehicle latitude/longitude values to view live fleet markers.
        </p>
      </div>
    </div>
  )}

  {!mapStatus && (
    <div className="absolute left-5 top-5 rounded-2xl bg-white/95 px-5 py-3 shadow-xl">
      <p className="text-sm font-bold text-[#0A1134]">
        Live Fleet Map
      </p>
      <p className="text-xs text-gray-500">
        {validLocations.length} active GPS marker(s)
      </p>
    </div>
  )}
</div>

</DashboardCard>

<SectionHeader
title="Recent IoT Events"
subtitle="Latest telemetry and device events."
/>

<DashboardCard
title="Activity Feed"
subtitle="Recent events from connected IoT devices"
>
  <div className="divide-y divide-pink-100">

{iotData.slice(0,10).map((iot)=>{

const hasFreshBattery = Boolean(iot.telemetryFresh && iot.batteryPercentage != null);
const battery=Number(iot.batteryPercentage);

let icon="📡";
let bg="bg-green-100";
let title="";
let description="";

if(iot.alertType){

icon="🚨";
bg="bg-red-100";
title=`${iot.vehicleId} ${iot.alertType}`;
description="Geofence or security alert detected.";

}

else if(hasFreshBattery && battery<=20){

icon="🔋";
bg="bg-yellow-100";
title=`${iot.vehicleId} Low Battery`;
description=`Battery level is ${battery}%.`;

}

else if(!iot.telemetryFresh){

icon="📴";
bg="bg-slate-100";
title=`${iot.vehicleId} Offline`;
description="No recent telemetry from this scooter.";

}

else if(
String(iot.lockStatus).toUpperCase()==="UNLOCKED"
){

icon="🔓";
bg="bg-blue-100";
title=`${iot.vehicleId} Vehicle Unlocked`;
description="Vehicle lock status changed.";

}

else{

title=`${iot.vehicleId} GPS Ping`;
description="Vehicle reported successfully.";

}

return(

<div
key={iot._id}
className="flex items-center gap-5 px-8 py-6 hover:bg-pink-50/40 transition"
>

<div
className={`w-14 h-14 rounded-2xl ${bg} flex items-center justify-center text-2xl`}
>

{icon}

</div>

<div className="flex-1">

<h4 className="font-bold text-[#0A1134]">

{title}

</h4>

<p className="text-gray-500 mt-1">

{description}

</p>

</div>

<span className="text-sm text-gray-400">

{formatLastPing(iot.updatedAt)}

</span>

</div>

);

})}

</div>

</DashboardCard>

</PageContainer>

);

}
