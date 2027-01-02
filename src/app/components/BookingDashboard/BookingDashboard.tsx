"use client";

import { useEffect, useRef, useState } from "react";

import { startOpsPoll } from "@/lib/opsPoll";
import { consumeOpsFocus } from "@/lib/opsFocus";
import DashboardActions from "../DashboardUI/DashboardActions";
import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import DashboardCard from "../DashboardUI/DashboardCard";
import SectionHeader from "../DashboardUI/SectionHeader";
import StatusBadge from "../DashboardUI/StatusBadge";
import { getBookingPayableAmount, money } from "@/lib/gst";
import {
  hasPickupPaymentMinimum,
  pickupPaymentTopUp as calculatePickupPaymentTopUp,
} from "@/lib/pickupPaymentRule";
import { bookingPaymentBreakdown, bookingRentalCollected } from "@/lib/opsRevenue";
import { downloadHtmlFile } from "@/lib/dashboardExport";
import { optimizeCashPhoto } from "@/lib/optimizeCashPhoto";
import OpsMoneyStrip from "../DashboardUI/OpsMoneyStrip";
import YardQueueStrip from "../DashboardUI/YardQueueStrip";
import BatteryEvidencePanel from "./BatteryEvidencePanel";
import CashCollectForm from "../YardRideDesk/CashCollectForm";
import KotakConfirmForm from "./KotakConfirmForm";
import RentalExtensionForm from "./RentalExtensionForm";
import ReplaceScooterForm from "./ReplaceScooterForm";
import CompletedRentalRenewalForm from "./CompletedRentalRenewalForm";
import ActivePlanChangeForm from "./ActivePlanChangeForm";
import BookingDialog from "./BookingDialog";
import BookingReceipts from "./BookingReceipts";
import BookingPlanTimeline, { RideTimer } from "./BookingPlanTimeline";
import HistoricalPlanRecordForm from "./HistoricalPlanRecordForm";
import CashHandoverPanel from "../TransactionDashboard/CashHandoverPanel";
import OpsContactRail from "../DashboardUI/OpsContactRail";
import { maskOtpDigits } from "@/lib/maskOtp";
import { formatVehicleStickerCode } from "@/lib/vehicleStickerCode";
import { rentalUnitLabel } from "@/lib/rentalSchedule";

type BatteryRideSnapshotView = {
  fresh?: boolean;
  percentage?: number | null;
  source?: string;
  batteryId?: string;
  observedAt?: string | Date;
  recordedBy?: string;
};

type BatteryRapidDropAlertView = {
  observedAt?: string | Date;
  fromPercentage?: number;
  toPercentage?: number;
  windowMinutes?: number;
  batteryId?: string;
};

function batteryReadingLabel(snapshot: BatteryRideSnapshotView | null | undefined) {
  if (!snapshot?.fresh || snapshot?.percentage == null) return "No fresh handover reading recorded";
  const source = snapshot.source === "IOT_DEVICE"
    ? "authenticated device feed"
    : snapshot.source === "BATTERYSMART_API"
      ? "BatterySmart feed"
      : snapshot.source === "STAFF_SWAP"
        ? "staff-entered at swap"
        : snapshot.source === "RIDER_PHOTO"
          ? "rider photo evidence"
        : "staff inspection";
  const pack = snapshot.batteryId ? ` · pack ${snapshot.batteryId}` : " · pack not linked";
  const at = snapshot.observedAt
    ? ` · ${new Date(snapshot.observedAt).toLocaleString("en-IN")}`
    : "";
  const recordedBy = snapshot.recordedBy ? ` · recorded by ${snapshot.recordedBy}` : "";
  return `${Number(snapshot.percentage).toFixed(1)}% · ${source}${pack}${at}${recordedBy}`;
}

export default function BookingDashboard() {


const requestRideReturn = async (bookingId: string) => {
  const reason = window.prompt("Reason for requesting the scooter return?");
  if (!reason?.trim()) return;
  try {
    const response = await fetch("/api/bookings/request-return", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId, reason }) });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || "Could not request return.");
    alert(data.message);
    void fetchBookings("poll");
  } catch (error) { alert(error instanceof Error ? error.message : "Could not request return."); }
};

const [bookings,setBookings]=useState<any[]>([]);
const [bookingSummary,setBookingSummary]=useState<Record<string, number>>({});
const nextCursorRef=useRef("");
const loadedMoreRef=useRef(false);
const [hasMoreBookings,setHasMoreBookings]=useState(false);
const [loading,setLoading]=useState(true);
const [loadError,setLoadError]=useState("");
const [search,setSearch]=useState(() => consumeOpsFocus());
const [statusFilter, setStatusFilter] = useState("ALL");
const [paymentFilter, setPaymentFilter] = useState("ALL");
const [modeFilter, setModeFilter] = useState("ALL");
const [extraFilter, setExtraFilter] = useState<"NONE" | "ACTIVE" | "TODAY">("NONE");
const [selectedBooking, setSelectedBooking] = useState<any | null>(null);
const [planAction, setPlanAction] = useState<{ kind: "renew" | "extend" | "change"; booking: any } | null>(null);
const updatePlanScooter = (vehicleId: string, stickerCode?: string) => {
  setPlanAction(current => current ? { ...current, booking: { ...current.booking, vehicleId, vehicleStickerCode: stickerCode || "" } } : current);
  void fetchBookings("poll");
};
const openRelatedBooking = async (bookingId: string) => {
  const id = bookingId.trim().toUpperCase();
  if (!id) return;
  const loaded = bookings.find(row => String(row.bookingId || "").toUpperCase() === id);
  if (loaded) {
    setPlanAction(null);
    setSelectedBooking(loaded);
    return;
  }
  try {
    const response = await fetch(`/api/bookings?limit=80&page=1&q=${encodeURIComponent(id)}`, { cache: "no-store" });
    const payload = await response.json();
    const match = Array.isArray(payload.data)
      ? payload.data.find((row: any) => String(row.bookingId || "").toUpperCase() === id)
      : null;
    if (response.ok && payload.success && match) {
      setPlanAction(null);
      setSelectedBooking(match);
      return;
    }
  } catch {
    // Fall back to the dashboard search so the manager can locate the record.
  }
  setPlanAction(null);
  setSelectedBooking(null);
  setSearch(id);
};
const continueFromStaffReturn = (kind: "extend" | "change") => {
  if (!selectedEndRideBooking || !staffCloseConfirmed || staffCloseReason.trim().length < 5) return;
  setPlanAction({ kind, booking: selectedEndRideBooking });
  setRideEndModalOpen(false);
  setSelectedEndRideBooking(null);
  setStaffClosingRide(false);
  setStaffCloseConfirmed(false);
  setStaffCloseReason("");
};
const [processingId, setProcessingId] = useState("");
const [generatedPickupOTP, setGeneratedPickupOTP] =
useState<Record<string, string>>({});
const [otpModalOpen, setOtpModalOpen] = useState(false);

const [selectedRideBooking, setSelectedRideBooking] =
useState<any>(null);

const [enteredPickupOTP, setEnteredPickupOTP] =
useState("");
const [enteredHandoverBatteryPct, setEnteredHandoverBatteryPct] = useState("");
const [rideEndModalOpen, setRideEndModalOpen] =
useState(false);

const [selectedEndRideBooking, setSelectedEndRideBooking] =
useState<any>(null);

const [enteredRideEndOTP, setEnteredRideEndOTP] =
useState("");
const [staffClosingRide, setStaffClosingRide] = useState(false);
const [staffCloseConfirmed, setStaffCloseConfirmed] = useState(false);
const [staffCloseReason, setStaffCloseReason] = useState("");
const [returnVehicleStatus, setReturnVehicleStatus] = useState<"Available" | "Maintenance" | "Damaged">("Available");
const [returnVehicleStatusNote, setReturnVehicleStatusNote] = useState("");

const [enteredEndHub, setEnteredEndHub] =
useState("");
const [enteredReturnBatteryPct, setEnteredReturnBatteryPct] = useState("");

const fetchBookings=async(mode:"replace"|"append"|"poll"="replace")=>{

try{

const params = new URLSearchParams({
  limit: "80",
  page: "1",
});
if (statusFilter !== "ALL") params.set("rideStatus", statusFilter);
if (paymentFilter !== "ALL") params.set("paymentStatus", paymentFilter);
if (modeFilter !== "ALL") params.set("rentalMode", modeFilter);
if (search.trim()) params.set("q", search.trim());
if (mode === "append" && nextCursorRef.current) {
  params.set("cursor", nextCursorRef.current);
}

const res=await fetch(`/api/bookings?${params.toString()}`, { cache: "no-store" });

const data=await res.json();

if(data.success){

const rows = data.data || [];
if (mode !== "append") {
  setSelectedBooking((current: any) => current
    ? rows.find((row: any) => row.bookingId === current.bookingId) || current
    : current);
}
if (data.summary) setBookingSummary(data.summary);
if (mode === "append") {
  loadedMoreRef.current = true;
  setBookings((prev) => {
    const seen = new Set(prev.map((row) => String(row._id)));
    return [...prev, ...rows.filter((row: { _id?: string }) => !seen.has(String(row._id)))];
  });
} else if (mode === "poll") {
  setBookings((prev) => {
    if (!nextCursorRef.current) return rows;
    const freshIds = new Set(rows.map((row: { _id?: string }) => String(row._id)));
    const rest = prev.filter((row) => !freshIds.has(String(row._id)));
    return [...rows, ...rest];
  });
} else {
  loadedMoreRef.current = false;
  setBookings(rows);
}
if (mode !== "poll") {
  const cursor = String(data.pagination?.nextCursor || "");
  nextCursorRef.current = cursor;
}
if (mode !== "poll" || !loadedMoreRef.current) {
  setHasMoreBookings(Boolean(data.pagination?.hasMore));
}
setLoadError("");

} else {
  setLoadError(data.message || "Unable to load bookings.");
}

}catch(error){

console.log(error);
setLoadError("Unable to load bookings. Check the admin session and refresh.");

}

setLoading(false);

};

