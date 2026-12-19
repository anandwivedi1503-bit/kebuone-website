"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { startOpsPoll } from "@/lib/opsPoll";

type GoogleLatLngLiteral = { lat: number; lng: number };
type GoogleBounds = { extend(position: GoogleLatLngLiteral): void };
type GoogleMap = {
  fitBounds(bounds: GoogleBounds): void;
  setCenter(center: GoogleLatLngLiteral): void;
  setZoom(zoom: number): void;
  getZoom(): number;
  addListener(event: "zoom_changed", listener: () => void): { remove(): void };
};
type GoogleMarker = {
  setMap(map: GoogleMap | null): void;
  addListener(event: "click", listener: () => void): void;
};
type IoTRow = {
  _id: string;
  vehicleId: string;
  batteryPercentage?: number | null;
  batteryReadingAt?: string | Date | null;
  batteryReadingSource?: string;
  currentLat?: number | string | null;
  currentLng?: number | string | null;
  lockStatus?: string | null;
  gpsStatus?: string | null;
  vehicleStatus?: string;
  currentHub?: string | null;
  currentBatteryId?: string | null;
  currentBookingId?: string | null;
  updatedAt?: string | Date | null;
  alertType?: string | null;
  nexularDeviceLinked?: boolean;
  nexularDeviceId?: string | null;
  nexularLockCommandRequestId?: string;
  nexularDeviceStatus?: string | null;
  nexularDeviceStatusAt?: string | Date | null;
  nexularVehicleStatus?: string | null;
  nexularVehicleStatusAt?: string | Date | null;
  nexularInternalBatteryVoltage?: number | null;
  nexularExternalBatteryVoltage?: number | null;
  nexularSpeedKmh?: number | null;
  nexularDirectionDegrees?: number | null;
  nexularAltitudeMeters?: number | null;
  nexularHdop?: number | null;
  nexularSatellitesUsed?: number | null;
  nexularPositionHeld?: boolean | null;
  nexularFixAgeSeconds?: number | null;
  nexularGeolocationAt?: string | Date | null;
  locationAt?: string | Date | null;
  nexularPowerUpdatedAt?: string | Date | null;
  nexularLastSyncAt?: string | Date | null;
  nexularLockUpdatedAt?: string | Date | null;
  nexularLockCommandDesired?: string | null;
  nexularLockCommandStatus?: string | null;
  nexularLockCommandUpdatedAt?: string | Date | null;
  speedKmh?: number | null;
  directionDegrees?: number | null;
  altitudeMeters?: number | null;
  hdop?: number | null;
  satellitesUsed?: number | null;
  locationFresh?: boolean | null;
};

type RiderSafetyRow = {
  hasPhoneGps?: boolean;
  riderPhoneGpsFresh?: boolean;
  riderPhoneGpsAgeSeconds?: number | null;
  riderPhoneUpdatedAt?: string | null;
  riderPhoneLat?: number | string | null;
  riderPhoneLng?: number | string | null;
  riderPhoneAccuracyM?: number | null;
  alertLevel?: string | null;
  bookingId?: string | null;
  vehicleId?: string | null;
  userName?: string | null;
  userPhone?: string | null;
  rentalMode?: string | null;
  minutesUntilEnd?: number | null;
};

type NexularSyncStatus = {
  lastRunAt?: string | Date | null;
  ageMs?: number | null;
  ok?: boolean;
  synced?: number;
  failed?: number;
  considered?: number;
  batchLimit?: number;
  remainingMayNeedNextRun?: boolean;
  failedVehicleIds?: string[];
  failureReasons?: Record<string, number>;
  message?: string;
} | null;

declare global {
  interface Window {
    // Several dashboard components use different Google Maps API shapes.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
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

const DEVICE_ONLINE_WINDOW_MS = 15 * 60 * 1000;
const IOT_DASHBOARD_POLL_MS = 15 * 1000;
const IOT_FULL_RECONCILE_MS = 5 * 60 * 1000;

function isFreshDevicePing(updatedAt?: string | Date | null) {
  if (!updatedAt) return false;
  const pingAt = new Date(updatedAt).getTime();
  const age = Date.now() - pingAt;
  return Number.isFinite(pingAt) && age >= -60_000 && age <= DEVICE_ONLINE_WINDOW_MS;
}

function getGpsStatus(status: unknown, updatedAt?: string | Date | null) {
  return String(status || "").trim().toUpperCase() === "ONLINE" && isFreshDevicePing(updatedAt)
    ? "ONLINE"
    : "OFFLINE";
}

function getLockStatus(status: unknown) {
  return String(status || "").trim().toUpperCase();
}

function hasVehicleCoordinates(row: IoTRow) {
  if (row.currentLat == null || row.currentLng == null || String(row.currentLat).trim() === "" || String(row.currentLng).trim() === "") return false;
  const latitude = Number(row.currentLat);
  const longitude = Number(row.currentLng);
  return Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude !== 0 || longitude !== 0);
}

function hasFreshVehicleGps(row: IoTRow) {
  return row.locationFresh === true ||
    (row.locationFresh == null && getGpsStatus(row.gpsStatus, row.updatedAt) === "ONLINE");
}

function formatIoTTime(value?: string | Date | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })
    : "—";
}

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>\"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] || character);
}

function vehicleMapInfo(iot: IoTRow, position: GoogleLatLngLiteral, fresh: boolean) {
  const value = (input: unknown) => escapeHtml(input == null || input === "" ? "—" : input);
  const soc = iot.batteryPercentage == null
    ? (iot.nexularDeviceLinked ? "SOC not provided by Nexular" : "No live reading")
    : `${iot.batteryPercentage}%`;
  const socSource = iot.batteryReadingSource === "BATTERYSMART_API"
    ? "BatterySmart"
    : iot.batteryReadingSource === "IOT_DEVICE"
      ? "authenticated battery telemetry"
      : iot.batteryReadingSource === "STAFF_SWAP"
        ? "staff-entered at swap"
      : iot.batteryReadingSource === "RIDER_PHOTO"
        ? "Rider photo evidence"
        : iot.batteryReadingSource === "STAFF_INSPECTION"
          ? "staff inspection"
          : "source not recorded";
  return `<div style="font-family:var(--font-geist-sans),system-ui,sans-serif;min-width:230px;max-width:310px">
    <strong>${value(iot.vehicleId || "Vehicle")}</strong>
    <div style="color:${fresh ? "#047857" : "#64748b"};font-weight:700">${fresh ? "Fresh GPS" : "Last known GPS · stale"} · ${formatIoTTime(iot.locationAt || iot.updatedAt)}</div>
    <div>GPS: ${position.lat.toFixed(6)}, ${position.lng.toFixed(6)}</div>
    <div>Hub: ${value(iot.currentHub)} · Vehicle: ${value(iot.vehicleStatus)}</div>
    <div>Battery pack: ${value(iot.currentBatteryId)} · Booking: ${value(iot.currentBookingId)}</div>
    <div>Traction battery: ${value(soc)}${iot.batteryPercentage == null ? "" : ` · ${value(socSource)} · ${formatIoTTime(iot.batteryReadingAt)}`}</div>
    <div>External supply: ${iot.nexularExternalBatteryVoltage == null ? "—" : `${Number(iot.nexularExternalBatteryVoltage).toFixed(2)} V`}</div>
    <div>Tracker battery: ${iot.nexularInternalBatteryVoltage == null ? "—" : `${Number(iot.nexularInternalBatteryVoltage).toFixed(2)} V`}</div>
    <div>Speed: ${iot.speedKmh == null ? "—" : `${Number(iot.speedKmh).toFixed(1)} km/h`} · Direction: ${iot.directionDegrees == null ? "—" : `${Number(iot.directionDegrees).toFixed(0)}°`}</div>
    <div>Altitude: ${iot.altitudeMeters == null ? "—" : `${Number(iot.altitudeMeters).toFixed(1)} m`} · HDOP: ${iot.hdop == null ? "—" : Number(iot.hdop).toFixed(1)} · Satellites: ${value(iot.satellitesUsed)}</div>
    <div>Lock: ${value(iot.lockStatus)} · Tracker: ${value(iot.nexularDeviceStatus)}</div>
    <div>Device ping: ${formatIoTTime(iot.updatedAt)}${iot.nexularLastSyncAt ? ` · synced ${formatIoTTime(iot.nexularLastSyncAt)}` : ""}</div>
  </div>`;
}

