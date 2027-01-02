"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Repeat2, BatteryCharging, Bike } from "lucide-react";
import { startOpsPoll } from "@/lib/opsPoll";

import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import DashboardCard from "../DashboardUI/DashboardCard";
import DashboardActions from "../DashboardUI/DashboardActions";
import StatusBadge from "../DashboardUI/StatusBadge";
import RiderSwapReportsPanel from "./RiderSwapReportsPanel";

type Battery = {
  _id: string;
  batteryId: string;
  hubId?: string;
  hubName?: string;
  vehicleId?: string;
  chargePercentage?: number;
  status?: string;
};

type Vehicle = {
  _id: string;
  vehicleId: string;
  registrationNumber?: string;
  currentHub?: string;
  vehicleStatus?: string;
  currentBatteryId?: string;
  batteryPercentage?: number;
};

type Swap = {
  _id: string;
  swapId: string;
  hubId?: string;
  hubName?: string;
  vehicleId?: string;
  batteryOutId?: string;
  batteryInId?: string;
  batteryOutPercentage?: number;
  batteryInPercentage?: number;
  batteryReadingsObservedAt?: string;
  batteryReadingsSource?: string;
  bookingId?: string;
  odometerKm?: number;
  batteryOutPhotoUrl?: string;
  batteryInPhotoUrl?: string;
  meterPhotoUrl?: string;
  staffId?: string;
  remarks?: string;
  status?: string;
  createdAt?: string;
};

const createSwapId = () => `SWAP-${Date.now()}`;

const emptyForm = {
  swapId: createSwapId(),
  hubId: "",
  hubName: "",
  vehicleId: "",
  batteryOutId: "",
  batteryInId: "",
  batteryOutPercentage: "",
  batteryInPercentage: "",
  odometerKm: "",
};

const fieldClass =
  "mt-2 h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm outline-none focus:border-emerald-500";

function statusTone(status?: string): "active" | "warning" | "danger" | "inactive" {
  if (status === "COMPLETED") return "active";
  if (status === "PENDING") return "warning";
  if (status === "FAILED") return "danger";
  return "inactive";
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">{label}</span>
      {children}
    </label>
  );
}