useEffect(() => {

fetchBookings("replace");

return startOpsPoll(() => fetchBookings("poll"));

},[search, statusFilter, paymentFilter, modeFilter]);

const cancelBooking = async (id: string) => {

  const confirmCancel = confirm("Cancel this booking?");

if (!confirmCancel) return;

setProcessingId(id);

  const res = await fetch(`/api/bookings/${id}`, {
  method: "PATCH",
  headers: {
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    rideStatus: "Cancelled",
  }),
});

const data = await res.json();

if (!data.success) {
  alert(data.message || "Unable to cancel booking.");
  setProcessingId("");
  return;
}

await fetchBookings("poll");
setProcessingId("");
 };

 const generatePickupOTP = async (booking: any) => {

  setProcessingId(booking._id);

  try {

    const res = await fetch(
      "/api/rides/generate-pickup-otp",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          bookingId: booking.bookingId,
        }),
      }
    );

    const data = await res.json();

    if (!data.success) {

      alert(
        data.message ||
        "Unable to generate Pickup OTP."
      );

      setProcessingId("");

      return;

    }

    if (data.pickupOTPGenerated || data.success) {
      setGeneratedPickupOTP((prev) => ({ ...prev, [booking._id]: "ready" }));
      alert(
        data.message ||
          "Pickup OTP is active on Book EV. Enter the code the rider tells you — digits stay hidden here."
      );
      setSelectedRideBooking(booking);
      setEnteredPickupOTP("");
      setOtpModalOpen(true);
    }

    await fetchBookings("poll");

  } catch {

    alert("Something went wrong.");

  }

  setProcessingId("");

};

const startRide = async (
  booking: any,
  pickupOTP: string,
  handoverBatteryPercentage: string
) => {

  if (!pickupOTP) {

    alert("Pickup OTP required.");

    return;

  }

  const observedBattery = Number(handoverBatteryPercentage);
  if (
    handoverBatteryPercentage.trim() === "" ||
    !Number.isFinite(observedBattery) ||
    observedBattery < 0 ||
    observedBattery > 100
  ) {
    alert("Record the scooter's displayed battery percentage at handover (0–100). Check the scooter before handoff if the display cannot be read.");
    return;
  }

  const confirmStart = confirm(
    "Confirm that the person present matches the approved KYC photo and registered name, and that the pickup OTP is valid? This identity check will be recorded."
  );

  if (!confirmStart) return;
  setProcessingId(booking._id);

  try {

    const res = await fetch(
      "/api/rides/start",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          bookingId: booking.bookingId,
          pickupOTP,
          identityConfirmed: true,
          handoverBatteryPercentage: observedBattery,
        }),
      }
    );

    const data = await res.json();

    if (!data.success) {

  alert(
    data.message ||
    "Unable to start ride."
  );

  setProcessingId("");

  return;

}

    alert(data.message || "Pickup OTP saved. Rider will swipe Ride started.");

setOtpModalOpen(false);

setSelectedRideBooking(null);

setEnteredPickupOTP("");
setEnteredHandoverBatteryPct("");

await fetchBookings("poll");

setGeneratedPickupOTP((prev) => {
  const updated = { ...prev };
  delete updated[booking._id];
  return updated;
});

setProcessingId("");

  } catch {
    setProcessingId("");
    alert("Something went wrong.");
}

};

const endRide = async (
  booking: any,
  rideEndOTP: string,
  endHub: string,
  returnBatteryPercentage: string,
  staffClose = false,
  closeReason = "",
  riderConfirmed = false,
  returnedStatus: "Available" | "Maintenance" | "Damaged" = "Available",
  vehicleStatusNote: string = ""
) => {

  if (!staffClose && !rideEndOTP) {

    alert("Ride End OTP required.");

    return;

  }

  if (!endHub) {

    alert("End Hub required.");

    return;

  }

  const observedReturnBattery = Number(returnBatteryPercentage);
  if (
    returnBatteryPercentage.trim() === "" ||
    !Number.isFinite(observedReturnBattery) ||
    observedReturnBattery < 0 ||
    observedReturnBattery > 100
  ) {
    alert("Record the returned scooter's displayed battery percentage (0–100) before closing the ride.");
    return;
  }

  if (returnedStatus !== "Available" && vehicleStatusNote.trim().length < 5) {
    alert("Add a short maintenance or damage note before keeping this scooter out of the bookable fleet.");
    return;
  }

  const pendingDue = Number(booking.pendingAmount || 0);
  if (staffClose && pendingDue > 0.009 && !["DAILY", "PERIOD_END"].includes(String(booking.rentalPaymentMode || ""))) {
    alert(`Record the remaining ₹${pendingDue.toFixed(2)} before closing this return.`);
    return;
  }
  const confirmEnd = confirm(
    pendingDue > 0
      ? `Remaining ₹${pendingDue.toFixed(2)} is still unpaid. Close this return anyway? The outstanding balance remains recorded.`
      : staffClose
        ? "Record the scooter as returned based on your conversation with the rider and yard custody check?"
        : "Complete this ride with the ride end OTP from the rider?"
  );

  if (!confirmEnd) return;
  setProcessingId(booking._id);

  try {

    const res = await fetch(
      "/api/rides/end",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          bookingId: booking.bookingId,
          rideEndOTP,
          staffClose,
          staffCloseReason: closeReason,
          riderConfirmed,
          returnVehicleStatus: returnedStatus,
          returnVehicleStatusNote: vehicleStatusNote.trim(),
          endHub,
          batteryPercentageAtReturn: observedReturnBattery,
        }),
      }
    );

    const data = await res.json();

    if (!data.success) {

      alert(
        data.message ||
        "Unable to complete ride."
      );
     setProcessingId("");
      return;

    }

    alert(data.message || "Ride completed successfully.");

setRideEndModalOpen(false);

setSelectedEndRideBooking(null);

setEnteredRideEndOTP("");
setStaffClosingRide(false);
setStaffCloseConfirmed(false);
setStaffCloseReason("");
setReturnVehicleStatus("Available");
setReturnVehicleStatusNote("");
setEnteredReturnBatteryPct("");

setEnteredEndHub("");

await fetchBookings("poll");

setProcessingId("");

  } catch {
    setProcessingId("");

    alert("Something went wrong.");

  }

};

const filteredBookings = bookings.filter((booking) => {

  const keyword = search.toLowerCase();

  const matchesSearch =

    booking.bookingId?.toLowerCase().includes(keyword) ||

    booking.userName?.toLowerCase().includes(keyword) ||

    booking.userPhone?.toLowerCase().includes(keyword) ||

    booking.vehicleId?.toLowerCase().includes(keyword) ||
    booking.vehicleNumber?.toLowerCase().includes(keyword) ||
    booking.vehicleModel?.toLowerCase().includes(keyword) ||
    booking.startHub?.toLowerCase().includes(keyword) ||
    booking.pickupHubName?.toLowerCase().includes(keyword);

  const matchesStatus =
statusFilter === "ALL" ||
booking.rideStatus === statusFilter;

const expiredUnpaidHold =
  booking.rideStatus === "Cancelled" &&
  booking.cancelledBy === "System" &&
  String(booking.cancellationReason || "").toLowerCase() === "unpaid reservation expired";
const matchesExpiredHoldVisibility = !expiredUnpaidHold || statusFilter === "Cancelled";

const matchesPayment =
paymentFilter === "ALL" ||
booking.paymentStatus === paymentFilter;

const matchesMode =
modeFilter === "ALL" ||
(modeFilter === "Rent To Own"
  ? booking.rentalMode === "Rent To Own"
  : booking.rentalMode !== "Rent To Own");

const liveRide =
  booking.rideStatus==="Booked" ||
  booking.rideStatus==="Reserved" ||
  booking.rideStatus==="Payment Pending" ||
  booking.rideStatus==="Ready For Pickup" ||
  booking.rideStatus==="In Ride";

const createdToday = Boolean(
  booking.createdAt &&
  new Date(booking.createdAt).toDateString() === new Date().toDateString()
);

const matchesExtra =
  extraFilter === "NONE" ||
  (extraFilter === "ACTIVE" && liveRide) ||
  (extraFilter === "TODAY" && createdToday);

return (
matchesSearch &&
matchesStatus &&
matchesExpiredHoldVisibility &&
matchesPayment &&
matchesMode &&
matchesExtra
);
});

const totalBookings=Number(bookingSummary.total ?? bookings.length);

const activeBookings = Number(bookingSummary.active ?? bookings.filter(
(b)=>
b.rideStatus==="Booked" ||
b.rideStatus==="Reserved" ||
b.rideStatus==="Payment Pending" ||
b.rideStatus==="Ready For Pickup" ||
b.rideStatus==="In Ride"
).length);

const completedBookings = Number(bookingSummary.completed ?? bookings.filter(
(b)=>b.rideStatus==="Completed"
).length);

const cancelledBookings = Number(bookingSummary.cancelled ?? bookings.filter(
(b)=>b.rideStatus==="Cancelled"
).length);

const getBookingAmount = (booking: any) =>
  getBookingPayableAmount(booking);
const totalRevenue = Number(bookingSummary.revenue ?? bookings
  .reduce(
    (sum, booking) =>
      sum + bookingRentalCollected(booking),
    0
  ));

  const todaysBookings = Number(bookingSummary.today ?? bookings.filter((booking) => {

if (!booking.createdAt) return false;

const today = new Date();

const bookingDate = new Date(booking.createdAt);

return bookingDate.toDateString() === today.toDateString();

}).length);