type IoTVehicleCommandTarget = {
  vehicleId?: string;
  currentBookingId?: string | null;
  vehicleStatus?: string | null;
  lockStatus?: string | null;
  nexularDeviceLinked?: boolean;
  nexularDeviceId?: string | null;
  nexularLockCommandRequestId?: string;
};

type NexularCommandResponse = {
  success?: boolean;
  pending?: boolean;
  requestId?: string;
  message?: string;
};

export default function IoTDashboard(){

const [iotData,setIotData]=useState<IoTRow[]>([]);
const [riderSafety,setRiderSafety]=useState<RiderSafetyRow[]>([]);
const [riderSafetyLoading, setRiderSafetyLoading] = useState(false);
const [riderSafetyError, setRiderSafetyError] = useState("");
const [riderSafetyUpdatedAt, setRiderSafetyUpdatedAt] = useState("");
const [nexularConfigured, setNexularConfigured] = useState(false);
const [nexularSyncStatus, setNexularSyncStatus] = useState<NexularSyncStatus>(null);
const [lockCommandBusy, setLockCommandBusy] = useState("");
const [lockCommandMessage, setLockCommandMessage] = useState<Record<string, string>>({});
const [iotLoading, setIotLoading] = useState(false);
const [iotLoadProgress, setIotLoadProgress] = useState(0);
const [iotLoadedAt, setIotLoadedAt] = useState("");
const [iotLoadError, setIotLoadError] = useState("");
const iotRequestInFlightRef = useRef(false);
const iotDataRef = useRef<IoTRow[]>([]);
const iotFullLoadCompleteRef = useRef(false);
const iotDeltaSinceRef = useRef("");
const iotLastReconcileAtRef = useRef(0);
const riderSafetyLastRefreshAtRef = useRef(0);
const [vehicleSearch, setVehicleSearch] = useState("");
const [vehicleStatusFilter, setVehicleStatusFilter] = useState("all");
const [vehicleHubFilter, setVehicleHubFilter] = useState("all");
const [vehicleTablePage, setVehicleTablePage] = useState(1);
const riderSafetyRequestInFlightRef = useRef(false);
const [googleMapsApiKey, setGoogleMapsApiKey] = useState(
  process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ""
);
const mapRef = useRef<HTMLDivElement | null>(null);
const googleMapRef = useRef<GoogleMap | null>(null);
const markerRefs = useRef<GoogleMarker[]>([]);
const markerRenderTimerRef = useRef<number | null>(null);
const [mapVisible, setMapVisible] = useState(false);
const mapZoomListenerRef = useRef<{ remove(): void } | null>(null);
const renderMapMarkersRef = useRef<(() => void) | null>(null);
const mapHasAutoFitRef = useRef(false);
const mapFilterKeyRef = useRef("");
const [mapStatus, setMapStatus] = useState("");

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

const loadIotData = async () => {
  if (iotRequestInFlightRef.current) return;
  iotRequestInFlightRef.current = true;
  setIotLoading(true);
  setIotLoadProgress(0);
  // A server timestamp avoids relying on the operator's computer clock.
  let deltaSeed = "";
  try {
    const allRows: IoTRow[] = [];
    const seenCursors = new Set<string>();
    let cursor = "";
    let hasMore = false;
    let nexularIsConfigured = false;

    do {
      const params = new URLSearchParams({ limit: "500" });
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(`/api/iot?${params.toString()}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Unable to load the complete IoT fleet.");
      const data = await response.json();
      if (data.success === false) throw new Error(String(data.message || "Unable to load the complete IoT fleet."));
      if (!deltaSeed) deltaSeed = String(data.pagination?.snapshotAt || "");
      const rows: IoTRow[] = Array.isArray(data.data) ? data.data : [];
      allRows.push(...rows);
      nexularIsConfigured = Boolean(data.integrations?.nexular?.configured);
      if (data.integrations?.nexular?.syncJob !== undefined) {
        setNexularSyncStatus(data.integrations.nexular.syncJob as NexularSyncStatus);
      }
      setIotLoadProgress(allRows.length);
      hasMore = Boolean(data.pagination?.hasMore);
      const nextCursor = String(data.pagination?.nextCursor || "");
      if (hasMore && (!nextCursor || seenCursors.has(nextCursor))) {
        throw new Error("Fleet paging stopped before all vehicles loaded. Refresh to retry.");
      }
      if (nextCursor) seenCursors.add(nextCursor);
      cursor = nextCursor;
    } while (hasMore);

    iotDataRef.current = allRows;
    setIotData(allRows);
    iotDeltaSinceRef.current = deltaSeed || new Date(Date.now() - 60_000).toISOString();
    iotFullLoadCompleteRef.current = true;
    iotLastReconcileAtRef.current = Date.now();
    setIotLoadError("");
    setNexularConfigured(nexularIsConfigured);
    setIotLoadedAt(new Date().toISOString());

    void loadRiderSafety();
  } catch (error) {
    setIotLoadError(error instanceof Error ? error.message : "Unable to refresh IoT data.");
  } finally {
    iotRequestInFlightRef.current = false;
    setIotLoading(false);
  }
};

const pollIotUpdates = async () => {
  if (!iotFullLoadCompleteRef.current || iotRequestInFlightRef.current) return;
  iotRequestInFlightRef.current = true;
  try {
    const updates: IoTRow[] = [];
    const seenCursors = new Set<string>();
    let cursor = "";
    let through = "";
    let hasMore = false;
    let nexularIsConfigured = false;

    do {
      const params = new URLSearchParams({ limit: "500", since: iotDeltaSinceRef.current });
      if (through) params.set("through", through);
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(`/api/iot?${params.toString()}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Unable to refresh the IoT readings.");
      const payload = await response.json();
      if (payload.success === false) throw new Error(String(payload.message || "Unable to refresh the IoT readings."));
      updates.push(...(Array.isArray(payload.data) ? payload.data as IoTRow[] : []));
      nexularIsConfigured = Boolean(payload.integrations?.nexular?.configured);
      if (payload.integrations?.nexular?.syncJob !== undefined) {
        setNexularSyncStatus(payload.integrations.nexular.syncJob as NexularSyncStatus);
      }
      const snapshotAt = String(payload.pagination?.snapshotAt || "");
      if (!through) through = snapshotAt;
      if (!through) throw new Error("The server did not return an IoT update checkpoint.");
      hasMore = Boolean(payload.pagination?.hasMore);
      const nextCursor = String(payload.pagination?.nextCursor || "");
      if (hasMore && (!nextCursor || seenCursors.has(nextCursor))) {
        throw new Error("IoT update paging stopped before all changes were received.");
      }
      if (nextCursor) seenCursors.add(nextCursor);
      cursor = nextCursor;
    } while (hasMore);

    if (updates.length) {
      const merged = new Map(iotDataRef.current.map((row) => [String(row.vehicleId).toUpperCase(), row]));
      updates.forEach((row) => merged.set(String(row.vehicleId).toUpperCase(), row));
      iotDataRef.current = Array.from(merged.values());
      setIotData(iotDataRef.current);
    }
    // Advance only after every page succeeded. Inclusive server filtering makes the
    // boundary safe when several writes share the same millisecond timestamp.
    iotDeltaSinceRef.current = through;
    setNexularConfigured(nexularIsConfigured);
    setIotLoadedAt(new Date().toISOString());
    setIotLoadError("");
  } catch (error) {
    setIotLoadError(error instanceof Error ? error.message : "Unable to refresh IoT readings.");
  } finally {
    iotRequestInFlightRef.current = false;
  }
};

const refreshIotDashboard = () => {
  if (Date.now() - riderSafetyLastRefreshAtRef.current >= 15_000) {
    riderSafetyLastRefreshAtRef.current = Date.now();
    void loadRiderSafety();
  }
  if (!iotFullLoadCompleteRef.current || Date.now() - iotLastReconcileAtRef.current >= IOT_FULL_RECONCILE_MS) {
    void loadIotData();
    return;
  }
  void pollIotUpdates();
};

const loadRiderSafety = async () => {
  if (riderSafetyRequestInFlightRef.current) return;
  riderSafetyRequestInFlightRef.current = true;
  riderSafetyLastRefreshAtRef.current = Date.now();
  setRiderSafetyLoading(true);
  try {
    const allRows: RiderSafetyRow[] = [];
    const seenCursors = new Set<string>();
    let cursor = "";
    let hasMore = false;
    do {
      const params = new URLSearchParams({ limit: "300" });
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(`/api/admin/rider-safety?${params.toString()}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Unable to load active rider locations.");
      const payload = await response.json();
      if (payload.success === false) throw new Error(String(payload.message || "Rider safety feed unavailable."));
      allRows.push(...(Array.isArray(payload.data) ? payload.data as RiderSafetyRow[] : []));
      hasMore = Boolean(payload.pagination?.hasMore);
      const nextCursor = String(payload.pagination?.nextCursor || "");
      if (hasMore && (!nextCursor || seenCursors.has(nextCursor))) {
        throw new Error("Rider location paging stopped before all active rides were received.");
      }
      if (nextCursor) seenCursors.add(nextCursor);
      cursor = nextCursor;
    } while (hasMore);
    setRiderSafety(allRows);
    setRiderSafetyUpdatedAt(new Date().toISOString());
    setRiderSafetyError("");
  } catch (error) {
    setRiderSafetyError(error instanceof Error ? error.message : "Rider phone locations could not be refreshed.");
  } finally {
    riderSafetyRequestInFlightRef.current = false;
    setRiderSafetyLoading(false);
  }
};

const sendLockCommand = async (iot: IoTVehicleCommandTarget, locked: boolean) => {
  const vehicleId = String(iot.vehicleId || "");
  if (!vehicleId || !iot.nexularDeviceLinked || !nexularConfigured) return;
  if (String(iot.vehicleStatus || "") === "In Ride" && !locked) {
    setLockCommandMessage((current) => ({
      ...current,
      [vehicleId]: "Remote unlock is disabled during an active ride.",
    }));
    return;
  }
  if (!window.confirm(`Send a remote ${locked ? "lock" : "unlock"} command to ${vehicleId}? EVUDDY will show success only after Nexular reports completion and the scooter reports the requested state.`)) return;
  const bookingId = String(iot.currentBookingId || "");
  const rideEndOTP = locked && String(iot.vehicleStatus || "") === "In Ride"
    ? String(window.prompt("Enter the rider's ride-end OTP after they have returned to the yard.") || "").trim()
    : "";
  if (locked && String(iot.vehicleStatus || "") === "In Ride" && !rideEndOTP) return;

  setLockCommandBusy(vehicleId);
  setLockCommandMessage((current) => ({ ...current, [vehicleId]: "Sending command…" }));
  try {
    let requestId = "";
    let result: NexularCommandResponse | null = null;
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const response = await fetch("/api/iot/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vehicleId,
          ...(bookingId ? { bookingId } : {}),
          ...(rideEndOTP ? { rideEndOTP } : {}),
          ...(requestId ? { requestId } : { locked }),
        }),
      });
      result = await response.json() as NexularCommandResponse;
      requestId = String(result?.requestId || requestId);
      if (!response.ok && response.status !== 202) {
        throw new Error(String(result?.message || "Nexular lock request failed."));
      }
      if (result?.success && !result?.pending) break;
      if (!requestId) throw new Error(String(result?.message || "Nexular did not return a request ID."));
      if (attempt < 15) await new Promise((resolve) => setTimeout(resolve, 2000));
    }

    const message = result?.pending
      ? "Still waiting for the scooter. This command remains queued; its status will update automatically."
      : String(result?.message || "Lock state confirmed.");
    setLockCommandMessage((current) => ({ ...current, [vehicleId]: message }));
    refreshIotDashboard();
  } catch (error) {
    setLockCommandMessage((current) => ({
      ...current,
      [vehicleId]: error instanceof Error ? error.message : "Nexular lock request failed.",
    }));
  } finally {
    setLockCommandBusy("");
  }
};

const filteredIotData = useMemo(() => {
  const query = vehicleSearch.trim().toLowerCase();
  return iotData.filter((iot) => {
    const hasCoordinates = hasVehicleCoordinates(iot);
    const isOnline = hasFreshVehicleGps(iot);
    const matchesSearch = !query || [
      iot.vehicleId,
      iot.currentHub,
      iot.currentBatteryId,
      iot.currentBookingId,
      iot.vehicleStatus,
    ].some((value) => String(value || "").toLowerCase().includes(query));
    const hub = String(iot.currentHub || "").trim();
    const matchesHub = vehicleHubFilter === "all" ||
      (vehicleHubFilter === "__unassigned" && !hub) ||
      hub === vehicleHubFilter;
    const matchesFilter = vehicleStatusFilter === "all" ||
      (vehicleStatusFilter === "online" && isOnline) ||
      (vehicleStatusFilter === "offline" && !isOnline) ||
      (vehicleStatusFilter === "no-gps" && !hasCoordinates) ||
      (vehicleStatusFilter === "attention" && (!isOnline || Boolean(iot.alertType) || getLockStatus(iot.lockStatus) === "UNLOCKED"));
    return matchesSearch && matchesHub && matchesFilter;
  });
}, [iotData, vehicleSearch, vehicleStatusFilter, vehicleHubFilter]);

const vehicleTablePageSize = 100;
const vehicleTablePageCount = Math.max(1, Math.ceil(filteredIotData.length / vehicleTablePageSize));
const visibleVehicleRows = filteredIotData.slice(
  (vehicleTablePage - 1) * vehicleTablePageSize,
  vehicleTablePage * vehicleTablePageSize
);

useEffect(() => {
  setVehicleTablePage(1);
}, [vehicleSearch, vehicleStatusFilter, vehicleHubFilter]);

useEffect(() => {
  setVehicleTablePage((page) => Math.min(page, vehicleTablePageCount));
}, [vehicleTablePageCount]);

const availableVehicleHubs = useMemo(() => Array.from(new Set(
  iotData.map((iot) => String(iot.currentHub || "").trim()).filter(Boolean)
)).sort((left, right) => left.localeCompare(right)), [iotData]);

const validLocations = useMemo(() => filteredIotData.filter((iot) => {
  return hasVehicleCoordinates(iot) && Boolean(iot.locationAt || iot.updatedAt);
}), [filteredIotData]);

const freshVehicleLocations = validLocations.filter(hasFreshVehicleGps).length;
const staleVehicleLocations = validLocations.length - freshVehicleLocations;
const noVehicleLocationCount = Math.max(0, filteredIotData.length - validLocations.length);

const loadGoogleMapsScript = useCallback(() => {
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
}, [googleMapsApiKey]);
useEffect(() => {
  void loadIotData();
  return startOpsPoll(refreshIotDashboard, IOT_DASHBOARD_POLL_MS);
}, []);

useEffect(() => {
  const element = mapRef.current;
  if (!element) return;
  if (!("IntersectionObserver" in window)) {
    setMapVisible(true);
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setMapVisible(true);
        observer.disconnect();
      }
    },
    { rootMargin: "300px" }
  );
  observer.observe(element);
  return () => observer.disconnect();
}, []);

useEffect(() => () => {
  if (markerRenderTimerRef.current !== null) {
    window.clearTimeout(markerRenderTimerRef.current);
  }
  mapZoomListenerRef.current?.remove();
  markerRefs.current.forEach((marker) => marker.setMap(null));
  markerRefs.current = [];
  renderMapMarkersRef.current = null;
  googleMapRef.current = null;
}, []);

useEffect(() => {
  const renderMap = async () => {
    const mapElement = mapRef.current;
    if (!mapVisible || !mapElement) return;
    const phonePins = riderSafety.filter(
      (r) => r.hasPhoneGps && Number(r.riderPhoneLat) !== 0 && Number(r.riderPhoneLng) !== 0
    );

    if (validLocations.length === 0 && phonePins.length === 0) {
      if (markerRenderTimerRef.current !== null) {
        window.clearTimeout(markerRenderTimerRef.current);
        markerRenderTimerRef.current = null;
      }
      markerRefs.current.forEach((marker) => marker.setMap(null));
      markerRefs.current = [];
      setMapStatus("No vehicle coordinates are available for this view.");
      return;
    }

    const loaded = await loadGoogleMapsScript();

    const maps = window.google?.maps;
    if (!loaded || !maps) {
      return;
    }

    setMapStatus("");

    const center = validLocations.length
      ? {
          lat: parseFloat(String(validLocations[0].currentLat)),
          lng: parseFloat(String(validLocations[0].currentLng)),
        }
      : {
          lat: Number(phonePins[0].riderPhoneLat),
          lng: Number(phonePins[0].riderPhoneLng),
        };

    const map: GoogleMap = googleMapRef.current ?? new maps.Map(mapElement, {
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
    googleMapRef.current = map;

    const points = [
      ...validLocations.map((iot) => ({
        kind: "vehicle" as const,
        position: { lat: Number(iot.currentLat), lng: Number(iot.currentLng) },
        fresh: hasFreshVehicleGps(iot),
        vehicle: iot,
      })),
      ...phonePins.map((r) => ({
        kind: "rider" as const,
        position: { lat: Number(r.riderPhoneLat), lng: Number(r.riderPhoneLng) },
        fresh: r.riderPhoneGpsFresh === true,
        rider: r,
      })),
    ];
    const bounds = new maps.LatLngBounds();
    points.forEach((point) => bounds.extend(point.position));

    const filterKey = `${vehicleSearch.trim().toLowerCase()}|${vehicleStatusFilter}|${vehicleHubFilter}`;
    const shouldFit = !mapHasAutoFitRef.current || mapFilterKeyRef.current !== filterKey;
    mapFilterKeyRef.current = filterKey;

    const renderMarkers = () => {
      if (markerRenderTimerRef.current !== null) {
        window.clearTimeout(markerRenderTimerRef.current);
      }
      markerRenderTimerRef.current = window.setTimeout(() => {
        markerRenderTimerRef.current = null;
        markerRefs.current.forEach((marker) => marker.setMap(null));
        markerRefs.current = [];
        const zoom = map.getZoom() || 13;
        const cellLat = 0.12 / (2 ** Math.max(0, zoom - 10));
        const buckets = new Map<string, typeof points>();
        points.forEach((point) => {
          const cellLng = cellLat / Math.max(0.2, Math.cos((point.position.lat * Math.PI) / 180));
          const key = `${Math.floor(point.position.lat / cellLat)}:${Math.floor(point.position.lng / cellLng)}`;
          const group = buckets.get(key) || [];
          group.push(point);
          buckets.set(key, group);
        });

        buckets.forEach((group) => {
          const position = group.reduce((sum, point) => ({
            lat: sum.lat + point.position.lat / group.length,
            lng: sum.lng + point.position.lng / group.length,
          }), { lat: 0, lng: 0 });
          const vehiclePoints = group.filter((point) => point.kind === "vehicle");
          const freshCount = vehiclePoints.filter((point) => point.fresh).length;
          const staleCount = vehiclePoints.length - freshCount;
          const isCluster = group.length > 1;
          const fillColor = isCluster ? "#0A1134" : group[0].kind === "rider"
            ? (!group[0].fresh ? "#64748B" : group[0].rider.alertLevel === "siren" || group[0].rider.alertLevel === "overdue" ? "#DC2626" : "#2563EB")
            : group[0].fresh ? "#00A86B" : "#64748B";
          const marker = new maps.Marker({
            position,
            map,
            title: isCluster ? `${group.length} nearby fleet locations` : group[0].kind === "vehicle" ? group[0].vehicle.vehicleId : `${group[0].rider.bookingId} rider GPS`,
            icon: {
              path: maps.SymbolPath.CIRCLE,
              scale: isCluster ? Math.min(22, 12 + Math.log2(group.length) * 2) : group[0].kind === "rider" ? 11 : 9,
              fillColor,
              fillOpacity: 1,
              strokeColor: "#ffffff",
              strokeWeight: 3,
            },
            ...(isCluster ? { label: { text: String(group.length), color: "#ffffff", fontSize: "12px", fontWeight: "700" } } : {}),
          });
          const content = isCluster
            ? `<div style="font-family:var(--font-geist-sans),system-ui,sans-serif;max-width:380px"><strong>${group.length} nearby locations</strong><div style="margin:5px 0 9px;color:#475569">${vehiclePoints.length} scooters · ${freshCount} fresh GPS · ${staleCount} last-known${group.some((point) => point.kind === "rider") ? ` · ${group.length - vehiclePoints.length} rider phone locations` : ""}${group.length > 100 ? " · first 100 details shown; search the fleet table for others" : ""}</div><div style="max-height:360px;overflow:auto">${group.slice(0, 100).map((point) => point.kind === "vehicle" ? `<div style="padding:8px 0;border-top:1px solid #e2e8f0">${vehicleMapInfo(point.vehicle, point.position, point.fresh)}</div>` : `<div style="padding:8px 0;border-top:1px solid #e2e8f0"><strong>Rider phone · ${escapeHtml(point.rider.bookingId)}</strong><div>${escapeHtml(point.rider.userName || "Rider")} · +91${escapeHtml(point.rider.userPhone || "")}</div><div>${escapeHtml(point.rider.rentalMode)} · ~${escapeHtml(point.rider.minutesUntilEnd)} min to end · ${point.fresh ? 'Live phone GPS' : 'Last known phone GPS · stale'}</div></div>`).join("")}</div></div>`
            : group[0].kind === "vehicle"
              ? vehicleMapInfo(group[0].vehicle, group[0].position, group[0].fresh)
              : `<div style="font-family:var(--font-geist-sans),system-ui,sans-serif;min-width:200px"><strong>Rider phone · ${escapeHtml(group[0].rider.bookingId)}</strong><div>${escapeHtml(group[0].rider.userName || "Rider")} · +91${escapeHtml(group[0].rider.userPhone || "")}</div><div>${escapeHtml(group[0].rider.rentalMode)} · ~${escapeHtml(group[0].rider.minutesUntilEnd)} min to end</div><div>${group[0].fresh ? 'Live phone GPS' : 'Last known phone GPS · stale'}</div></div>`;
          const infoWindow = new maps.InfoWindow({ content });
          marker.addListener("click", () => {
            if (isCluster) {
              map.setCenter(position);
            }
            infoWindow.open(map, marker);
          });
          markerRefs.current.push(marker);
        });
      }, 300);
    };

    renderMapMarkersRef.current = renderMarkers;
    if (!mapZoomListenerRef.current) {
      mapZoomListenerRef.current = map.addListener("zoom_changed", () => renderMapMarkersRef.current?.());
    }
    renderMarkers();

    if (shouldFit && points.length > 1) {
      map.fitBounds(bounds);
    } else if (shouldFit) {
      map.setCenter(center);
      map.setZoom(15);
    }
    mapHasAutoFitRef.current = true;
  };

  renderMap();
}, [mapVisible, iotData, riderSafety, googleMapsApiKey, validLocations, loadGoogleMapsScript, vehicleSearch, vehicleStatusFilter, vehicleHubFilter]);



const trackedVehicles = iotData.filter((iot) => iot.nexularDeviceLinked || Boolean(iot.updatedAt));
const onlineVehicles = trackedVehicles.filter(
(iot)=>
getGpsStatus(
iot.gpsStatus,
iot.updatedAt
)==="ONLINE"
).length;

const offlineVehicles = trackedVehicles.filter(
(iot)=>
getGpsStatus(
iot.gpsStatus,
iot.updatedAt
)==="OFFLINE"
).length;
const untrackedVehicles = Math.max(0, iotData.length - trackedVehicles.length);

const lockedVehicles = iotData.filter(
  (iot) => getLockStatus(iot.lockStatus) === "LOCKED"
).length;

const unlockedVehicles = iotData.filter(
  (iot) => getLockStatus(iot.lockStatus) === "UNLOCKED"
).length;
const nexularVehicles = iotData.filter((iot) => iot.nexularDeviceLinked);
const latestNexularSyncAt = nexularVehicles
  .map((iot) => iot.nexularLastSyncAt)
  .filter((value): value is string | Date => Boolean(value))
  .sort((left, right) => new Date(right).getTime() - new Date(left).getTime())[0];
const nexularSyncIsStale = Boolean(
  nexularSyncStatus?.lastRunAt && (nexularSyncStatus.ageMs ?? 0) > 15 * 60 * 1000
);

return(

<PageContainer>

<DashboardHeader

title="IoT Live Dashboard"

subtitle="Fleet-wide vehicle status, telemetry and GPS. The dashboard checks for updates automatically every 15 seconds; Nexular readings arrive on the provider sync schedule. Voltage is shown as voltage, not battery percentage."

/>

<KPIGrid>

<KPICard
title="Devices online"
value={onlineVehicles}
subtitle="Fresh device heartbeat"
icon="📡"
color="green"
/>

<KPICard
title="Devices offline"
value={offlineVehicles}
subtitle="Tracker linked, no recent heartbeat"
icon="📴"
color="red"
/>

<KPICard
title="No tracker"
value={untrackedVehicles}
subtitle="Vehicles awaiting tracker data"
icon="🛵"
color="yellow"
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

<DashboardCard
title="Telemetry sync health"
subtitle="Provider polling, queue progress and recent sync health"
>
{iotLoadError ? (
  <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
    {iotLoadError} The last readings remain visible with their timestamps.
  </p>
) : null}
<div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
  <div><span className="font-semibold text-[#0A1134]">Server API key</span><div className={nexularConfigured ? "mt-1 text-emerald-700" : "mt-1 text-amber-700"}>{nexularConfigured ? "Present · provider auth not verified" : "Missing"}</div></div>
  <div><span className="font-semibold text-[#0A1134]">Mapped trackers</span><div className="mt-1 text-gray-700">{nexularVehicles.length}</div></div>
  <div><span className="font-semibold text-[#0A1134]">Latest sync</span><div className="mt-1 text-gray-700">{latestNexularSyncAt ? new Date(latestNexularSyncAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "Waiting for first sync"}</div></div>
  <div>
    <span className="font-semibold text-[#0A1134]">Sync job</span>
    <div className={nexularSyncStatus?.ok && !nexularSyncIsStale ? "mt-1 text-emerald-700" : "mt-1 text-amber-700"}>
      {!nexularSyncStatus?.lastRunAt ? "No completed run yet" : nexularSyncIsStale ? "No recent provider sync" : nexularSyncStatus.ok ? "Last run succeeded" : "Last run had errors"}
    </div>
    <div className="mt-1 text-xs text-gray-600">
      {nexularSyncStatus?.lastRunAt ? `${nexularSyncStatus.synced || 0} synced · ${nexularSyncStatus.failed || 0} failed · ${formatIoTTime(nexularSyncStatus.lastRunAt)}` : "Waiting for the first scheduled sync"}
    </div>
    {nexularSyncStatus?.remainingMayNeedNextRun ? <div className="mt-1 text-xs font-semibold text-amber-700">More linked devices may need a later run.</div> : null}
    {nexularSyncStatus?.failedVehicleIds?.length ? (
      <div className="mt-1 text-xs text-rose-700">
        Failed vehicle IDs (up to 5): {nexularSyncStatus.failedVehicleIds.slice(0, 5).join(", ")}
      </div>
    ) : null}
    {nexularSyncStatus?.failureReasons && Object.keys(nexularSyncStatus.failureReasons).length ? (
      <div className="mt-1 text-xs text-gray-600">
        Error counts: {Object.entries(nexularSyncStatus.failureReasons).map(([reason, count]) => `${reason} ${Number(count) || 0}`).join(" · ")}
      </div>
    ) : null}
    {nexularSyncStatus?.message ? <div className="mt-1 text-xs text-amber-700">{nexularSyncStatus.message}</div> : null}
  </div>
</div>
{!nexularConfigured ? (
  <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Add the Nexular API key to the EVUDDY server environment. It is never sent to this dashboard. A key being present does not confirm that Nexular accepts it; use the sync job status below to see the latest result.</p>
) : nexularVehicles.length === 0 ? (
  <p className="mt-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">No Nexular trackers are linked yet. Add each device ID to its scooter in Vehicle Management. The scheduled server sync will collect readings automatically.</p>
) : (
  <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">The Nexular server sync runs on a five-minute schedule and reads device status, GPS, voltage, speed and lock state, subject to provider/API capacity. The dashboard checks for saved changes automatically every 15 seconds. Fresh GPS appears green; an older saved fix remains visible in grey and is labeled as last known.</p>
)}
</DashboardCard>

<NexularIntegrationPanel configured={nexularConfigured} vehicles={iotData} onRefresh={() => void loadIotData()} showLinkedTrackers={false} />
<SectionHeader
  title="Fleet map"
  subtitle="Every vehicle with a recorded GPS fix is shown. Select a numbered cluster to inspect each scooter; use the map zoom controls to spread nearby markers apart."
/>

<DashboardCard
  title="Live fleet locations"
  subtitle="Fresh GPS is green; a grey marker means the scooter has a saved last-known position that is no longer current."
>
  <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(260px,1fr)_220px_220px]">
    <input
      value={vehicleSearch}
      onChange={(event) => setVehicleSearch(event.target.value)}
      placeholder="Search vehicle ID, hub, battery or booking"
      aria-label="Search fleet vehicles and map"
      className="h-12 min-w-0 rounded-xl border border-slate-200 bg-white px-4 text-sm"
    />
    <select value={vehicleStatusFilter} onChange={(event) => setVehicleStatusFilter(event.target.value)} aria-label="Filter fleet vehicles" className="h-12 rounded-xl border border-slate-200 bg-white px-4 text-sm">
      <option value="all">All vehicles</option>
      <option value="attention">Needs attention</option>
      <option value="online">Online · fresh GPS</option>
      <option value="offline">Offline / stale</option>
      <option value="no-gps">No GPS position</option>
    </select>
    <select value={vehicleHubFilter} onChange={(event) => setVehicleHubFilter(event.target.value)} aria-label="Filter fleet by hub" className="h-12 rounded-xl border border-slate-200 bg-white px-4 text-sm">
      <option value="all">All hubs</option>
      {availableVehicleHubs.map((hub) => <option key={hub} value={hub}>{hub}</option>)}
      {iotData.some((iot) => !String(iot.currentHub || "").trim()) ? <option value="__unassigned">Unassigned hub</option> : null}
    </select>
  </div>
  <p className="mb-3 text-xs text-slate-500">Showing {filteredIotData.length} of {iotData.length} authorized fleet vehicles and their GPS points.</p>
  <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
    <div className="rounded-2xl bg-slate-50 p-4"><div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Vehicles in view</div><div className="mt-1 text-2xl font-black text-[#0A1134]">{filteredIotData.length}</div></div>
    <div className="rounded-2xl bg-emerald-50 p-4"><div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Fresh GPS</div><div className="mt-1 text-2xl font-black text-emerald-800">{freshVehicleLocations}</div></div>
    <div className="rounded-2xl bg-slate-100 p-4"><div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Last known</div><div className="mt-1 text-2xl font-black text-slate-700">{staleVehicleLocations}</div></div>
    <div className="rounded-2xl bg-amber-50 p-4"><div className="text-xs font-semibold uppercase tracking-wide text-amber-700">No GPS yet</div><div className="mt-1 text-2xl font-black text-amber-800">{noVehicleLocationCount}</div></div>
  </div>
  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm">
    <div className="flex flex-wrap gap-4 text-slate-600">
      <span><span className="mr-2 inline-block h-3 w-3 rounded-full bg-emerald-600" />Fresh scooter GPS</span>
      <span><span className="mr-2 inline-block h-3 w-3 rounded-full bg-slate-500" />Last known scooter GPS</span>
      <span><span className="mr-2 inline-block h-3 w-3 rounded-full bg-blue-600" />Rider phone safety GPS</span>
    </div>
    <div className="flex flex-wrap gap-2 text-xs text-slate-500">
      {riderSafetyLoading ? <span>Loading active rider GPS automatically…</span> : null}
      <span>{iotLoading ? `Loading fleet automatically · ${iotLoadProgress} received` : iotLoadedAt ? `Auto-updated ${formatIoTTime(iotLoadedAt)}` : "Loading fleet automatically…"}</span>
    </div>
  </div>
  {iotLoadError ? <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{iotLoadError} The previous fleet snapshot remains visible.</p> : null}
  <div className="relative overflow-hidden rounded-[24px] border border-slate-200 bg-slate-100">
    <div ref={mapRef} className="h-[420px] w-full sm:h-[520px]" />
    {mapStatus ? (
      <div className="absolute inset-0 flex items-center justify-center bg-white/90 px-6 text-center">
        <div>
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-3xl">🗺️</div>
          <h3 className="text-xl font-black text-[#0A1134]">{mapStatus}</h3>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
            {mapStatus.includes("Google Maps") ? "Check the Maps API key and its domain restrictions." : "Vehicles without coordinates remain visible in the fleet table below. Their positions will appear after a tracker reports GPS."}
          </p>
        </div>
      </div>
    ) : null}
    {!mapStatus ? (
      <div className="absolute left-4 top-4 rounded-xl bg-white/95 px-4 py-3 shadow-lg">
        <p className="text-sm font-bold text-[#0A1134]">Fleet positions</p>
        <p className="text-xs text-slate-600">{validLocations.length} scooter location(s) · {riderSafety.filter((r) => r.hasPhoneGps && Number(r.riderPhoneLat) !== 0 && Number(r.riderPhoneLng) !== 0).length} rider safety point(s)</p>
      </div>
    ) : null}
  </div>
  <p className="mt-3 text-xs text-slate-500">Last dashboard check: {iotLoadedAt ? formatIoTTime(iotLoadedAt) : iotLoading ? `Loading ${iotLoadProgress} vehicles…` : "Waiting for fleet data"}. A position marked “last known” is not live tracking.</p>
  <div className="mt-5 rounded-2xl border border-blue-200 bg-white p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="font-bold text-[#0A1134]">Rider phone GPS · active rides</h3>
        <p className="mt-1 text-xs text-slate-600">Phone locations are separate from Nexular scooter telemetry. This list works even when the map is unavailable.</p>
      </div>
      <button
        type="button"
        onClick={() => void loadRiderSafety()}
        disabled={riderSafetyLoading}
        className="inline-flex h-10 items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 text-sm font-semibold text-blue-900 hover:bg-blue-100 disabled:cursor-wait disabled:opacity-60"
      >
        <RefreshCw size={15} className={riderSafetyLoading ? "animate-spin" : ""} />
        Refresh rider GPS
      </button>
    </div>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      <span>{riderSafety.length} active ride(s)</span>
      <span>{riderSafety.filter((row) => row.hasPhoneGps).length} with saved phone coordinates</span>
      <span>{riderSafety.filter((row) => row.riderPhoneGpsFresh).length} updated within 5 minutes</span>
      {riderSafetyUpdatedAt ? <span>Checked {formatIoTTime(riderSafetyUpdatedAt)}</span> : null}
    </div>
    {riderSafetyError ? <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{riderSafetyError} The last successful location list remains visible.</p> : null}
    {!riderSafetyLoading && !riderSafetyError && riderSafety.length === 0 ? (
      <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">There are no active rides in this hub scope right now.</p>
    ) : null}
    {riderSafety.length > 0 && riderSafety.every((row) => !row.hasPhoneGps) ? (
      <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">Active rides are listed, but none has uploaded phone GPS yet. The rider must use the app during an active ride with device Location enabled, a working data connection, and location permission granted. The app shows an active location notification while tracking.</p>
    ) : null}
    <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
      {riderSafety.filter((row) => !row.hasPhoneGps).map((row) => (
        <article key={row.bookingId} className="min-w-0 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="truncate font-semibold text-slate-900">{row.userName || "Rider"} · {row.bookingId}</p>
          <p className="mt-1 text-xs text-slate-600">{row.vehicleId || "Vehicle not linked"}{row.userPhone ? ` · ${row.userPhone}` : ""}</p>
          <p className="mt-2 text-xs font-semibold text-amber-900">Waiting for the rider app to upload its first phone GPS fix.</p>
        </article>
      ))}
      {riderSafety.filter((row) => row.hasPhoneGps && Number(row.riderPhoneLat) !== 0 && Number(row.riderPhoneLng) !== 0).map((row) => {
        const latitude = Number(row.riderPhoneLat);
        const longitude = Number(row.riderPhoneLng);
        const mapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
        return (
          <article key={row.bookingId} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-900">{row.userName || "Rider"} · {row.bookingId}</p>
                <p className="mt-1 text-xs text-slate-600">{row.vehicleId || "Vehicle not linked"}{row.userPhone ? ` · ${row.userPhone}` : ""}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${row.riderPhoneGpsFresh ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
                {row.riderPhoneGpsFresh ? "Fresh phone GPS" : "Last known · stale"}
              </span>
            </div>
            <p className="mt-2 break-all font-mono text-xs text-slate-700">{latitude.toFixed(6)}, {longitude.toFixed(6)}</p>
            <p className="mt-1 text-xs text-slate-600">
              Updated {formatIoTTime(row.riderPhoneUpdatedAt)}
              {row.riderPhoneGpsAgeSeconds != null ? ` · ${Math.floor(row.riderPhoneGpsAgeSeconds / 60)}m ${row.riderPhoneGpsAgeSeconds % 60}s ago` : ""}
              {row.riderPhoneAccuracyM ? ` · ±${Math.round(row.riderPhoneAccuracyM)} m` : ""}
            </p>
            <a href={mapsUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-800 underline">Open location in Google Maps <ExternalLink size={12} /></a>
          </article>
        );
      })}
    </div>
  </div>
</DashboardCard>

<SectionHeader

title="Live Vehicle Status"

subtitle="Latest synchronized vehicle telemetry and EVUDDY booking state."

/>

<DashboardCard

title="Vehicle Tracking"

subtitle="Every vehicle in your authorized fleet, including scooters without an installed tracker."

>

  <p className="mb-3 text-xs text-slate-500">Table page {vehicleTablePage} of {vehicleTablePageCount} · showing {filteredIotData.length ? (vehicleTablePage - 1) * vehicleTablePageSize + 1 : 0}–{Math.min(vehicleTablePage * vehicleTablePageSize, filteredIotData.length)} of {filteredIotData.length} matching vehicles{iotLoading ? ` · loading ${iotLoadProgress}…` : iotLoadedAt ? ` · auto-updated ${formatIoTTime(iotLoadedAt)}` : ""}.</p>

  <div className="overflow-x-auto rounded-3xl">

<table className="min-w-full">

<thead>

<tr className="bg-pink-50 border-b border-pink-100">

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
Battery & voltage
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

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Remote lock
</th>

</tr>

</thead>

<tbody>

{filteredIotData.length===0 ? (

<tr>

<td
colSpan={12}
className="py-16 text-center text-gray-500 font-medium"
>

{iotLoading ? `Loading fleet vehicles… ${iotLoadProgress} received.` : iotData.length === 0 ? "No fleet vehicles are available to this account." : "No vehicles match these filters."}

</td>

</tr>

) : (

visibleVehicleRows.map((iot)=>(

<tr
key={iot._id}
className="
border-b
border-pink-50
hover:bg-pink-50/40
transition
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

{iot.batteryPercentage != null && <div className="w-28 h-3 rounded-full bg-gray-200 overflow-hidden">

<div
className="h-full rounded-full bg-gradient-to-r from-[#D6006E] via-[#FF165E] to-[#FF5556]"
style={{
  width: `${iot.batteryPercentage == null ? 0 : Math.min(
    100,
    Math.max(0, Number(iot.batteryPercentage))
  )}%`,
}}
/>

</div>}

<div className="text-center">

<span className="font-bold text-[#0A1134]">

{iot.batteryPercentage == null ? (iot.nexularDeviceLinked ? "SOC not provided by Nexular" : "No live reading") : `${iot.batteryPercentage}%`}

</span>

{iot.batteryPercentage != null && <div className="text-xs text-gray-500">{iot.batteryReadingSource === "BATTERYSMART_API" ? "BatterySmart" : iot.batteryReadingSource === "STAFF_SWAP" ? "Staff entered at swap" : iot.batteryReadingSource === "RIDER_PHOTO" ? "Rider photo evidence" : iot.batteryReadingSource === "STAFF_INSPECTION" ? "Staff inspection" : "Authenticated battery telemetry"}{iot.batteryReadingAt ? ` · ${formatIoTTime(iot.batteryReadingAt)}` : ""}</div>}

{iot.nexularExternalBatteryVoltage != null && <div className="mt-1 text-xs text-gray-600">External supply {Number(iot.nexularExternalBatteryVoltage).toFixed(2)} V</div>}

{iot.nexularInternalBatteryVoltage != null && <div className="text-xs text-gray-500">Tracker battery {Number(iot.nexularInternalBatteryVoltage).toFixed(2)} V</div>}

{iot.nexularPowerUpdatedAt && <div className="text-xs text-gray-500">Reading {formatIoTTime(iot.nexularPowerUpdatedAt)}</div>}

{iot.batteryPercentage != null && Number(iot.batteryPercentage) < 20 && (

<div className="mt-1 text-xs font-bold text-red-600">

⚠ Low Battery

</div>

)}

</div>

</div>

</td>

<td className="px-6 py-5 text-center">
{iot.currentLat ?? "—"}
{iot.locationAt && <div className="mt-1 text-xs text-gray-500">{formatIoTTime(iot.locationAt)}</div>}
</td>

<td className="px-6 py-5 text-center">
{iot.currentLng ?? "—"}
{(iot.altitudeMeters != null || iot.hdop != null || iot.satellitesUsed != null) && <div className="mt-1 text-xs text-gray-500">{iot.altitudeMeters == null ? "" : `${Number(iot.altitudeMeters).toFixed(0)} m`}{iot.hdop == null ? "" : ` · HDOP ${Number(iot.hdop).toFixed(1)}`}{iot.satellitesUsed == null ? "" : ` · ${iot.satellitesUsed} sats`}</div>}
</td>

<td className="px-6 py-5 text-center">
{getLockStatus(iot.lockStatus)==="LOCKED"&&(
<StatusBadge status="active"/>
)}

{getLockStatus(iot.lockStatus)==="UNLOCKED"&&(
<StatusBadge status="warning"/>
)}
{iot.nexularLockUpdatedAt && <div className="mt-1 text-xs text-gray-500">{formatIoTTime(iot.nexularLockUpdatedAt)}</div>}

</td>

<td className="px-6 py-5 text-center">

{hasFreshVehicleGps(iot) ? <StatusBadge status="active"/> : <StatusBadge status="inactive"/>}
<div className="mt-1 text-xs text-gray-600">{hasFreshVehicleGps(iot) ? "Fresh GPS" : hasVehicleCoordinates(iot) ? "Last-known GPS · stale" : "No GPS position"}</div>

{iot.nexularDeviceStatus && <div className="mt-1 text-xs text-gray-600">Tracker: {iot.nexularDeviceStatus}</div>}
{iot.nexularDeviceStatusAt && <div className="text-xs text-gray-500">{formatIoTTime(iot.nexularDeviceStatusAt)}</div>}
{iot.speedKmh != null && <div className="mt-1 text-xs text-gray-600">{Number(iot.speedKmh).toFixed(1)} km/h{iot.directionDegrees == null ? "" : ` · ${Number(iot.directionDegrees).toFixed(0)}°`}</div>}
{iot.nexularDeviceLinked && iot.nexularGeolocationAt && iot.locationFresh === false && <div className="mt-1 text-xs font-semibold text-amber-700">Cached GPS fix{iot.nexularPositionHeld ? " · held" : ""}{Number(iot.nexularFixAgeSeconds || 0) > 0 ? ` · ${Number(iot.nexularFixAgeSeconds).toFixed(0)}s old` : ""}</div>}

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
{iot.nexularVehicleStatus && <div className="mt-1 text-xs text-gray-500">Device state: {iot.nexularVehicleStatus}{iot.nexularVehicleStatusAt ? ` · ${formatIoTTime(iot.nexularVehicleStatusAt)}` : ""}</div>}

</td>

<td className="px-6 py-5 text-center">
{iot.updatedAt
  ? formatIoTTime(iot.updatedAt)
  : "No device ping recorded"}
</td>

<td className="px-4 py-5 text-center">
{iot.nexularDeviceLinked ? (
  <div className="flex min-w-36 flex-col items-center gap-2">
    <div className="flex gap-2">
      <button
        type="button"
        disabled={!nexularConfigured || lockCommandBusy === iot.vehicleId || getLockStatus(iot.lockStatus) === "LOCKED"}
        onClick={() => void sendLockCommand(iot, true)}
        className="rounded-lg bg-[#0A1134] px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
        title="During a ride, enter the return OTP after the rider returns to the yard."
      >
        {lockCommandBusy === iot.vehicleId ? "Working…" : "Lock"}
      </button>
      <button
        type="button"
        disabled={!nexularConfigured || lockCommandBusy === iot.vehicleId || iot.vehicleStatus === "In Ride" || getLockStatus(iot.lockStatus) === "UNLOCKED"}
        onClick={() => void sendLockCommand(iot, false)}
        className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
        title="Remote unlocking is unavailable while the scooter is in ride."
      >
        Unlock
      </button>
    </div>
    <span className="max-w-48 text-xs text-slate-600">
      {lockCommandMessage[iot.vehicleId] || (nexularConfigured
        ? `${iot.nexularLockCommandStatus || "No command"}${iot.nexularLockCommandDesired ? ` · ${iot.nexularLockCommandDesired.toLowerCase()}` : ""}`
        : "Server key not configured")}
    </span>
    {iot.nexularLockCommandUpdatedAt && <span className="text-[10px] text-slate-400">{formatIoTTime(iot.nexularLockCommandUpdatedAt)}</span>}
  </div>
) : <span className="text-xs text-slate-400">No Nexular device</span>}
</td>

</tr>

))

)}

</tbody>

</table>

</div>

<div className="mt-5 flex flex-col items-center gap-3">
  <p className="text-center text-xs text-slate-500">{iotLoading ? `Loading all authorized fleet pages automatically… ${iotLoadProgress} vehicles received so far.` : `All ${iotData.length} authorized vehicles are loaded; the table displays ${vehicleTablePageSize} at a time and nearby GPS positions are grouped on the map.`}</p>
  {filteredIotData.length > vehicleTablePageSize ? (
    <div className="flex items-center gap-3 text-sm">
      <button type="button" onClick={() => setVehicleTablePage((page) => Math.max(1, page - 1))} disabled={vehicleTablePage <= 1} className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 disabled:opacity-40">Previous</button>
      <span className="text-slate-600">Page {vehicleTablePage} of {vehicleTablePageCount} · {filteredIotData.length} vehicles</span>
      <button type="button" onClick={() => setVehicleTablePage((page) => Math.min(vehicleTablePageCount, page + 1))} disabled={vehicleTablePage >= vehicleTablePageCount} className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 disabled:opacity-40">Next</button>
    </div>
  ) : null}
</div>

</DashboardCard>

<SectionHeader
title="Current Device Alerts"
subtitle="Alerts are shown only when backed by a device reading received within the last 15 minutes."
/>

<DashboardCard
title="Current alerts"
subtitle="Latest active device alerts"
>

  <div className="overflow-x-auto rounded-3xl">

<table className="min-w-full">

<thead>

<tr className="bg-pink-50 border-b border-pink-100">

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

{iotData.filter((iot)=>iot.alertType && isFreshDevicePing(iot.updatedAt)).length===0 ? (

<tr>

<td
colSpan={6}
className="py-16 text-center text-gray-500 font-medium"
>

No current device alerts.

</td>

</tr>

) : (

iotData
.filter((iot)=>iot.alertType && isFreshDevicePing(iot.updatedAt))
.map((iot)=>(

<tr
key={iot._id}
className="
border-b
border-pink-50
hover:bg-pink-50/40
transition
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
{iot.currentLat ?? "—"}
</td>

<td className="px-6 py-5 text-center">
{iot.currentLng ?? "—"}
</td>

<td className="px-6 py-5 text-center">
{formatIoTTime(iot.updatedAt)}
</td>

</tr>

))

)}

</tbody>

</table>

</div>

</DashboardCard>

<SectionHeader
title="Live Device Readings"
subtitle="Current readings from devices that pinged within the last 15 minutes."
/>

<DashboardCard
title="Latest telemetry"
subtitle="Old snapshots are treated as offline and are not presented as current events."
>
  <div className="divide-y divide-pink-100">

{iotData.filter((iot) => isFreshDevicePing(iot.updatedAt)).length === 0 ? (
  <p className="px-6 py-10 text-center text-sm font-medium text-slate-500">
    No device has pinged in the last 15 minutes. No recent telemetry to show.
  </p>
) : iotData.filter((iot) => isFreshDevicePing(iot.updatedAt)).slice(0,10).map((iot)=>{

const battery=Number(iot.batteryPercentage||0);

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

else if(battery<=20){

icon="🔋";
bg="bg-yellow-100";
title=`${iot.vehicleId} Low Battery`;
description=`Battery level is ${battery}%.`;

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

{formatIoTTime(iot.updatedAt)}

</span>

</div>

);

})}

</div>

</DashboardCard>

</PageContainer>

);

}