export default function BatterySwapDashboard() {
  const [swaps, setSwaps] = useState<Swap[]>([]);
  const [batteries, setBatteries] = useState<Battery[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [formData, setFormData] = useState(emptyForm);
  const [batteryOutPhoto, setBatteryOutPhoto] = useState<File | null>(null);
  const [batteryInPhoto, setBatteryInPhoto] = useState<File | null>(null);
  const [meterPhoto, setMeterPhoto] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [editingSwap, setEditingSwap] = useState<Swap | null>(null);
  const swapCursorRef = useRef("");
  const loadingMoreSwapsRef = useRef(false);
  const [hasMoreSwaps, setHasMoreSwaps] = useState(false);
  const [loadingMoreSwaps, setLoadingMoreSwaps] = useState(false);
  const [swapSummary, setSwapSummary] = useState<{ total?: number; completed?: number; pending?: number }>({});
  const [inventorySummary, setInventorySummary] = useState<{ ready?: number }>({});
  const [fleetSummary, setFleetSummary] = useState<{ total?: number }>({});

  const fetchAll = async (appendSwaps = false) => {
    if (appendSwaps && (!swapCursorRef.current || loadingMoreSwapsRef.current)) return;
    if (appendSwaps) {
      loadingMoreSwapsRef.current = true;
      setLoadingMoreSwaps(true);
    }
    try {
      const swapParams = new URLSearchParams({ limit: "100" });
      if (appendSwaps) swapParams.set("cursor", swapCursorRef.current);
      const [swapRes, batteryRes, vehicleRes] = await Promise.all([
        fetch(`/api/battery-swaps?${swapParams.toString()}`, { cache: "no-store" }),
        fetch("/api/batteries", { cache: "no-store" }),
        fetch("/api/vehicles", { cache: "no-store" }),
      ]);
      const [swapData, batteryData, vehicleData] = await Promise.all([
        swapRes.json(),
        batteryRes.json(),
        vehicleRes.json(),
      ]);
      if (!swapRes.ok || swapData.success === false) throw new Error("Unable to load swap history.");
      if (!batteryRes.ok || batteryData.success === false) throw new Error("Unable to load battery inventory.");
      if (!vehicleRes.ok || vehicleData.success === false) throw new Error("Unable to load fleet options.");

      const nextSwaps = Array.isArray(swapData.data) ? swapData.data : [];
      setSwaps((current) => {
        if (appendSwaps) {
          const seen = new Set(current.map((row) => row._id));
          return [...current, ...nextSwaps.filter((row: Swap) => !seen.has(row._id))];
        }
        const seen = new Set(nextSwaps.map((row: Swap) => row._id));
        return [...nextSwaps, ...current.filter((row) => !seen.has(row._id))];
      });
      if (appendSwaps || !swapCursorRef.current) {
        swapCursorRef.current = String(swapData.pagination?.nextCursor || "");
      }
      setHasMoreSwaps(Boolean(swapData.pagination?.hasMore));
      if (swapData.summary) setSwapSummary(swapData.summary);
      const inventoryRows = Array.isArray(batteryData.data) ? batteryData.data : [];
      const fittedRows = Array.isArray(batteryData.vehiclePacks) ? batteryData.vehiclePacks : [];
      const uniqueBatteries = new Map<string, Battery>();
      [...inventoryRows, ...fittedRows].forEach((battery: Battery) => {
        const key = String(battery.batteryId || "").trim().toUpperCase();
        if (key && !uniqueBatteries.has(key)) uniqueBatteries.set(key, battery);
      });
      setBatteries(Array.from(uniqueBatteries.values()));
      setInventorySummary(batteryData.summary || {});
      setFleetSummary(vehicleData.summary || {});
      setVehicles(Array.isArray(vehicleData.data) ? vehicleData.data : []);
    } catch (error) {
      console.error("BATTERY SWAP DASHBOARD LOAD ERROR:", error);
    } finally {
      if (appendSwaps) {
        loadingMoreSwapsRef.current = false;
        setLoadingMoreSwaps(false);
      }
    }
  };

  useEffect(() => {
    void fetchAll();
    return startOpsPoll(fetchAll);
  }, []);

  const stats = useMemo(() => {
    const hubKeyword = formData.hubName.trim().toLowerCase();
    const hubVehicles = hubKeyword
      ? vehicles.filter((vehicle) => String(vehicle.currentHub || "").toLowerCase().includes(hubKeyword))
      : vehicles;
    return {
      total: Number(swapSummary.total ?? swaps.length),
      completed: Number(swapSummary.completed ?? swaps.filter((s) => s.status === "COMPLETED").length),
      pending: Number(swapSummary.pending ?? swaps.filter((s) => s.status === "PENDING").length),
      readyBatteries: Number(inventorySummary.ready ?? batteries.filter((b) => b.status === "READY").length),
      scooters: hubKeyword ? hubVehicles.length : Number(fleetSummary.total ?? vehicles.length),
    };
  }, [swaps, batteries, vehicles, formData.hubName, swapSummary, inventorySummary, fleetSummary]);

  const filteredSwaps = swaps.filter((swap) => {
    const keyword = search.toLowerCase();
    const matchesSearch =
      swap.swapId?.toLowerCase().includes(keyword) ||
      swap.vehicleId?.toLowerCase().includes(keyword) ||
      swap.batteryOutId?.toLowerCase().includes(keyword) ||
      swap.batteryInId?.toLowerCase().includes(keyword) ||
      swap.hubName?.toLowerCase().includes(keyword) ||
      swap.staffId?.toLowerCase().includes(keyword);
    const matchesStatus = statusFilter === "ALL" || swap.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const handleChange = (field: keyof typeof emptyForm, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleVehicleChange = (vehicleId: string) => {
    const vehicle = vehicles.find((v) => v.vehicleId === vehicleId);
    const currentPackId = String(vehicle?.currentBatteryId || "").trim().toUpperCase();
    if (vehicle && currentPackId && !batteries.some((battery) => String(battery.batteryId || "").toUpperCase() === currentPackId)) {
      setBatteries((current) => [
        ...current,
        {
          _id: `vehicle-pack-${vehicle.vehicleId}`,
          batteryId: currentPackId,
          vehicleId: vehicle.vehicleId,
          hubName: vehicle.currentHub || "",
          chargePercentage: Number(vehicle.batteryPercentage || 0),
          status: "IN-VEHICLE",
        },
      ]);
    }
    setFormData((prev) => ({
      ...prev,
      vehicleId,
      hubName: vehicle?.currentHub || prev.hubName,
      batteryOutId: vehicle?.currentBatteryId || prev.batteryOutId,
      batteryOutPercentage: "",
      batteryInPercentage: "",
    }));
  };

  const handleBatteryInChange = (batteryId: string) => {
    const battery = batteries.find((b) => b.batteryId === batteryId);
    setFormData((prev) => ({
      ...prev,
      batteryInId: batteryId,
      batteryInPercentage: "",
      hubId: battery?.hubId || prev.hubId,
      hubName: battery?.hubName || prev.hubName,
    }));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setMessage("");
    if (formData.batteryOutId === formData.batteryInId) {
      setMessage("Battery in and battery out cannot be the same pack.");
      setLoading(false);
      return;
    }
    const batteryOutPercentage = Number(formData.batteryOutPercentage);
    const batteryInPercentage = Number(formData.batteryInPercentage);
    if (
      formData.batteryOutPercentage === "" ||
      formData.batteryInPercentage === "" ||
      !Number.isFinite(batteryOutPercentage) || batteryOutPercentage < 0 || batteryOutPercentage > 100 ||
      !Number.isFinite(batteryInPercentage) || batteryInPercentage < 0 || batteryInPercentage > 100
    ) {
      setMessage("Enter the charge readings shown for both packs during this swap.");
      setLoading(false);
      return;
    }
    if (!batteryOutPhoto || !batteryInPhoto || !meterPhoto) {
      setMessage("Add photos of the outgoing pack, incoming pack, and scooter meter to keep swap evidence with the rider booking.");
      setLoading(false);
      return;
    }
    const odometerKm = Number(formData.odometerKm);
    if (formData.odometerKm.trim() === "" || !Number.isFinite(odometerKm) || odometerKm < 0) {
      setMessage("Enter the scooter odometer reading shown on its meter.");
      setLoading(false);
      return;
    }
    if ([batteryOutPhoto, batteryInPhoto, meterPhoto].some((file) => file.size > 5 * 1024 * 1024)) {
      setMessage("Each evidence photo must be 5 MB or smaller.");
      setLoading(false);
      return;
    }
    const body = new FormData();
    Object.entries({
      ...formData,
      status: "COMPLETED",
      batteryInPercentage: String(batteryInPercentage),
      batteryOutPercentage: String(batteryOutPercentage),
    }).forEach(([key, value]) => body.set(key, String(value)));
    body.set("batteryOutPhoto", batteryOutPhoto);
    body.set("batteryInPhoto", batteryInPhoto);
    body.set("meterPhoto", meterPhoto);
    const res = await fetch("/api/battery-swaps", {
      method: "POST",
      body,
    });
    const data = await res.json();
    if (!data.success) {
      setMessage(String(data.message || "Battery swap save failed."));
      setLoading(false);
      return;
    }
    setMessage("Swap recorded. Pack inventory, scooter charge, and the live booking are updated.");
    setFormData({ ...emptyForm, swapId: createSwapId() });
    setBatteryOutPhoto(null);
    setBatteryInPhoto(null);
    setMeterPhoto(null);
    await fetchAll();
    setLoading(false);
  };

  const deleteSwap = async (id: string) => {
    if (!confirm("Delete this swap log?")) return;
    const res = await fetch(`/api/battery-swaps/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!data.success) {
      setMessage(String(data.message || "Completed swaps cannot be deleted."));
      return;
    }
    void fetchAll();
  };

  const verifyRiderSwap = async (id: string) => {
    if (!confirm("Verify these rider photos and pack readings, then update the battery inventory to match?")) return;
    const res = await fetch(`/api/battery-swaps/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify-rider-report" }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setMessage(String(data.message || "Rider swap verification failed."));
      return;
    }
    setMessage(String(data.message || "Rider swap verified and inventory updated."));
    await fetchAll();
  };

  const saveSwap = async () => {
    if (!editingSwap) return;
    const res = await fetch(`/api/battery-swaps/${editingSwap._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        staffId: editingSwap.staffId,
        remarks: editingSwap.remarks,
      }),
    });
    const data = await res.json();
    if (data.success) {
      setEditingSwap(null);
      void fetchAll();
    }
  };

  return (
    <PageContainer>
      <DashboardHeader
        title="Battery swap"
        subtitle="Review rider photo reports or record a staff swap. Rider reports stay pending until pack IDs are verified against inventory."
      />

      <RiderSwapReportsPanel />

      <KPIGrid>
        <KPICard title="Swaps" value={String(stats.total)} subtitle="Logged" icon={<Repeat2 size={22} />} color="blue" />
        <KPICard title="Completed" value={String(stats.completed)} subtitle="Inventory updated" icon={<Repeat2 size={22} />} color="green" />
        <KPICard title="Ready packs" value={String(stats.readyBatteries)} subtitle="Available to fit" icon={<BatteryCharging size={22} />} color="yellow" />
        <KPICard title="Scooters" value={String(stats.scooters)} subtitle={formData.hubName ? "On this hub list" : "Fleet"} icon={<Bike size={22} />} color="purple" />
      </KPIGrid>

      <DashboardCard title="Record a swap" subtitle="Select the scooter first so Battery Out fills from the pack currently fitted.">
        <form onSubmit={handleSubmit} className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <Field label="Swap ID">
            <input className={fieldClass} value={formData.swapId} required onChange={(e) => handleChange("swapId", e.target.value)} />
          </Field>
          <Field label="Vehicle">
            <select className={fieldClass} value={formData.vehicleId} required onChange={(e) => handleVehicleChange(e.target.value)}>
              <option value="">Select vehicle</option>
              {vehicles.map((vehicle) => (
                <option key={vehicle._id} value={vehicle.vehicleId}>
                  {vehicle.vehicleId} · {vehicle.registrationNumber || "no plate"} · {vehicle.vehicleStatus || ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Hub">
            <input className={fieldClass} value={formData.hubName} placeholder="Filled from vehicle or pack" onChange={(e) => handleChange("hubName", e.target.value)} />
          </Field>
          <Field label="Battery out">
            <select className={fieldClass} value={formData.batteryOutId} required onChange={(e) => handleChange("batteryOutId", e.target.value)}>
              <option value="">Pack coming off the scooter</option>
              {batteries
                .filter((battery) => {
                  if (formData.vehicleId) {
                    return battery.batteryId === formData.batteryOutId || battery.vehicleId === formData.vehicleId;
                  }
                  return battery.status === "IN-VEHICLE";
                })
                .map((battery) => (
                  <option key={battery._id} value={battery.batteryId}>
                    {battery.batteryId} · {battery.chargePercentage == null ? "no last reading" : `${battery.chargePercentage}% last recorded`}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Battery in">
            <select className={fieldClass} value={formData.batteryInId} required onChange={(e) => handleBatteryInChange(e.target.value)}>
              <option value="">Charged READY pack</option>
              {batteries
                .filter((battery) => battery.status === "READY" && battery.batteryId !== formData.batteryOutId)
                .map((battery) => (
                  <option key={battery._id} value={battery.batteryId}>
                    {battery.batteryId} · {battery.chargePercentage == null ? "no last reading" : `${battery.chargePercentage}% last recorded`}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Outgoing pack charge % (at swap)">
            <input className={fieldClass} type="number" min={0} max={100} required value={formData.batteryOutPercentage} placeholder="Read from BatterySmart" onChange={(e) => handleChange("batteryOutPercentage", e.target.value)} />
          </Field>
          <Field label="Incoming pack charge % (at swap)">
            <input className={fieldClass} type="number" min={0} max={100} required value={formData.batteryInPercentage} placeholder="Read from BatterySmart" onChange={(e) => handleChange("batteryInPercentage", e.target.value)} />
          </Field>
          <Field label="Scooter odometer (km)">
            <input className={fieldClass} type="number" min={0} step="0.1" required value={formData.odometerKm} placeholder="Shown on the scooter meter" onChange={(e) => handleChange("odometerKm", e.target.value)} />
          </Field>
          <Field label="Outgoing battery photo (required)">
            <input className={fieldClass} type="file" accept="image/*" capture="environment" required onChange={(e) => setBatteryOutPhoto(e.target.files?.[0] || null)} />
          </Field>
          <Field label="Incoming battery photo (required)">
            <input className={fieldClass} type="file" accept="image/*" capture="environment" required onChange={(e) => setBatteryInPhoto(e.target.files?.[0] || null)} />
          </Field>
          <Field label="Scooter meter photo (required)">
            <input className={fieldClass} type="file" accept="image/*" capture="environment" required onChange={(e) => setMeterPhoto(e.target.files?.[0] || null)} />
          </Field>
          <p className="text-xs leading-5 text-slate-500 md:col-span-2 xl:col-span-3">Keep the pack label, charge display, and scooter odometer visible. These photos are stored against the active booking and swap log.</p>
          <div className="flex items-end gap-3 md:col-span-2 xl:col-span-3">
            <button type="submit" disabled={loading} className="h-12 rounded-2xl bg-[#0F172A] px-6 text-sm font-bold text-white disabled:opacity-60">
              {loading ? "Saving..." : "Complete swap"}
            </button>
            {message ? <p className="text-sm font-semibold text-emerald-800">{message}</p> : null}
          </div>
        </form>
      </DashboardCard>

      <div className="mt-8 mb-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid w-full gap-3 md:grid-cols-2 lg:max-w-xl">
          <input
            className={fieldClass}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search swap, vehicle, pack or hub"
          />
          <select className={fieldClass} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">All statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="PENDING">Pending</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>
        <DashboardActions
          filename="BatterySwaps.csv"
          rows={filteredSwaps.map((s) => ({
            SwapID: s.swapId,
            Vehicle: s.vehicleId,
            Hub: s.hubName || s.hubId,
            BatteryOut: s.batteryOutId,
            BatteryIn: s.batteryInId,
            BatteryOutChargeAtSwap: s.batteryOutPercentage,
            BatteryInChargeAtSwap: s.batteryInPercentage,
            Booking: s.bookingId,
            OdometerKm: s.odometerKm,
            BatteryOutPhoto: s.batteryOutPhotoUrl,
            BatteryInPhoto: s.batteryInPhotoUrl,
            MeterPhoto: s.meterPhotoUrl,
            ChargeReadingSource: s.batteryReadingsSource,
            ChargeReadingTime: s.batteryReadingsObservedAt,
            Staff: s.staffId,
            Status: s.status,
            When: s.createdAt,
          }))}
          onRefresh={() => void fetchAll()}
        />
      </div>

      <DashboardCard title="Swap log" subtitle="Completed swaps cannot delete inventory. Edit only staff / remarks.">
        <div className="overflow-x-auto">
          <table className="min-w-[1120px] w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-left text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
                <th className="sticky top-0 bg-white px-4 py-3">Swap</th>
                <th className="sticky top-0 bg-white px-4 py-3">Vehicle</th>
                <th className="sticky top-0 bg-white px-4 py-3">Hub</th>
                <th className="sticky top-0 bg-white px-4 py-3">Out</th>
                <th className="sticky top-0 bg-white px-4 py-3">In</th>
                <th className="sticky top-0 bg-white px-4 py-3">Charge at swap</th>
                <th className="sticky top-0 bg-white px-4 py-3">Photo evidence</th>
                <th className="sticky top-0 bg-white px-4 py-3">Staff</th>
                <th className="sticky top-0 bg-white px-4 py-3">Status</th>
                <th className="sticky top-0 bg-white px-4 py-3">When</th>
                <th className="sticky top-0 bg-white px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredSwaps.length === 0 ? (
                <tr>
                  <td className="px-4 py-10 text-slate-500" colSpan={11}>
                    No swaps recorded yet.
                  </td>
                </tr>
              ) : (
                filteredSwaps.map((swap) => (
                  <tr key={swap._id} className="border-t border-slate-100">
                    <td className="whitespace-nowrap px-4 py-3.5 align-middle font-semibold text-slate-900">
                      {swap.swapId || "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-middle text-slate-600">
                      {swap.vehicleId || "—"}
                    </td>
                    <td className="max-w-[10rem] truncate px-4 py-3.5 align-middle text-slate-600">
                      {swap.hubName || swap.hubId || "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-middle text-slate-600">
                      {swap.batteryOutId || "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-middle text-slate-600">
                      {swap.batteryInId || "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-middle text-slate-600">
                      Out {swap.batteryOutPercentage ?? "—"}% → In {swap.batteryInPercentage ?? "—"}%
                      <span className="mt-1 block text-[10px] text-slate-500">
                        {swap.batteryReadingsSource === "BATTERYSMART_API" ? "BatterySmart feed" : swap.batteryReadingsSource === "STAFF_SWAP" ? "Staff entered at swap" : swap.batteryReadingsSource === "RIDER_PHOTO" ? "Rider photo report · pending verification" : "Reading source unknown"}
                        {swap.batteryReadingsObservedAt ? ` · ${new Date(swap.batteryReadingsObservedAt).toLocaleString("en-IN")}` : ""}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 align-middle text-slate-600">
                      <div className="flex items-center gap-1.5">
                        {[swap.batteryOutPhotoUrl, swap.batteryInPhotoUrl, swap.meterPhotoUrl].filter(Boolean).map((url, index) => (
                          <a key={`${swap._id}-evidence-${index}`} href={url} target="_blank" rel="noreferrer" title={["Outgoing pack", "Incoming pack", "Scooter meter"][index]} className="overflow-hidden rounded-md border border-slate-200">
                            <img src={url} alt={["Outgoing pack", "Incoming pack", "Scooter meter"][index]} className="h-10 w-12 object-cover" loading="lazy" />
                          </a>
                        ))}
                        {!swap.batteryOutPhotoUrl && !swap.batteryInPhotoUrl && !swap.meterPhotoUrl ? <span>Not captured</span> : null}
                      </div>
                      <span className="mt-1 block text-[10px] text-slate-500">{swap.bookingId || "No active booking"}{swap.odometerKm != null ? ` · ${swap.odometerKm} km` : ""}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-middle text-slate-600">
                      {swap.staffId || "—"}
                    </td>
                    <td className="px-4 py-3.5 align-middle">
                      <StatusBadge status={statusTone(swap.status)} label={swap.status || "—"} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-middle text-slate-500">
                      {swap.createdAt ? new Date(swap.createdAt).toLocaleString("en-IN") : "—"}
                    </td>
                    <td className="px-4 py-3.5 align-middle">
                      <div className="flex justify-end gap-2 whitespace-nowrap">
                        {swap.status === "PENDING" && swap.batteryReadingsSource === "RIDER_PHOTO" ? (
                          <button type="button" onClick={() => void verifyRiderSwap(swap._id)} className="h-9 rounded-xl bg-emerald-50 px-3 text-xs font-bold text-emerald-700">
                            Verify & update packs
                          </button>
                        ) : null}
                        <button type="button" onClick={() => setEditingSwap({ ...swap })} className="h-9 rounded-xl bg-sky-50 px-3 text-xs font-bold text-sky-700">
                          Edit
                        </button>
                        <button type="button" onClick={() => void deleteSwap(swap._id)} className="h-9 rounded-xl bg-rose-50 px-3 text-xs font-bold text-rose-700">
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
        {hasMoreSwaps ? (
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              disabled={loadingMoreSwaps}
              onClick={() => void fetchAll(true)}
              className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 disabled:opacity-60"
            >
              {loadingMoreSwaps ? "Loading…" : "Load older swaps"}
            </button>
          </div>
        ) : null}
      </DashboardCard>

      {editingSwap ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-lg rounded-[28px] bg-white p-8 shadow-2xl">
            <h2 className="text-2xl font-black text-slate-900">Edit {editingSwap.swapId}</h2>
            <p className="mt-2 text-sm text-slate-500">Pack IDs stay as recorded. Only staff and remarks can change.</p>
            <div className="mt-6 grid gap-4">
              <Field label="Staff">
                <input className={fieldClass} value={editingSwap.staffId || ""} onChange={(e) => setEditingSwap({ ...editingSwap, staffId: e.target.value })} />
              </Field>
              <Field label="Remarks">
                <input className={fieldClass} value={editingSwap.remarks || ""} onChange={(e) => setEditingSwap({ ...editingSwap, remarks: e.target.value })} />
              </Field>
            </div>
            <div className="mt-8 flex justify-end gap-3">
              <button type="button" onClick={() => setEditingSwap(null)} className="h-11 rounded-2xl border border-slate-200 px-5 text-sm font-bold">
                Cancel
              </button>
              <button type="button" onClick={() => void saveSwap()} className="h-11 rounded-2xl bg-[#0F172A] px-6 text-sm font-bold text-white">
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </PageContainer>
  );
}