const readyForPickup = Number(bookingSummary.readyForPickup ?? bookings.filter(
(booking)=>booking.rideStatus==="Ready For Pickup"
).length);

const pendingPayments = Number(bookingSummary.pendingPayments ?? bookings.filter(
(booking)=>booking.paymentStatus==="Pending"
).length);

const partialPayments = Number(bookingSummary.partialPayments ?? bookings.filter(
(booking)=>booking.paymentStatus==="Partial"
).length);

const rupees = (value: unknown) =>
  `₹${money(value).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const hubDisplay = (booking: any) => {
  const name = String(booking.pickupHubName || "").trim();
  const code = String(booking.startHub || booking.currentHub || "").trim();
  if (name && code && name !== code) return `${name} (${code})`;
  return name || code || "-";
};

const pickupPaymentMet = (booking: any) =>
  typeof booking.pickupPaymentMinimumMet === "boolean"
    ? booking.pickupPaymentMinimumMet
    : hasPickupPaymentMinimum(booking, booking.receivedAmount);

const pickupTopUpAmount = (booking: any) =>
  booking.pickupPaymentTopUp !== undefined
    ? Number(booking.pickupPaymentTopUp || 0)
    : calculatePickupPaymentTopUp(booking);

const pickupOtpReady = (booking: any) =>
  Boolean(
    booking.pickupOTPGenerated ||
      booking.pickupOTP ||
    generatedPickupOTP[booking._id]
  );

const rideEndOtpReady = (booking: any) =>
  Boolean(booking.rideEndOTPGenerated || booking.riderReturnedAt);

return(

<PageContainer>

<DashboardHeader

title="Booking Management"

subtitle="Same live booking ledger as Wallet, Refunds, Transactions and Hub. Pickup: prepare the OTP after payment, then enter the rider’s code here. Return: wait for the rider to swipe Ride end, then enter that OTP here."

/>

<OpsMoneyStrip />
<YardQueueStrip />
<CashHandoverPanel onDone={() => void fetchBookings("poll")} />


{loadError ? (
  <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 font-semibold text-red-700">
    {loadError}
  </div>
) : null}

<KPIGrid>

<KPICard
title="Bookings"
value={totalBookings}
subtitle="Total"
icon="📋"
color="green"
selected={statusFilter === "ALL" && paymentFilter === "ALL" && extraFilter === "NONE"}
onClick={() => {
  setStatusFilter("ALL");
  setPaymentFilter("ALL");
  setExtraFilter("NONE");
}}
/>

<KPICard
title="Active"
value={activeBookings}
subtitle="In Progress"
icon="🚲"
color="green"
selected={extraFilter === "ACTIVE"}
onClick={() => {
  setStatusFilter("ALL");
  setPaymentFilter("ALL");
  setExtraFilter("ACTIVE");
}}
/>

<KPICard
title="Completed"
value={completedBookings}
subtitle="Finished"
icon="✅"
color="blue"
selected={statusFilter === "Completed" && extraFilter === "NONE"}
onClick={() => {
  setStatusFilter("Completed");
  setPaymentFilter("ALL");
  setExtraFilter("NONE");
}}
/>

<KPICard
title="Revenue"
value={rupees(totalRevenue)}
subtitle="Rent + GST collected (deposit held separately)"
icon="💰"
color="yellow"
/>

<KPICard
title="Cancelled"
value={cancelledBookings}
subtitle="Bookings"
icon="❌"
color="red"
selected={statusFilter === "Cancelled" && extraFilter === "NONE"}
onClick={() => {
  setStatusFilter("Cancelled");
  setPaymentFilter("ALL");
  setExtraFilter("NONE");
}}
/>

<KPICard
title="Today's Bookings"
value={todaysBookings}
subtitle="Created Today"
icon="📅"
color="blue"
selected={extraFilter === "TODAY"}
onClick={() => {
  setStatusFilter("ALL");
  setPaymentFilter("ALL");
  setExtraFilter("TODAY");
}}
/>

<KPICard
title="Ready For Pickup"
value={readyForPickup}
subtitle="Waiting"
icon="🛵"
color="yellow"
selected={statusFilter === "Ready For Pickup" && extraFilter === "NONE"}
onClick={() => {
  setStatusFilter("Ready For Pickup");
  setPaymentFilter("ALL");
  setExtraFilter("NONE");
}}
/>

<KPICard
title="Pending Payments"
value={pendingPayments}
subtitle="Awaiting"
icon="💰"
color="red"
selected={paymentFilter === "Pending"}
onClick={() => {
  setStatusFilter("ALL");
  setPaymentFilter("Pending");
  setExtraFilter("NONE");
}}
/>

<KPICard
title="Partial Payments"
value={partialPayments}
subtitle="Advance Paid"
icon="🟣"
color="green"
selected={paymentFilter === "Partial"}
onClick={() => {
  setStatusFilter("ALL");
  setPaymentFilter("Partial");
  setExtraFilter("NONE");
}}
/>
</KPIGrid>

 <SectionHeader
 title="Booking Records"
subtitle="Search and manage all ride bookings. Sheet uses the filtered list."
rightContent={
  <DashboardActions
    filename="bookings"
    rows={filteredBookings.map((b: any) => ({
      BookingID: b.bookingId,
      Customer: b.userName,
      Phone: b.userPhone,
      ScooterSticker: b.vehicleStickerCode ? formatVehicleStickerCode(b.vehicleStickerCode) : "",
      Vehicle: b.vehicleId,
      Model: b.vehicleModel,
      Registration: b.vehicleNumber,
      Hub: b.pickupHubName || b.startHub,
      RideStatus: b.rideStatus,
      PaymentStatus: b.paymentStatus,
      Total: getBookingPayableAmount(b),
      Received: b.receivedAmount,
      Pending: b.pendingAmount,
      PickupOTP: b.pickupOTPGenerated || b.pickupOTP ? "Generated" : "Not generated",
    }))}
    onRefresh={() => void fetchBookings("replace")}
  />
 }
 />

<div className="mb-8">

<input

type="text"

placeholder="Search Booking ID, Rider, Phone, Vehicle or Hub..."

value={search}

onChange={(e)=>setSearch(e.target.value)}

className="
w-full
rounded-2xl
border
border-emerald-100
bg-white
px-5
py-4
focus:outline-none
focus:ring-2
focus:ring-emerald-200
"

/>

</div>

<div className="mb-8 flex flex-wrap gap-3">

{[
"ALL",
"Booked",
"Payment Pending",
"Ready For Pickup",
"In Ride",
"Completed",
"Cancelled",
].map((status)=>(

<button

key={status}

onClick={()=>{
setStatusFilter(status);
setExtraFilter("NONE");
}}

className={`

rounded-xl
px-5
py-2
font-semibold
transition

${
statusFilter===status

? "bg-[#18B368] text-white"

: "bg-gray-100 hover:bg-emerald-100"

}

`}

>

{status}

</button>

))}

</div>

<div className="mb-8 flex flex-wrap gap-3">

{[
"ALL",
"Pending",
"Partial",
"Paid",
].map((status)=>(

<button

key={status}

onClick={()=>{
setPaymentFilter(status);
setExtraFilter("NONE");
}}

className={`
rounded-xl
px-5
py-2
font-semibold
transition

${
paymentFilter===status
? "bg-green-600 text-white"
: "bg-gray-100 hover:bg-green-100"
}

`}

>

{status}

</button>

))}

</div>

<div className="mb-8 flex flex-wrap gap-3">

{[
["ALL", "All plans"],
["Rental", "Normal rental"],
["Rent To Own", "Rent to Own"],
].map(([value, label])=>(

<button
key={value}
onClick={()=>setModeFilter(value)}
className={`
rounded-xl
px-5
py-2
font-semibold
transition
${
modeFilter===value
? "bg-[#18B368] text-white"
: "bg-gray-100 hover:bg-emerald-100"
}
`}
>
{label}
</button>

))}

</div>

<DashboardCard

title="Bookings"

subtitle="Live Booking Records"

>

  {loading ? (

<div className="text-center py-16 text-gray-500">

Loading Bookings...

</div>

) : (

<>

<div className="overflow-x-auto rounded-3xl">

<table className="ops-bookings-table w-full">

<thead>

<tr className="bg-emerald-50 border-b border-emerald-100">

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Booking ID
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Date
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
User
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Phone
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Vehicle
</th>

<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Rental
</th>


<th className="px-6 py-5 text-left font-bold text-[#0A1134]">
Hub
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Ride Status
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Payment
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Pickup OTP
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Ride start
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Ride Time
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Total
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Received
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Pending
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Deposit
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Payment Mode
</th>

<th className="px-6 py-5 text-center font-bold text-[#0A1134]">
Action
</th>

</tr>

</thead>

<tbody>

  {filteredBookings.length === 0 && (

<tr>
  <td
    colSpan={18}
    className="py-14"
  >
    <div className="flex flex-col items-center justify-center">

      <div className="text-6xl">
        🚲
      </div>

      <h2 className="mt-4 text-xl font-bold text-[#0A1134]">
        No Bookings Yet
      </h2>

      <p className="mt-2 text-gray-500">
        Bookings will appear here automatically. First payment issues pickup OTP. Remaining shows as Pending until paid mid-ride or at ride end.
      </p>

    </div>
  </td>
</tr>

)}

{filteredBookings.map((booking)=>(

<tr
key={booking._id}
className="
border-b
border-pink-50
hover:bg-emerald-50/40
transition
"
>

<td className="px-6 py-5 font-semibold">
{booking.bookingId}
</td>

<td className="px-6 py-5">
  {booking.bookingDate
    ? new Date(booking.bookingDate).toLocaleDateString("en-IN")
    : "-"}
</td>

<td className="px-6 py-5">
{booking.userName || "Rider"}
</td>

<td className="px-6 py-5">
{booking.userPhone || "-"}
</td>

<td className="px-6 py-5">
  <div className="font-bold text-emerald-800">Sticker {booking.vehicleStickerCode ? formatVehicleStickerCode(booking.vehicleStickerCode) : "—"}</div>
  <div className="text-xs font-semibold text-slate-600">Fleet ID: {booking.vehicleId || "-"}</div>
  <div className="text-xs text-slate-500">
    {booking.vehicleModel || "Model -"}
  </div>
  <div className="text-xs text-slate-500">
    {booking.vehicleNumber || "Reg -"}
  </div>
</td>

<td className="px-6 py-5">
<div>{booking.rentalMode || "-"}</div>
{booking.rentalMode !== "Rent To Own" ? (
  <div className="mt-1 text-xs text-slate-500">
    {Number(booking.rentalUnits || booking.rentalHours) || 1} {rentalUnitLabel(String(booking.rentalMode || ""))}
  </div>
) : null}
{booking.rentalPlanName && booking.rentalMode !== "Hourly" && booking.rentalMode !== "Rent To Own" ? (
  <div className="mt-1 text-xs font-semibold text-emerald-700">{booking.rentalPlanName}</div>
) : null}
</td>

<td className="px-6 py-5">
{hubDisplay(booking)}
</td>

<td className="px-6 py-5 text-center">

{booking.rideStatus === "Completed" && (
  <StatusBadge
    status="active"
    label="Completed"
  />
)}

{booking.rideStatus === "Ready For Pickup" && (
  <StatusBadge
    status="active"
    label="Ready For Pickup"
  />
)}

{booking.rideStatus === "In Ride" && (
  <StatusBadge
    status="warning"
    label="In Ride"
  />
)}

{booking.rideStatus === "Booked" && (
  <StatusBadge
    status="inactive"
    label="Booked"
  />
)}

{booking.rideStatus === "Reserved" && (
  <StatusBadge
    status="inactive"
    label="Reserved"
  />
)}

{booking.rideStatus === "Payment Pending" && (
  <StatusBadge
    status="warning"
    label="Payment Pending"
  />
)}

{booking.rideStatus === "Cancelled" && (
  <StatusBadge
    status="danger"
    label="Cancelled"
  />
)}

{![
  "Completed",
  "Ready For Pickup",
  "In Ride",
  "Booked",
  "Reserved",
  "Payment Pending",
  "Cancelled",
].includes(String(booking.rideStatus || "")) && (
  <StatusBadge
    status="inactive"
    label={booking.rideStatus || "Unknown"}
  />
)}

</td>

<td className="px-6 py-5 text-center">

{booking.paymentStatus === "Paid" && (
  <StatusBadge
    status="active"
    label="Paid"
  />
)}

{booking.paymentStatus === "Partial" && (
  <StatusBadge
    status="warning"
    label="Partial"
  />
)}

{booking.paymentStatus === "Pending" && (
  <StatusBadge
    status="inactive"
    label="Pending"
  />
)}

{!["Paid", "Partial", "Pending"].includes(String(booking.paymentStatus || "")) && (
  <StatusBadge
    status="inactive"
    label={booking.paymentStatus || "Unknown"}
  />
)}

</td>

<td className="px-6 py-5 text-center">

{booking.pickupOTPVerified ? (

<StatusBadge
status="active"
label="Verified"
/>

) : pickupOtpReady(booking) ? (

<StatusBadge
status="warning"
label="Generated"
/>

) : !pickupPaymentMet(booking) ? (

<StatusBadge
status="inactive"
label={`Pay ${rupees(pickupTopUpAmount(booking))} more`}
/>

) : (

<StatusBadge
status="inactive"
label="Not Generated"
/>

)}

</td>

<td className="px-6 py-5 text-center">

{booking.actualRideStart ? (

<StatusBadge
status="active"
label="Rider swiped"
/>

) : booking.rideStatus === "In Ride" ? (

<StatusBadge
status="warning"
label="Waiting swipe"
/>

) : (

<StatusBadge
status="inactive"
label="—"
/>

)}

</td>

<td className="px-6 py-5 text-sm">

<div>

<div>

<b>Start:</b>

<br />

{booking.actualRideStart
? new Date(
booking.actualRideStart
).toLocaleString("en-IN")
: "-"}

</div>

<div className="mt-2">

<b>End:</b>

<br />

{booking.actualRideEnd
? new Date(
booking.actualRideEnd
).toLocaleString("en-IN")
: "-"}
<RideTimer booking={booking} />

</div>

</div>

</td>


<td className="px-6 py-5 text-center font-bold">
{rupees(getBookingAmount(booking))}
</td>

<td className="px-6 py-5 text-center font-bold text-green-700">
{rupees(booking.receivedAmount)}
</td>

<td className="px-6 py-5 text-center font-bold text-orange-600">
{rupees(booking.pendingAmount)}
</td>

<td className="px-6 py-5 text-center">
<div className="font-semibold">Held {rupees(booking.securityDepositHeld ?? booking.securityDeposit)}</div>
<div className="text-[10px] text-slate-500">Target {rupees(booking.securityDepositRequired ?? booking.securityDeposit)}</div>
{Number(booking.securityDepositShortfall || 0) > 0 ? (
  <div className="text-[10px] font-semibold text-amber-700">Below target · not due after acceptance {rupees(booking.securityDepositShortfall)}</div>
) : null}
</td>

<td className="px-6 py-5 text-center">
{booking.cashAtYardRequestedAt && Number(booking.pendingAmount || 0) > 0.009 && booking.rideStatus !== "Cancelled"
  ? <span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800">Cash at yard requested</span>
  : booking.paymentMode || "-"}
{booking.cashHandoverPhotoUrl || booking.cashHandoverPhotoPublicId ? (
  <a
    href={`/api/payments/cash/evidence?bookingId=${encodeURIComponent(booking.bookingId)}`}
    target="_blank"
    rel="noreferrer"
    className="mt-1 block text-[10px] font-semibold text-emerald-700 underline"
  >
    Cash photo
  </a>
) : null}
</td>

<td className="px-6 py-5">

<div className="flex flex-col gap-2">

{Number(booking.pendingAmount || 0) > 0.009 && booking.rideStatus !== "Cancelled" ? (
  <><CashCollectForm
    bookingId={booking.bookingId}
    pendingAmount={Number(booking.pendingAmount || 0)}
    dueNowAmount={Number(booking.scheduledDue ?? booking.pendingAmount ?? 0)}
    cashRequested={Boolean(booking.cashAtYardRequestedAt)}
    initialOpen={Boolean(booking.cashAtYardRequestedAt)}
    onDone={() => void fetchBookings("poll")}
  /><KotakConfirmForm bookingId={booking.bookingId} dueNow={Number(booking.pendingAmount || 0)} onDone={() => void fetchBookings("poll")} /></>
) : null}

{booking.rideStatus === "Booked" && (

<>

<button
onClick={() => setSelectedBooking(booking)}
className="rounded-lg bg-blue-600 px-3 py-2 text-white font-semibold"
>
View
</button>

<button
disabled={processingId === booking._id}
onClick={() => cancelBooking(booking._id)}
className="
rounded-lg
bg-red-600
px-3
py-2
text-white
font-semibold
disabled:opacity-50
disabled:cursor-not-allowed
"
>
{processingId === booking._id ? "Cancelling..." : "Cancel"}
</button>

</>

)}

{booking.rideStatus === "Payment Pending" && (

<>

<button
onClick={() => setSelectedBooking(booking)}
className="rounded-lg bg-blue-600 px-3 py-2 text-white font-semibold"
>
View
</button>

<button
disabled={processingId === booking._id}
onClick={() => cancelBooking(booking._id)}
className="
rounded-lg
bg-red-600
px-3
py-2
text-white
font-semibold
disabled:opacity-50
disabled:cursor-not-allowed
"
>
{processingId === booking._id ? "Cancelling..." : "Cancel"}
</button>

</>

)}

{["Booked", "Reserved", "Payment Pending"].includes(String(booking.rideStatus || "")) && (
  booking.pickupOTPVerified ? (
    <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
      Pickup OTP verified. The rider can swipe Ride started in Book EV.
    </p>
  ) : pickupPaymentMet(booking) ? (
    pickupOtpReady(booking) ? (
      <button
        disabled={processingId === booking._id}
        onClick={() => {
          setSelectedRideBooking(booking);
          setEnteredPickupOTP("");
          setOtpModalOpen(true);
        }}
        className="rounded-lg bg-[#18B368] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
      >
        Step 2 · Enter rider pickup OTP
      </button>
    ) : (
      <button
        disabled={processingId === booking._id}
        onClick={() => void generatePickupOTP(booking)}
        className="rounded-lg bg-[#0A1134] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
      >
        {processingId === booking._id ? "Preparing..." : "Step 1 · Prepare pickup OTP"}
      </button>
    )
  ) : (
    <p className="max-w-[180px] rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
      Collect {rupees(pickupTopUpAmount(booking))} more before pickup OTP.
    </p>
  )
)}

{booking.rideStatus === "Ready For Pickup" && (

<>
{booking.pickupOTPVerified ? (
<p className="rounded-lg bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
  Pickup OTP verified. The rider can swipe Ride started in Book EV.
</p>
) : !pickupOtpReady(booking) && pickupPaymentMet(booking) ? (

<button
disabled={processingId===booking._id}
onClick={()=>generatePickupOTP(booking)}
className="rounded-lg bg-[#0A1134] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
>

{processingId===booking._id ? "Loading..." : "Step 1 · Prepare pickup OTP"}

</button>

  ) : pickupOtpReady(booking) ? (

<div className="flex min-w-[140px] flex-col gap-2">
<p className="rounded-lg border border-[#18B368]/25 bg-[#E8F8F0] px-2 py-1.5 text-center text-xs font-semibold tracking-[0.2em] text-[#0A1134]">
  {maskOtpDigits()}
</p>
<button
disabled={processingId===booking._id}
onClick={() => {
  setSelectedRideBooking(booking);
  setEnteredPickupOTP("");
  setOtpModalOpen(true);
}}
className="rounded-lg bg-[#18B368] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
>
Step 2 · Enter rider pickup OTP
</button>
</div>

) : (
  <p className="max-w-[160px] rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
    Collect {rupees(pickupTopUpAmount(booking))} more before pickup OTP.
  </p>

)}

</>

)}

{booking.rideStatus === "In Ride" && (

<>

<button
onClick={() => setSelectedBooking(booking)}
className="rounded-lg bg-blue-600 px-3 py-2 text-white font-semibold"
>
View
</button>

{booking.returnRequestedAt ? (
  <p className="rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-900">Return requested · {booking.returnRequestReason}</p>
) : (
  <button type="button" onClick={() => void requestRideReturn(booking.bookingId)} className="rounded-lg bg-red-700 px-3 py-2 font-semibold text-white">Cancel / request return</button>
)}

{["Daily", "Weekly", "Monthly"].includes(String(booking.rentalMode)) ? (
  <>
  <button type="button" onClick={() => setPlanAction({ kind: "extend", booking })} className="rounded-lg bg-violet-700 px-3 py-2 font-semibold text-white">Extend plan</button>
  <button type="button" onClick={() => setPlanAction({ kind: "change", booking })} className="rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white">Change plan</button>
  </>
) : null}
<ReplaceScooterForm booking={booking} onDone={() => void fetchBookings("poll")} />

{Number(booking.pendingAmount || 0) > 0.009 && !["DAILY", "PERIOD_END"].includes(booking.rentalPaymentMode) ? (
  <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs font-semibold text-amber-900">
    Remaining {rupees(booking.pendingAmount)}. Collect cash at yard or rider pays on Book EV. Ride end OTP only after ₹0 pending.
  </div>
) : !rideEndOtpReady(booking) ? (
  <div className="rounded-lg border border-sky-200 bg-sky-50 p-2 text-xs font-semibold text-sky-900">
    Waiting for the rider to tap Ride end in Book EV. OTP entry appears after that.
  </div>
) : (
<button
disabled={processingId === booking._id}
onClick={() => {

setSelectedEndRideBooking(booking);

setEnteredRideEndOTP("");
setStaffClosingRide(false);
setStaffCloseConfirmed(false);
setStaffCloseReason("");
setReturnVehicleStatus("Available");
setReturnVehicleStatusNote("");

setEnteredEndHub(
booking.startHub || ""
);

setRideEndModalOpen(true);

}}
className="
rounded-lg
bg-orange-600
px-3
py-2
text-white
font-semibold
disabled:opacity-50
disabled:cursor-not-allowed
"
>
{processingId === booking._id ? "Opening..." : "Enter rider’s ride-end OTP"}
</button>
)}

<button type="button" disabled={processingId === booking._id} onClick={() => {
  setSelectedEndRideBooking(booking);
  setEnteredRideEndOTP("");
  setEnteredEndHub(booking.currentHub || booking.startHub || "");
  setEnteredReturnBatteryPct("");
  setStaffClosingRide(true);
  setStaffCloseConfirmed(false);
  setStaffCloseReason("");
  setReturnVehicleStatus("Available");
  setReturnVehicleStatusNote("");
  setRideEndModalOpen(true);
}} className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 font-semibold text-orange-950 disabled:opacity-50">
  Staff-confirmed return
</button>

</>

)}

{booking.rideStatus === "Completed" && (
<>
<button
onClick={() => setSelectedBooking(booking)}
className="rounded-lg bg-indigo-600 px-3 py-2 text-white font-semibold"
>
View
</button>
{["Daily", "Weekly", "Monthly"].includes(String(booking.rentalMode)) ? (
  <button type="button" onClick={() => setPlanAction({ kind: "renew", booking })} className="rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white">Renew / change plan</button>
) : null}
</>
)}

{booking.rideStatus === "Cancelled" && (

<button
onClick={() => setSelectedBooking(booking)}
className="rounded-lg bg-gray-600 px-3 py-2 text-white font-semibold"
>
View
</button>

)}

</div>

</td>

</tr>

))}

</tbody>

</table>

</div>

{hasMoreBookings ? (
  <div className="mt-6 flex justify-center">
    <button
      type="button"
      onClick={() => void fetchBookings("append")}
      className="rounded-xl border border-emerald-100 bg-white px-6 py-3 font-bold text-[#0A1134] hover:bg-emerald-50"
    >
      Load more
    </button>
  </div>
) : null}

</>

)}
</DashboardCard>

{planAction ? (
  <BookingDialog wide title={planAction.kind === "extend" ? "Extend current plan" : planAction.kind === "change" ? "Change current plan" : "Renew or change plan"} onClose={() => setPlanAction(null)}>
      <p className="text-sm font-semibold text-slate-600">{planAction.booking.userName} · {planAction.booking.bookingId} · {planAction.booking.vehicleId}</p>
      {planAction.kind === "change" ? <ActivePlanChangeForm booking={planAction.booking} onDone={() => void fetchBookings("poll")} onExchange={updatePlanScooter} /> : planAction.kind === "renew"
        ? <CompletedRentalRenewalForm booking={planAction.booking} initialOpen onDone={() => void fetchBookings("poll")} onOpenBooking={openRelatedBooking} />
        : <div className="mt-4 space-y-3"><ReplaceScooterForm booking={planAction.booking} onDone={updatePlanScooter} /><RentalExtensionForm booking={planAction.booking} initialOpen onDone={() => void fetchBookings("poll")} /></div>}
  </BookingDialog>
) : null}

{selectedBooking && (

<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">

<div className="max-h-[90vh] w-full max-w-6xl overflow-y-auto rounded-3xl bg-white p-6 md:p-8">

<OpsContactRail
  title={`Booking · ${selectedBooking.userName || selectedBooking.bookingId}`}
  phone={selectedBooking.userPhone}
  email={selectedBooking.userEmail}
  entityLabel="Booking"
  entityId={selectedBooking.bookingId}
  notes={selectedBooking.helpdeskNotes || ""}
  onSaveNotes={async (notes) => {
    const res = await fetch(`/api/bookings/${selectedBooking._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ helpdeskNotes: notes }),
    });
    const data = await res.json();
    if (!data.success) throw new Error();
    setSelectedBooking({ ...selectedBooking, helpdeskNotes: notes });
  }}
/>

<div className="mb-6 rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50/80 to-white p-4">
  <p className="text-sm font-bold text-amber-900">Yard cash handover photo</p>
  <p className="mt-1 text-xs text-amber-800/80">Attach private proof when cash is handed over at the hub. Only staff assigned to this booking’s hub can view it.</p>
  <input
    type="file"
    accept="image/jpeg,image/png,image/webp"
    className="mt-3 block w-full text-sm"
    onChange={async (e) => {
      const input = e.currentTarget;
      const file = input.files?.[0];
      if (!file || !selectedBooking?._id) return;
      if (file.size > 5 * 1024 * 1024) {
        alert("Cash photo must be 5 MB or smaller.");
        input.value = "";
        return;
      }
      const body = new FormData();
      body.append("bookingId", selectedBooking.bookingId);
      const preparedPhoto = await optimizeCashPhoto(file);
      if (preparedPhoto.size > 5 * 1024 * 1024) {
        alert("Cash photo must be 5 MB or smaller after optimization.");
        return;
      }
      body.append("photo", preparedPhoto);
      try {
        const up = await fetch("/api/payments/cash/evidence", { method: "POST", body });
        const upJson = await up.json();
        if (!up.ok || !upJson.success) {
          alert(upJson.message || "Unable to save cash photo.");
          return;
        }
        setSelectedBooking({
          ...selectedBooking,
          cashHandoverPhotoPublicId: "saved",
          cashHandoverPhotoUrl: "",
        });
      } catch {
        alert("Cash photo upload failed. Check the connection and try again.");
      } finally {
        input.value = "";
      }
    }}
  />
  {selectedBooking.cashHandoverPhotoUrl || selectedBooking.cashHandoverPhotoPublicId ? (
    <a
      href={`/api/payments/cash/evidence?bookingId=${encodeURIComponent(selectedBooking.bookingId)}`}
      target="_blank"
      rel="noreferrer"
      className="mt-2 inline-block text-sm font-semibold text-emerald-700 underline"
    >
      View uploaded handover photo
    </a>
  ) : null}
</div>

<div className="mb-8 flex items-center justify-between">

<h2 className="text-3xl font-black text-[#0A1134]">
Booking Details
</h2>

<div className="flex gap-3">

<button
type="button"
onClick={()=>{
  if (!selectedBooking) return;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>EVUDDY ${selectedBooking.bookingId}</title>
<style>body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}h1{color:#18B368}table{width:100%;border-collapse:collapse}td{border-bottom:1px solid #e5e7eb;padding:10px 0}td:first-child{font-weight:700;width:42%}</style></head><body>
<p>EVUDDY · SMART ELECTRIC MOBILITY</p>
<h1>Booking summary</h1>
<table>
<tr><td>Booking ID</td><td>${selectedBooking.bookingId || "-"}</td></tr>
<tr><td>Rider</td><td>${selectedBooking.userName || "-"}</td></tr>
<tr><td>Phone</td><td>${selectedBooking.userPhone || "-"}</td></tr>
<tr><td>Vehicle</td><td>${selectedBooking.vehicleId || "-"}</td></tr>
<tr><td>Status</td><td>${selectedBooking.rideStatus || "-"}</td></tr>
<tr><td>Paid (received)</td><td>₹${money(selectedBooking.receivedAmount).toLocaleString("en-IN")}</td></tr>
<tr><td>Rent + GST collected</td><td>₹${bookingRentalCollected(selectedBooking).toLocaleString("en-IN")}</td></tr>
<tr><td>Pending</td><td>₹${money(selectedBooking.pendingAmount).toLocaleString("en-IN")}</td></tr>
<tr><td>Deposit required</td><td>₹${money(selectedBooking.securityDepositRequired ?? selectedBooking.securityDeposit).toLocaleString("en-IN")}</td></tr>
<tr><td>Deposit actually held</td><td>₹${money(selectedBooking.securityDepositHeld ?? selectedBooking.securityDeposit).toLocaleString("en-IN")}</td></tr>
<tr><td>Below-target deposit (informational)</td><td>₹${money(selectedBooking.securityDepositShortfall).toLocaleString("en-IN")}</td></tr>
</table>
<p style="margin-top:24px;font-size:12px;color:#64748b">Security deposit is held until the scooter is returned. Ride-end OTP is issued only after remaining fare is ₹0 and the rider swipes at the yard.</p>
</body></html>`;
  downloadHtmlFile(`EVUDDY-booking-${selectedBooking.bookingId}.html`, html);
}}
className="
rounded-xl
bg-emerald-600
px-4
py-2
font-bold
text-white
"

>

Download file

</button>

<button

onClick={()=>setSelectedBooking(null)}

className="
rounded-xl
bg-red-600
px-4
py-2
font-bold
text-white
"

>

Close

</button>

</div>

</div>

<div className="grid grid-cols-1 gap-6 md:grid-cols-2">

<div className="rounded-2xl border p-5">

<h3 className="mb-4 text-xl font-bold text-[#18B368]">
Rider Details
</h3>

<p><b>Name :</b> {selectedBooking.userName}</p>

<p><b>Phone :</b> {selectedBooking.userPhone}</p>

<p><b>Rider ID :</b> {selectedBooking.riderId}</p>

<p><b>User ID :</b> {selectedBooking.userId}</p>

</div>

<div className="rounded-2xl border p-5">

<h3 className="mb-4 text-xl font-bold text-[#18B368]">
Vehicle Details
</h3>

<p><b>Vehicle ID :</b> {selectedBooking.vehicleId}</p>

<p><b>Vehicle No :</b> {selectedBooking.vehicleNumber}</p>

<p><b>Model :</b> {selectedBooking.vehicleModel}</p>

<p><b>Battery :</b> {selectedBooking.batteryPercentage}%</p>

<p><b>Battery Type :</b> {selectedBooking.batteryType}</p>

</div>

<div className="rounded-2xl border p-5">

<h3 className="mb-4 text-xl font-bold text-[#18B368]">
Booking Details
</h3>

<p><b>Booking ID :</b> {selectedBooking.bookingId}</p>

<p><b>Rental Mode :</b> {selectedBooking.rentalMode}</p>
{selectedBooking.rentalMode !== "Rent To Own" ? (
  <p><b>Rental duration :</b> {Number(selectedBooking.rentalUnits || selectedBooking.rentalHours) || 1} {rentalUnitLabel(String(selectedBooking.rentalMode || ""))}</p>
) : null}
{selectedBooking.rentalMode !== "Hourly" &&
 selectedBooking.rentalMode !== "Rent To Own" &&
 selectedBooking.rentalPlanName ? (
  <>
    <p><b>Rental plan :</b> {selectedBooking.rentalPlanName}</p>
    <p><b>Battery swaps :</b> {selectedBooking.batterySwapsUnlimited
      ? "Up to 4 per day"
      : selectedBooking.batterySwapsIncluded > 0
        ? `Up to ${selectedBooking.batterySwapsIncluded} per day`
        : "Charged as used"}</p>
    <p><b>Service :</b> {selectedBooking.rentalServiceLevel || "-"}</p>
  </>
) : null}
{selectedBooking.rentalMode === "Rent To Own" ? (
  <>
    <p><b>Certificate :</b> {selectedBooking.rtoCertificateNumber || "-"}</p>
    <p><b>Nominee :</b> {selectedBooking.rtoNomineeName || "-"} ({selectedBooking.rtoNomineeRelation || "-"})</p>
    <p><b>Father / guardian :</b> {selectedBooking.rtoGuardianName || "-"}</p>
    <p><b>Emergency phone :</b> {selectedBooking.rtoEmergencyPhone || "-"}</p>
    <p><b>RTO email :</b> {selectedBooking.rtoEmail || "-"}</p>
    <p><b>Occupation :</b> {selectedBooking.rtoOccupation || "-"}</p>
    <p><b>Permanent address :</b> {selectedBooking.rtoPermanentAddress || "-"}</p>
    <p><b>Tenure :</b> {selectedBooking.rentToOwnMonths || 18} months @ ₹{selectedBooking.rentToOwnDailyRate || 300}/day</p>
    <p><b>Installments paid :</b> {selectedBooking.rtoInstallmentsPaid || 0}</p>
    <p><b>Days remaining :</b> {selectedBooking.remainingRentToOwnDays || 0}</p>
    <p><b>Ownership :</b> {selectedBooking.ownershipTransferred ? "Transferred" : "In progress"}</p>
  </>
) : null}

<p><b>Start Hub :</b> {hubDisplay(selectedBooking)}</p>

<p><b>End Hub :</b> {selectedBooking.endHub || "-"}</p>

<p><b>Ride Status :</b> {selectedBooking.rideStatus}</p>
{selectedBooking.rideEndVehicleStatus ? <p><b>Yard scooter status :</b> {selectedBooking.rideEndVehicleStatus}{selectedBooking.rideEndVehicleStatusNote ? ` · ${selectedBooking.rideEndVehicleStatusNote}` : ""}</p> : null}
<BookingPlanTimeline booking={selectedBooking} />
<HistoricalPlanRecordForm booking={selectedBooking} onDone={() => void fetchBookings("poll")} />
{Array.isArray(selectedBooking.vehicleAssignmentHistory) && selectedBooking.vehicleAssignmentHistory.length > 0 ? <div className="mt-3 rounded-xl bg-rose-50 p-3 text-sm">
  <b>Scooter changes</b>
  {selectedBooking.vehicleAssignmentHistory.map((change: any, index: number) => <p key={`${change.fromVehicleId}-${change.toVehicleId}-${index}`} className="mt-2 border-t border-rose-100 pt-2">
    {change.fromVehicleId} → {change.toVehicleId} · {change.oldVehicleStatus} · {change.reason}
  </p>)}
</div> : null}
{selectedBooking.rideEndCloseMethod === "STAFF_CONFIRMED" ? <p className="mt-3 rounded-xl bg-orange-50 p-3 text-sm"><b>Return recorded by staff:</b> {selectedBooking.rideEndClosedBy || "yard staff"} · {selectedBooking.rideEndCloseReason || "No note"} · {selectedBooking.rideEndStaffClosedAt ? new Date(selectedBooking.rideEndStaffClosedAt).toLocaleString("en-IN") : ""}</p> : null}
<CompletedRentalRenewalForm booking={selectedBooking} onDone={() => void fetchBookings("poll")} onOpenBooking={openRelatedBooking} />
{selectedBooking.planTransitionToBookingId ? <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm">Plan continued in {selectedBooking.planTransitionToBookingId} · {selectedBooking.planTransitionBy} · {selectedBooking.planTransitionReason}</p> : null}
{selectedBooking.renewedFromBookingId ? <p className="mt-3 text-sm text-slate-600">Previous booking · {selectedBooking.renewedFromBookingId}</p> : null}

</div>

<div className="rounded-2xl border p-5">

<h3 className="mb-4 text-xl font-bold text-[#18B368]">
Payment Details
</h3>
<BookingReceipts bookingId={selectedBooking.bookingId} />

{(() => {
  const b = bookingPaymentBreakdown(selectedBooking);
  return <div className="mb-4 grid gap-3 sm:grid-cols-2">
    {([
      ["Security deposit", b.depositRequired, b.depositPaid, b.depositPending],
      ["Rental including GST", b.rentTotal, b.rentPaid, b.rentPending],
    ] as const).map(([label, total, paid, pending]) => <div key={label} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
      <p className="font-bold text-slate-900">{label}</p>
      <p>Total · {rupees(total)}</p><p>Paid · {rupees(paid)}</p>
      <p className="font-semibold text-amber-800">Pending · {rupees(pending)}</p>
      {label === "Security deposit" && b.depositTargetGap > 0.009 ? <p className="text-xs text-slate-500">Below the ₹2,500 target · {rupees(b.depositTargetGap)} · not due once the minimum deposit is accepted</p> : null}
    </div>)}
  </div>;
})()}

<p>
<b>Rental Amount :</b>
₹{money(selectedBooking.rateApplied || selectedBooking.totalAmount).toLocaleString("en-IN")}
</p>

<p>
<b>CGST 2.5% :</b>
₹{money(selectedBooking.cgstAmount).toLocaleString("en-IN")}
</p>

<p>
<b>SGST 2.5% :</b>
₹{money(selectedBooking.sgstAmount).toLocaleString("en-IN")}
</p>

<p>
<b>Deposit target / held / below-target amount :</b>
₹{money(selectedBooking.securityDepositRequired ?? selectedBooking.securityDeposit).toLocaleString("en-IN")} / ₹{money(selectedBooking.securityDepositHeld ?? selectedBooking.securityDeposit).toLocaleString("en-IN")} / ₹{money(selectedBooking.securityDepositShortfall).toLocaleString("en-IN")}
</p>

<p>
<b>Total Payable :</b>
₹{getBookingPayableAmount(selectedBooking).toLocaleString("en-IN")}
</p>

<hr className="my-3"/>

<p>
<b>Received :</b>
₹{Number(selectedBooking.receivedAmount || 0).toLocaleString("en-IN")}
</p>

<p>
<b>Pending :</b>
₹{Number(selectedBooking.pendingAmount || 0).toLocaleString("en-IN")}
</p>

<p>
<b>Payment Due :</b>
₹{Number(selectedBooking.paymentDue || 0).toLocaleString("en-IN")}
</p>

<hr className="my-3"/>

<div>

<b>Payment Status :</b>{" "}

{selectedBooking.paymentStatus === "Paid" && (
<StatusBadge status="active" label="Paid" />
)}

{selectedBooking.paymentStatus === "Partial" && (
<StatusBadge status="warning" label="Partial" />
)}

{selectedBooking.paymentStatus === "Pending" && (
<StatusBadge status="inactive" label="Pending" />
)}

</div>

<p>
<b>Payment Mode :</b>
{selectedBooking.paymentMode}
</p>

<p>
<b>Payment Date :</b>
{
selectedBooking.paymentDate
? new Date(selectedBooking.paymentDate).toLocaleString("en-IN")
: "-"
}
</p>

<p>
<b>Payment Verified :</b>
{
selectedBooking.paymentVerifiedAt
? new Date(selectedBooking.paymentVerifiedAt).toLocaleString("en-IN")
: "-"
}
</p>

<hr className="my-3"/>

<p>
<b>Invoice Generated :</b>{" "}
{selectedBooking.invoiceGenerated ? "Yes" : "No"}
</p>

<p>
<b>Invoice Number :</b>{" "}
{selectedBooking.invoiceNumber || "-"}
</p>

<hr className="my-3"/>

<p>
<b>Razorpay Order ID :</b>
<br />
<span className="text-sm break-all">
{selectedBooking.razorpayOrderId || "-"}
</span>
</p>

<p className="mt-3">
<b>Razorpay Payment ID :</b>
<br />
<span className="text-sm break-all">
{selectedBooking.razorpayPaymentId || "-"}
</span>
</p>

</div>

<div className="rounded-2xl border p-5">

<h3 className="mb-4 text-xl font-bold text-[#18B368]">
Refund Details
</h3>

<p>
<b>Refund Amount :</b>
₹{Number(selectedBooking.refundAmount || 0).toLocaleString("en-IN")}
</p>

<p>
<b>Security Deposit Refunded :</b>
{selectedBooking.securityDepositRefunded ? " Yes" : " No"}
</p>

<p>
<b>Refund Status :</b>
{selectedBooking.refundStatus || "None"}
</p>

</div>

<div className="rounded-2xl border p-5">

<h3 className="mb-4 text-xl font-bold text-[#18B368]">
OTP Details
</h3>

<p>
  <b>Pickup OTP :</b>{" "}
  {selectedBooking.pickupOTPVerified
    ? "Verified at yard"
    : pickupOtpReady(selectedBooking)
      ? maskOtpDigits()
      : pickupPaymentMet(selectedBooking)
        ? "Not generated yet"
        : `Collect ${rupees(pickupTopUpAmount(selectedBooking))} more before pickup OTP`}
</p>

<p>
  <b>Pickup Verified :</b>{" "}
  {selectedBooking.pickupOTPVerifiedAt
    ? new Date(selectedBooking.pickupOTPVerifiedAt).toLocaleString("en-IN")
    : "-"}
</p>

<p>
  <b>Rider identity check :</b>{" "}
  {selectedBooking.handoverIdentityVerifiedAt
    ? `Checked by ${selectedBooking.handoverIdentityVerifiedBy || "yard staff"} · ${new Date(selectedBooking.handoverIdentityVerifiedAt).toLocaleString("en-IN")}`
    : "Not recorded"}
</p>

<hr className="my-3"/>

<p>
  <b>Ride Started :</b>{" "}
  {selectedBooking.actualRideStart
    ? new Date(selectedBooking.actualRideStart).toLocaleString("en-IN")
    : "-"}
</p>

<hr className="my-3"/>

<p>
  <b>Ride End OTP :</b>{" "}
  {selectedBooking.rideEndOTP ? maskOtpDigits(selectedBooking.rideEndOTP) : "—"}
</p>

<p>
  <b>Ride Ended :</b>{" "}
  {selectedBooking.actualRideEnd
    ? new Date(selectedBooking.actualRideEnd).toLocaleString("en-IN")
    : "-"}
</p>

<p>
  <b>Expected return :</b>{" "}
  {selectedBooking.expectedReturnDate
    ? new Date(selectedBooking.expectedReturnDate).toLocaleString("en-IN")
    : "Not recorded"}
</p>
<p>
  <b>Late by :</b>{" "}
  {Number(selectedBooking.lateReturnMinutes || 0) > 0
    ? `${Math.floor(Number(selectedBooking.lateReturnMinutes) / 60)}h ${Number(selectedBooking.lateReturnMinutes) % 60}m · staff review ${selectedBooking.lateReturnReviewRequired ? "required" : "complete"} · no automatic fine`
    : "No overrun recorded"}
</p>
<p>
  <b>Start photos missing at return :</b>{" "}
  {selectedBooking.rideStartEvidenceMissingAtReturn ? "Yes · yard return evidence required" : "No / not flagged"}
</p>

<hr className="my-3" />
<p><b>Battery at ride start:</b> {batteryReadingLabel(selectedBooking.batteryStartSnapshot)}</p>
<p><b>Battery at return:</b> {batteryReadingLabel(selectedBooking.batteryEndSnapshot)}</p>
<p>
  <b>Same-pack charge drop:</b>{" "}
  {selectedBooking.batteryDropPercentagePoints == null
    ? "Not comparable (missing/stale reading or pack changed)"
    : `${Number(selectedBooking.batteryDropPercentagePoints).toFixed(1)} percentage points`}
</p>
<p>
  <b>Registered rider confirmed:</b>{" "}
  {selectedBooking.riderCustodyConfirmedAt
    ? `Yes · ${selectedBooking.riderCustodyConfirmedBy || "rider account"} · ${new Date(selectedBooking.riderCustodyConfirmedAt).toLocaleString("en-IN")}`
    : "Not recorded"}
</p>
<p>
  <b>Battery swaps used today:</b>{" "}
  {Number(selectedBooking.batterySwapsUsed || 0)} used
  {selectedBooking.batterySwapsUnlimited
    ? " of 4 allowed today"
    : selectedBooking.batterySwapsIncluded != null
      ? ` of ${Number(selectedBooking.batterySwapsIncluded)} allowed today`
      : " · plan allowance not recorded"}
</p>
{Array.isArray(selectedBooking.batteryRapidDropAlerts) && selectedBooking.batteryRapidDropAlerts.length > 0 ? (
  <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
    <b>Battery review alert</b>
    {selectedBooking.batteryRapidDropAlerts.map((alert: BatteryRapidDropAlertView, index: number) => (
      <p key={`${alert.observedAt || "alert"}-${index}`} className="mt-1">
        {Number(alert.fromPercentage).toFixed(1)}% → {Number(alert.toPercentage).toFixed(1)}% in {Number(alert.windowMinutes).toFixed(1)} min
        {alert.batteryId ? ` · pack ${alert.batteryId}` : " · pack not linked"}. Verify the provider reading and physical pack before taking action.
      </p>
    ))}
  </div>
) : null}

</div>

<BatteryEvidencePanel bookingId={String(selectedBooking.bookingId || "")} />
{Number(selectedBooking.rentalReturnCredit || 0) > 0.009 && (
  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
    <strong>Early return credit review: {rupees(selectedBooking.rentalReturnCredit)}</strong>
    <p className="mt-1">Prepaid rent exceeded the charge for periods used. Review the credit and any tax adjustment before issuing a refund.</p>
  </div>
)}

<div className="rounded-2xl border p-5">

<h3 className="mb-4 text-xl font-bold text-[#18B368]">
Ride Timeline
</h3>

<p>

<b>Ride Start :</b><br/>

{selectedBooking.actualRideStart ?

new Date(selectedBooking.actualRideStart).toLocaleString("en-IN")

:

"-"}

</p>

<br/>

<p>

<b>Ride End :</b><br/>

{selectedBooking.actualRideEnd ?

new Date(selectedBooking.actualRideEnd).toLocaleString("en-IN")

:

"-"}

</p>

<hr className="my-4"/>

<p>
<b>Total Ride Minutes :</b>{" "}
{selectedBooking.totalRideMinutes || 0}
</p>

<p>
<b>Ride Distance :</b>{" "}
{selectedBooking.rideDistanceKm || 0} km
</p>

<p>
<b>Start Odometer :</b>{" "}
{selectedBooking.startOdometer || 0}
</p>

<p>
<b>End Odometer :</b>{" "}
{selectedBooking.endOdometer || 0}
</p>

<p>
<b>Pickup City :</b>{" "}
{selectedBooking.pickupCity || "-"}
</p>

<p>
<b>Current Hub :</b>{" "}
{selectedBooking.currentHub || "-"}
</p>

<p>
<b>End Hub :</b>{" "}
{selectedBooking.endHub || "-"}
</p>

{selectedBooking.actualRideStart &&
 selectedBooking.actualRideEnd && (() => {

const totalMinutes =
Math.floor(
(
new Date(selectedBooking.actualRideEnd).getTime() -
new Date(selectedBooking.actualRideStart).getTime()
) /
1000 /
60
);

const days = Math.floor(totalMinutes / 1440);

const hours = Math.floor((totalMinutes % 1440) / 60);

const minutes = totalMinutes % 60;



return (

<p className="mt-4">

<b>Ride Duration :</b>{" "}

{days > 0 && `${days}d `}

{hours > 0 && `${hours}h `}

{minutes}m

</p>

);

})()}

</div>

<div className="rounded-2xl border p-5 md:col-span-2">

<h3 className="mb-4 text-xl font-bold text-[#18B368]">
Booking Remarks
</h3>

<p className="whitespace-pre-wrap text-gray-700">

{selectedBooking.remarks || "No remarks available."}

</p>

</div>

</div>

</div>

</div>

)}

{otpModalOpen && selectedRideBooking && (

<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">

<div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-2xl">

<h2 className="text-2xl font-bold text-[#0A1134]">
Verify Pickup OTP
</h2>

<p className="mt-2 text-gray-500">
Booking :
<strong>
{" "}
{selectedRideBooking.bookingId}
</strong>
</p>
<p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-900">
  Hand over scooter sticker {selectedRideBooking.vehicleStickerCode ? formatVehicleStickerCode(selectedRideBooking.vehicleStickerCode) : "—"} only after the rider’s KYC identity and pickup OTP are verified.
</p>
<p className="mt-2 text-sm leading-6 text-slate-600">Read the scooter’s battery display now. Its percentage and fitted pack ID will be saved with this booking.</p>

<div className="mt-6">

<label className="mb-2 block font-semibold">
Pickup OTP
</label>

<input
type="text"
value={enteredPickupOTP}
onChange={(e)=>
setEnteredPickupOTP(e.target.value)
}
placeholder="Enter Pickup OTP"
className="
w-full
rounded-xl
border
p-4
outline-none
focus:ring-2
focus:ring-emerald-400
"
/>

</div>

<div className="mt-4">
  <label className="mb-2 block font-semibold">Battery at handover (%)</label>
  <input
    type="number"
    min={0}
    max={100}
    step="0.1"
    inputMode="decimal"
    required
    value={enteredHandoverBatteryPct}
    onChange={(e) => setEnteredHandoverBatteryPct(e.target.value)}
    placeholder="Read scooter display"
    className="w-full rounded-xl border p-4 outline-none focus:ring-2 focus:ring-emerald-400"
  />
</div>

<div className="mt-8 flex justify-end gap-3">

<button
onClick={()=>{
setOtpModalOpen(false);
setSelectedRideBooking(null);
setEnteredHandoverBatteryPct("");
}}
className="
rounded-xl
bg-gray-200
px-5
py-3
font-semibold
"
>

Cancel

</button>

<button
onClick={async()=>{

setOtpModalOpen(false);

await startRide(
selectedRideBooking,
enteredPickupOTP,
enteredHandoverBatteryPct
);

}}
className="
rounded-xl
bg-green-600
px-5
py-3
font-semibold
text-white
"
>

Verify & Start Ride

</button>

</div>

</div>

</div>

)}

{rideEndModalOpen && selectedEndRideBooking && (

<BookingDialog title={staffClosingRide ? "Staff-confirmed return" : "Complete ride"} onClose={() => {
  setRideEndModalOpen(false); setSelectedEndRideBooking(null); setStaffClosingRide(false);
  setStaffCloseConfirmed(false); setStaffCloseReason("");
  setEnteredReturnBatteryPct(""); setReturnVehicleStatus("Available"); setReturnVehicleStatusNote("");
}}>

<p className="mt-2 text-gray-500">
Booking :
<strong>
{" "}
{selectedEndRideBooking.bookingId}
</strong>
</p>
<p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-900">
  Confirm the returned scooter is sticker {selectedEndRideBooking.vehicleStickerCode ? formatVehicleStickerCode(selectedEndRideBooking.vehicleStickerCode) : "—"} before closing this ride.
</p>
<p className="mt-2 text-sm leading-6 text-slate-600">Read the scooter’s display at return. EVUDDY will compare it with the handover reading only when the fitted battery ID matches.</p>
{Number(selectedEndRideBooking.pendingAmount || 0) > 0 ? (
  <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
    {["DAILY", "PERIOD_END"].includes(selectedEndRideBooking.rentalPaymentMode)
      ? "Periodic rental: accept the return and collect the final balance after the used periods are calculated."
      : `Remaining due ${rupees(selectedEndRideBooking.pendingAmount)}. Record the final payment before closing this return.`}
  </p>
) : null}

{!staffClosingRide ? <div className="mt-6">

<label className="mb-2 block font-semibold">
Ride End OTP
</label>

<input
type="text"
value={enteredRideEndOTP}
onChange={(e)=>
setEnteredRideEndOTP(e.target.value)
}
placeholder="Enter Ride End OTP"
className="
w-full
rounded-xl
border
p-4
outline-none
focus:ring-2
focus:ring-emerald-400
"
/>

</div> : <div className="mt-5 space-y-3 rounded-xl border border-orange-200 bg-orange-50 p-4">
  <p className="text-sm font-semibold text-orange-950">Use only after speaking with the rider and physically receiving the scooter. This records a staff-confirmed return; it does not create or verify a rider OTP.</p>
  <label className="flex items-start gap-2 text-sm text-slate-800"><input type="checkbox" checked={staffCloseConfirmed} onChange={event => setStaffCloseConfirmed(event.target.checked)} /> Rider confirmed the return by phone or in person, and yard staff have the scooter.</label>
  <label className="block text-sm font-semibold text-slate-800">Reason / confirmation note<textarea value={staffCloseReason} onChange={event => setStaffCloseReason(event.target.value)} maxLength={400} rows={2} className="mt-1 w-full rounded-xl border p-3 font-normal" placeholder="Example: Rider confirmed by phone; scooter received at hub." /></label>
  {["Daily", "Weekly", "Monthly"].includes(String(selectedEndRideBooking.rentalMode)) && (
    <div className="space-y-3 rounded-xl border border-emerald-200 bg-white p-3">
      <p className="font-bold text-emerald-950">Rider wants to continue?</p>
      <p className="text-sm text-slate-600">Keep {selectedEndRideBooking.vehicleId} allocated to this rider while you extend or change the plan. The scooter stays out of the booking list. If a replacement is needed, use Replace scooter in the next form.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!staffCloseConfirmed || staffCloseReason.trim().length < 5} onClick={() => continueFromStaffReturn("extend")} className="rounded-lg bg-violet-700 px-3 py-2 font-semibold text-white disabled:opacity-50">Keep scooter & extend</button>
        <button type="button" disabled={!staffCloseConfirmed || staffCloseReason.trim().length < 5} onClick={() => continueFromStaffReturn("change")} className="rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white disabled:opacity-50">Keep scooter & change plan</button>
      </div>
      <p className="text-xs text-slate-500">To end the ride and release the scooter instead, complete the return details below.</p>
    </div>
  )}
</div>}

<div className="mt-4">
  <label className="mb-2 block font-semibold">Battery at return (%)</label>
  <input
    type="number"
    min={0}
    max={100}
    step="0.1"
    inputMode="decimal"
    required
    value={enteredReturnBatteryPct}
    onChange={(e) => setEnteredReturnBatteryPct(e.target.value)}
    placeholder="Read scooter display"
    className="w-full rounded-xl border p-4 outline-none focus:ring-2 focus:ring-emerald-400"
  />
</div>

<div className="mt-6">

<label className="mb-2 block font-semibold">
End Hub
</label>

<input
type="text"
value={enteredEndHub}
onChange={(e)=>
setEnteredEndHub(e.target.value)
}
placeholder="Enter End Hub"
className="
w-full
rounded-xl
border
p-4
outline-none
focus:ring-2
focus:ring-emerald-400
"
/>

</div>

<div className="mt-4">
  <label className="mb-2 block font-semibold">Scooter status after yard inspection</label>
  <select value={returnVehicleStatus} onChange={event => setReturnVehicleStatus(event.target.value as "Available" | "Maintenance" | "Damaged")} className="w-full rounded-xl border bg-white p-4 outline-none focus:ring-2 focus:ring-emerald-400">
    <option value="Available">Available for the next booking</option>
    <option value="Maintenance">Send to maintenance</option>
    <option value="Damaged">Mark damaged</option>
  </select>
  {returnVehicleStatus !== "Available" ? <label className="mt-3 block font-semibold">Maintenance / damage note<textarea value={returnVehicleStatusNote} onChange={event => setReturnVehicleStatusNote(event.target.value)} maxLength={400} rows={2} className="mt-1 w-full rounded-xl border p-3 font-normal" placeholder="Briefly describe the issue found at the yard" /></label> : <p className="mt-2 text-xs text-slate-500">Available scooters return to the rider booking list immediately after the ride closes.</p>}
</div>

<div className="mt-8 flex justify-end gap-3">

<button
onClick={()=>{
setRideEndModalOpen(false);
setSelectedEndRideBooking(null);
setStaffClosingRide(false);
setReturnVehicleStatus("Available");
setReturnVehicleStatusNote("");
}}
className="
rounded-xl
bg-gray-200
px-5
py-3
font-semibold
"
>
Cancel
</button>

<button
onClick={async()=>{

await endRide(
selectedEndRideBooking,
enteredRideEndOTP,
enteredEndHub,
enteredReturnBatteryPct,
staffClosingRide,
staffCloseReason,
  staffCloseConfirmed,
  returnVehicleStatus,
  returnVehicleStatusNote
);

}}
className="
rounded-xl
bg-orange-600
px-5
py-3
font-semibold
text-white
"
>

{staffClosingRide ? "Confirm staff return" : "Verify & Complete Ride"}

</button>

</div>

</BookingDialog>

)}

</PageContainer>
);
}
