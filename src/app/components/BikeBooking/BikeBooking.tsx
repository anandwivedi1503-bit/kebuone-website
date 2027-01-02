"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { auth } from "@/lib/firebase";
import { onAuthStateChanged } from "firebase/auth";
import {
  ArrowLeft,
  Bike,
  CheckCircle2,
  CreditCard,
  Download,
  MapPin,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { gstBreakdownInclusive } from "@/lib/gst";
import { downloadHtmlFile } from "@/lib/dashboardExport";
import { notifyBrowser } from "@/lib/notifyBrowser";
import {
  COMPANY_SECURITY_DEPOSIT,
  RENTAL_PLAN_TIERS,
  rentalPlanById,
  type RentalTierDuration,
} from "@/lib/rentalPlans";
import {
  getRiderPayableRentalFare,
  isBookableRentalPlan,
  normalizeRiderRentalMode,
} from "@/lib/riderRentalPlan";
import { MicSlot, PREMIUM_BTN, PREMIUM_FIELD } from "../FormVoice/FormVoiceDock";
import { BOOKING_BTN_OUTLINE, BOOKING_BTN_PRIMARY, BOOKING_BTN_SECONDARY } from "@/lib/bookingUi";
import RideSwipeControl from "./RideSwipeControl";
import YellowScooterImg from "../Brand/YellowScooterImg";
import BatteryEvidenceCapture from "./BatteryEvidenceCapture";
import BatterySwapCapture from "./BatterySwapCapture";
import RiderSwapReportCard from "./RiderSwapReportCard";
import RiderComplaintTicket from "./RiderComplaintTicket";
import RideReviewCard from "../RideReview/RideReviewCard";
import { isRecentCompletedRide } from "@/lib/riderCompletion";
import { isUnpaidPrePaymentReserve } from "@/lib/unpaidPrePaymentReserve";
import { formatVehicleStickerCode } from "@/lib/vehicleStickerCode";
import { useHomeCatalog } from "../HomeCatalog/useHomeCatalog";
import { rentalUnitLabel, rentalUnitLimit } from "@/lib/rentalSchedule";
import { rentalPaymentMode as parseRentalPaymentMode, rentalPaymentSnapshot, type RentalPaymentMode } from "@/lib/rentalPaymentSchedule";
import {
  minRiderPaymentInr,
  reserveExpiredMessage,
  validateRiderPaymentAmount,
} from "@/lib/bookingReserveTimeout";
import {
  clearRentalDraft,
  clearRiderBookingLock,
  loadRentalDraft,
  markRiderBookingLock,
  rememberRiderProfile,
  resetRiderBookingChoice,
  saveRentalDraft,
  setChosenPlan,
  shouldAutoResumeOpenBooking,
  shouldPresentCompletedRide,
  syncPlanFromActiveBooking,
} from "@/lib/riderPlanGate";

type MineBooking = {
  _id?: string;
  bookingId?: string;
  vehicleId?: string;
  vehicleStickerCode?: string;
  vehicleModel?: string;
  vehicleNumber?: string;
  batteryPercentage?: number | null;
  currentHub?: string;
  startHub?: string;
  pickupHubName?: string;
  pickupCity?: string;
  rentalMode?: string;
  rentalPaymentMode?: string;
  actualRideStart?: string;
  rentalConfirmedThrough?: string;
  rentalHours?: number;
  rentalUnits?: number;
  rentalPlanId?: string;
  rentalPlanName?: string;
  paymentDue?: number;
  receivedAmount?: number;
  pendingAmount?: number;
  paymentStatus?: string;
  cashAtYardRequestedAt?: string | Date | null;
  rideStatus?: string;
  pickupOtpTestMode?: boolean;
  pickupOTPVerified?: boolean;
  pickupOTP?: string;
  rideEndOTP?: string;
  riderReturnedAt?: string;
  completedAt?: string;
  actualRideEnd?: string;
  batterySwapsUsed?: number;
  batterySwapsIncluded?: number;
  batterySwapsUnlimited?: boolean;
  securityDeposit?: number;
  securityDepositRequired?: number;
  securityDepositHeld?: number;
  securityDepositCollected?: number;
  securityDepositCarried?: number;
  securityDepositPending?: number;
  securityDepositRefunded?: boolean;
  rateApplied?: number;
  totalAmount?: number;
  gstAmount?: number;
  firstRideFree?: boolean;
  referralRewardDaysApplied?: number;
  referralRentalDiscountAmount?: number;
};

type RazorpayResponse = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayInstance = {
  open: () => void;
  on: (event: string, handler: (response: { error?: { description?: string } }) => void) => void;
};

type RazorpayOptions = import("@/types/razorpay-window").RazorpayCheckoutOptions;

type Vehicle = {
  _id: string;
  vehicleId: string;
  stickerCode?: string;
  registrationNumber?: string;
  chassisNumber?: string;
  vehicleType?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  batteryType?: string;
  registrationType?: string;
  dailyRate?: number;
  weeklyRate?: number;
  monthlyRate?: number;
  hourlyRate?: number;
  securityDeposit?: number;
  batteryPercentage?: number | null;
  currentHub?: string;
  vehicleStatus?: string;
};

type Hub = {
  _id?: string;
  hubName?: string;
  hubCode?: string;
  hubLocation?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  customerRating?: number;
  ratingsCount?: number;
};

type CityRecord = {
  _id?: string;
  cityName: string;
  state?: string;
  status?: string;
};

const nameRegex = /^[A-Za-z][A-Za-z\s'.-]{2,79}$/;
const phoneRegex = /^[6-9]\d{9}$/;

const formatINR = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);

const cleanName = (value: string) => value.trim().replace(/\s+/g, " ");
const cleanDigits = (value: string) => value.replace(/\D/g, "");
const normalizeIndianPhone = (value: string) => {
  const digits = cleanDigits(value);

  if (!digits) return "";

  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }

  if (digits.length === 10) {
    return digits;
  }

  if (digits.length > 10) {
    return digits.slice(-10);
  }

  return digits;
};
const amount = (value: unknown) => {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
};
const normalizeText = (value: unknown) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const normalizeBookingId = (value: unknown) =>
  String(value || "")
    .trim()
    .toUpperCase();

export default function BikeBooking() {
  const { catalog: homeCatalog } = useHomeCatalog();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(() => loadRentalDraft()?.step || 1);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
const [cities, setCities] = useState<CityRecord[]>([]);
const [loading, setLoading] = useState(true);
  const [locatingHub, setLocatingHub] = useState(false);
  const [locationHint, setLocationHint] = useState("");
  const [saving, setSaving] = useState(false);

  const [riderName, setRiderName] = useState("");
  const [riderPhone, setRiderPhone] = useState("");
  const [riderEmail, setRiderEmail] = useState("");
  const [city, setCity] = useState(() => loadRentalDraft()?.city || "");
  const [hub, setHub] = useState(() => loadRentalDraft()?.hub || "");
  const [selectedBike, setSelectedBike] = useState(() => loadRentalDraft()?.selectedBike || "");
  const [bikeSearch, setBikeSearch] = useState(() => loadRentalDraft()?.bikeSearch || "");
  const [rentalMode, setRentalMode] = useState<
    "Hourly" | "Daily" | "Weekly" | "Monthly"
  >(() => normalizeRiderRentalMode(loadRentalDraft()?.rentalMode));
  const [rentalPlanId, setRentalPlanId] = useState(
    () => rentalPlanById(loadRentalDraft()?.rentalPlanId)?.id || "lite",
  );
  const [rentalPaymentMode, setRentalPaymentMode] = useState<RentalPaymentMode>(() =>
    parseRentalPaymentMode(loadRentalDraft()?.rentalPaymentMode)
  );
  const [rentalStart, setRentalStart] = useState<string | undefined>();
  const [rentalConfirmedThrough, setRentalConfirmedThrough] = useState<string | undefined>();
  const [, setScheduleClock] = useState(0);
  const [rentalUnits, setRentalUnits] = useState(() => {
    const draft = loadRentalDraft();
    const n = Number(draft?.rentalUnits ?? draft?.rentalHours ?? 1);
    return Number.isFinite(n) ? Math.min(72, Math.max(1, Math.round(n))) : 1;
  });
  const [referenceBy, setReferenceBy] = useState(() => loadRentalDraft()?.referenceBy || "");

  const [bookingId, setBookingId] = useState("");
  const [bookingMongoId, setBookingMongoId] = useState("");
  const [bookingDone, setBookingDone] = useState(false);
  const [carriedDeposit, setCarriedDeposit] = useState(0);

  const [paymentAmount, setPaymentAmount] = useState("");
  const paymentAmountEditedRef = useRef(false);
  const [paidAmount, setPaidAmount] = useState(0);
  const [pendingAmount, setPendingAmount] = useState(0);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [cashAtYardRequestedAt, setCashAtYardRequestedAt] = useState("");
  const [paymentPreferenceBusy, setPaymentPreferenceBusy] = useState(false);
const [pickupOtp, setPickupOtp] = useState("");
  const [rideEndOtp, setRideEndOtp] = useState("");
  const [rideStatus, setRideStatus] = useState("");
  const [riderGpsStatus, setRiderGpsStatus] = useState("");
  const [riderGpsUpdatedAt, setRiderGpsUpdatedAt] = useState("");
  const [pickupOtpVerified, setPickupOtpVerified] = useState(false);
  const [riderReturnedAt, setRiderReturnedAt] = useState("");
  const [rideSwipeBusy, setRideSwipeBusy] = useState(false);
  const [startBatteryEvidenceSaved, setStartBatteryEvidenceSaved] = useState(false);
  const [returnBatteryEvidenceSaved, setReturnBatteryEvidenceSaved] = useState(false);
  const [batterySwapsUsed, setBatterySwapsUsed] = useState(0);
  const [batterySwapsIncluded, setBatterySwapsIncluded] = useState(0);
  const [batterySwapsUnlimited, setBatterySwapsUnlimited] = useState(false);
  const [bookingRentalPlanName, setBookingRentalPlanName] = useState("");
  useEffect(() => {
    setStartBatteryEvidenceSaved(false);
    setReturnBatteryEvidenceSaved(false);
  }, [bookingId]);
  const [paymentMessage, setPaymentMessage] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [bookingPaymentStatus, setBookingPaymentStatus] = useState("");
  const [bookingTotal, setBookingTotal] = useState(0);
  const [riderDepositAmount, setRiderDepositAmount] = useState(COMPANY_SECURITY_DEPOSIT);
  const [securityDepositHeld, setSecurityDepositHeld] = useState(0);
  const [securityDepositCollected, setSecurityDepositCollected] = useState(0);
  const [securityDepositPending, setSecurityDepositPending] = useState(COMPANY_SECURITY_DEPOSIT);
  const [pickupOtpTestMode, setPickupOtpTestMode] = useState(false);
  const [firstRideFree, setFirstRideFree] = useState(false);
  const [referralRewardDaysApplied, setReferralRewardDaysApplied] = useState(0);
  const [referralRentalDiscountAmount, setReferralRentalDiscountAmount] = useState(0);
  const [reservedBike, setReservedBike] = useState<Vehicle | null>(null);
  const [reservedHub, setReservedHub] = useState<Hub | null>(null);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [riderId, setRiderId] = useState("");
  const [firebaseIdToken, setFirebaseIdToken] = useState("");
  const [walletAvailable, setWalletAvailable] = useState(0);
  const [walletStatus, setWalletStatus] = useState("");
  const [isRentToOwn, setIsRentToOwn] = useState(false);
  const [receipts, setReceipts] = useState<
    Array<{
      transactionId?: string;
      invoiceNumber?: string;
      amount?: number;
      gstAmount?: number;
      paymentMethod?: string;
      remarks?: string;
      createdAt?: string;
    }>
  >([]);
  const [myReviews, setMyReviews] = useState<
    Array<{
      reviewId?: string;
      bookingId?: string;
      stars?: number;
      status?: string;
      staffReply?: string;
      comment?: string;
    }>
  >([]);
  const [pastRides, setPastRides] = useState<
    Array<{
      bookingId?: string;
      rideStatus?: string;
      vehicleModel?: string;
      startHub?: string;
      pickupCity?: string;
      canReview?: boolean;
      reviewStars?: number | null;
      reviewStatus?: string | null;
      completedAt?: string;
    }>
  >([]);
  const [hasMoreReceipts, setHasMoreReceipts] = useState(false);
  const [loadingMoreReceipts, setLoadingMoreReceipts] = useState(false);
  const [hasMorePastRides, setHasMorePastRides] = useState(false);
  const [loadingMorePastRides, setLoadingMorePastRides] = useState(false);
  const receiptCursorRef = useRef("");
  const pastRideCursorRef = useRef("");
  const loadingMoreReceiptsRef = useRef(false);
  const loadingMorePastRidesRef = useRef(false);
  const [otpSmsStatus, setOtpSmsStatus] = useState("");
  const otpSmsKeyRef = useRef("");
  const lastRiderGpsSentAtRef = useRef(0);
  const recoverPayRef = useRef(false);
  const rentalDraftHydrated = useRef(true);
  const bookingMongoIdRef = useRef("");
  const bookingIdRef = useRef("");

  const hydrateFromMine = (active: MineBooking, mode: "open" | "completed") => {
    const ride = mode === "completed" ? "Completed" : String(active.rideStatus || "");
    setBookingId(String(active.bookingId || ""));
    setBookingMongoId(String(active._id || ""));
    bookingIdRef.current = String(active.bookingId || "");
    bookingMongoIdRef.current = String(active._id || "");
    setBookingDone(true);
    setRentalPaymentMode(parseRentalPaymentMode(active.rentalPaymentMode));
    setRentalStart(active.actualRideStart);
    setRentalConfirmedThrough(active.rentalConfirmedThrough);
    setStep(4);
    setCity(String(active.pickupCity || city || ""));
    setHub(String(active.startHub || active.pickupHubName || hub || ""));
    setSelectedBike(String(active.vehicleId || ""));
    setRentalMode(
      (["Hourly", "Daily", "Weekly", "Monthly"].includes(String(active.rentalMode))
        ? active.rentalMode
        : "Daily") as "Hourly" | "Daily" | "Weekly" | "Monthly"
    );
    setRentalUnits(
      Math.min(
        rentalUnitLimit(String(active.rentalMode || "Daily")),
        Math.max(1, Math.round(Number(active.rentalUnits ?? active.rentalHours) || 1))
      )
    );
    if (active.rentalPlanId) {
      setRentalPlanId(rentalPlanById(active.rentalPlanId)?.id || "lite");
    }
    setIsRentToOwn(String(active.rentalMode || "") === "Rent To Own");
    setFirstRideFree(active.firstRideFree === true);
    setReferralRewardDaysApplied(Math.max(0, Number(active.referralRewardDaysApplied || 0)));
    setReferralRentalDiscountAmount(Math.max(0, Number(active.referralRentalDiscountAmount || 0)));
    const requiredDeposit = Number(active.securityDepositRequired || active.securityDeposit || COMPANY_SECURITY_DEPOSIT);
    const heldDeposit = Number(active.securityDepositHeld || 0);
    const collectedDeposit = Number(active.securityDepositCollected ?? heldDeposit);
    setCarriedDeposit(Number(active.securityDepositCarried || 0));
    setRiderDepositAmount(requiredDeposit);
    setSecurityDepositHeld(heldDeposit);
    setSecurityDepositCollected(Math.max(collectedDeposit, Number(active.securityDepositCarried || 0)));
    setSecurityDepositPending(Number(active.securityDepositPending ?? Math.max(0, requiredDeposit - Math.max(collectedDeposit, Number(active.securityDepositCarried || 0)))));
    const testMode = Boolean(active.pickupOtpTestMode);
    setPickupOtpTestMode(testMode);
    const due = Number(active.paymentDue || 0);
    const received = Number(active.receivedAmount || 0);
    const pending = Number(active.pendingAmount || 0);
    setBookingTotal(due || received + pending);
    setPaidAmount(received);
    const completedBalance = mode === "completed" && ["DAILY", "PERIOD_END"].includes(active.rentalPaymentMode || "") ? pending : 0;
    setPendingAmount(mode === "completed" ? completedBalance : pending);
    const payDue = mode === "completed" ? completedBalance : pending > 0.009 ? pending : due || 0;
    if (!paymentAmountEditedRef.current) {
      if (payDue > 0.009) {
      const bounds = minRiderPaymentInr({
        paymentDue: due || payDue,
        securityDeposit: active.securityDeposit,
        receivedAmount: received,
        pendingAmount: pending,
        rateApplied: active.rateApplied,
        totalAmount: active.totalAmount,
        gstAmount: active.gstAmount,
        firstRideFree: active.firstRideFree === true,
        rentalMode: active.rentalMode,
        rentalPaymentMode: active.rentalPaymentMode,
        actualRideStart: active.actualRideStart,
        rentalConfirmedThrough: active.rentalConfirmedThrough,
        rideStatus: ride,
      }, { pickupOtpTestMode: testMode });
      setPaymentAmount(
        String(parseRentalPaymentMode(active.rentalPaymentMode) !== "UPFRONT"
          ? rentalPaymentSnapshot(active).dueNow : bounds.firstPayment && bounds.min > 0 ? bounds.min : payDue)
      );
      } else {
        setPaymentAmount(String(payDue));
      }
    }
    setBookingPaymentStatus(String(active.paymentStatus || "Pending"));
    const cashRequestedAt = active.cashAtYardRequestedAt
      ? String(active.cashAtYardRequestedAt)
      : "";
    setCashAtYardRequestedAt(cashRequestedAt);
    setPaymentSuccess((mode === "completed" && completedBalance <= 0.009) || (pending <= 0.009 && received > 0));
    setRideStatus(ride);
    setBatterySwapsUsed(Math.max(0, Number(active.batterySwapsUsed || 0)));
    setBatterySwapsIncluded(Math.max(0, Number(active.batterySwapsIncluded || 0)));
    setBatterySwapsUnlimited(active.batterySwapsUnlimited === true);
    setBookingRentalPlanName(String(active.rentalPlanName || ""));
    setPickupOtpVerified(Boolean(active.pickupOTPVerified) || mode === "completed");
    setPickupOtp(mode === "completed" ? "" : String(active.pickupOTP || ""));
    setRideEndOtp(mode === "completed" ? "" : String(active.rideEndOTP || ""));
    setRiderReturnedAt(
      active.riderReturnedAt
        ? String(active.riderReturnedAt)
        : mode === "completed"
          ? String(active.completedAt || active.actualRideEnd || "")
          : ""
    );
    setReservedBike({
      _id: String(active.vehicleId || ""),
      vehicleId: String(active.vehicleId || ""),
      stickerCode: String(active.vehicleStickerCode || ""),
      vehicleModel: active.vehicleModel,
      registrationNumber: active.vehicleNumber,
      batteryPercentage: active.batteryPercentage,
      currentHub: active.currentHub || active.startHub,
    });
    setReservedHub({
      hubName: active.pickupHubName || active.startHub,
      hubCode: active.startHub,
      hubLocation: "",
    });
    if (mode === "completed") {
      clearRiderBookingLock();
      setMessage("Thank you for riding with EVUDDY. The yard has taken the scooter back.");
      return;
    }
    markRiderBookingLock();
    setMessage(
      pending > 0.009
        ? `Open booking ${active.bookingId}. Paid ${received}. Pending ${pending}. Pay remaining here with Razorpay or give cash to the yard manager. Ride end OTP is issued only after remaining is ₹0.`
        : `Open booking ${active.bookingId}. Payment for this cycle is complete.`
    );
  };

  const loadReceipts = async (token: string, loadOlder = false) => {
    if (loadOlder && (!receiptCursorRef.current || loadingMoreReceiptsRef.current)) return;
    if (loadOlder) {
      loadingMoreReceiptsRef.current = true;
      setLoadingMoreReceipts(true);
    }
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (loadOlder) params.set("cursor", receiptCursorRef.current);
      const response = await fetch(`/api/receipts/mine?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json();
      if (!data.success || !Array.isArray(data.data)) return;
      const rows = data.data;
      setReceipts((current) => {
        const key = (row: (typeof rows)[number]) => String(row.transactionId || row.invoiceNumber || "");
        if (loadOlder) {
          const seen = new Set(current.map(key));
          return [...current, ...rows.filter((row: (typeof rows)[number]) => !seen.has(key(row)))];
        }
        const seen = new Set(rows.map(key));
        return [...rows, ...current.filter((row) => !seen.has(key(row)))];
      });
      if (loadOlder || !receiptCursorRef.current) {
        receiptCursorRef.current = String(data.pagination?.nextCursor || "");
      }
      setHasMoreReceipts(Boolean(data.pagination?.hasMore));
    } catch (error) {
      console.error("RIDER RECEIPTS LOAD ERROR:", error);
    } finally {
      if (loadOlder) {
        loadingMoreReceiptsRef.current = false;
        setLoadingMoreReceipts(false);
      }
    }
  };

  const loadPastRides = async (token: string, loadOlder = false) => {
    if (loadOlder && (!pastRideCursorRef.current || loadingMorePastRidesRef.current)) return;
    if (loadOlder) {
      loadingMorePastRidesRef.current = true;
      setLoadingMorePastRides(true);
    }
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (loadOlder) params.set("cursor", pastRideCursorRef.current);
      const response = await fetch(`/api/bookings/history?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json();
      if (!data.success || !Array.isArray(data.data)) return;
      const rows = data.data;
      setPastRides((current) => {
        if (loadOlder) {
          const seen = new Set(current.map((row) => String(row.bookingId || "")));
          return [...current, ...rows.filter((row: (typeof rows)[number]) => !seen.has(String(row.bookingId || "")))];
        }
        const seen = new Set(rows.map((row: (typeof rows)[number]) => String(row.bookingId || "")));
        return [...rows, ...current.filter((row) => !seen.has(String(row.bookingId || "")))];
      });
      if (loadOlder || !pastRideCursorRef.current) {
        pastRideCursorRef.current = String(data.pagination?.nextCursor || "");
      }
      setHasMorePastRides(Boolean(data.pagination?.hasMore));
    } catch (error) {
      console.error("RIDER HISTORY LOAD ERROR:", error);
    } finally {
      if (loadOlder) {
        loadingMorePastRidesRef.current = false;
        setLoadingMorePastRides(false);
      }
    }
  };

  const loadReviewExtras = async (token: string) => {
    try {
      const [reviewRes] = await Promise.all([
        fetch("/api/reviews/mine", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }),
        loadPastRides(token),
      ]);
      const reviewData = await reviewRes.json();
      if (reviewData.success && Array.isArray(reviewData.data)) {
        setMyReviews(reviewData.data);
      }
    } catch {}
  };

  const loadData = async (selectedCity = "", silent = false) => {
  try {
    if (!silent) {
    setLoading(true);
    setError("");
    }

    const hubUrl = selectedCity
      ? `/api/hubs?city=${encodeURIComponent(selectedCity)}`
      : "/api/hubs";
    const vehicleUrl = selectedCity
      ? `/api/vehicles?city=${encodeURIComponent(selectedCity)}`
      : "/api/vehicles";

    const [vehicleRes, cityRes, hubRes] = await Promise.all([
      fetch(vehicleUrl),
      fetch("/api/cities"),
      fetch(hubUrl),
    ]);

    const vehicleData = await vehicleRes.json();
    const cityData = await cityRes.json();
    const hubData = await hubRes.json();

    if (vehicleData.success) {
      setVehicles(vehicleData.data || []);
    } else {
      throw new Error(vehicleData.message || "Unable to load vehicles.");
    }

    if (cityData.success) {
      setCities(cityData.data || []);
    } else {
      throw new Error(cityData.message || "Unable to load cities.");
    }

    if (hubData.success) {
      setHubs(hubData.data || []);
    } else {
      throw new Error(hubData.message || "Unable to load hubs.");
    }

    if ((cityData.data || []).length === 0) {
      setError("No cities available. Admin must add cities and active hubs first.");
    }
  } catch (loadError) {
    if (!silent) {
    setError(
      loadError instanceof Error
        ? loadError.message
        : "Unable to load booking data. Please refresh."
    );
    }
  } finally {
    if (!silent) setLoading(false);
  }
};

  const useMyLocationForHub = () => {
    if (!navigator.geolocation) {
      setLocationHint("Location is unavailable in this browser. Choose a Lucknow pickup hub manually.");
      return;
    }

    setLocatingHub(true);
    setLocationHint("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const candidates = hubs.filter((item) => {
          const lat = Number(item.latitude);
          const lng = Number(item.longitude);
          return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) > 0.01 && Math.abs(lng) > 0.01;
        });
        const distanceKm = (lat: number, lng: number, hubLat: number, hubLng: number) => {
          const radians = (degree: number) => (degree * Math.PI) / 180;
          const dLat = radians(hubLat - lat);
          const dLng = radians(hubLng - lng);
          const a =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(radians(lat)) * Math.cos(radians(hubLat)) * Math.sin(dLng / 2) ** 2;
          return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        };
        const nearest = candidates
          .map((item) => ({
            item,
            distance: distanceKm(coords.latitude, coords.longitude, Number(item.latitude), Number(item.longitude)),
          }))
          .sort((a, b) => a.distance - b.distance)[0];

        setLocatingHub(false);
        if (!nearest || nearest.distance > 50) {
          setLocationHint(
            "No active EVUDDY pickup hub was found near your current location. You can still choose a Lucknow hub manually if you plan to collect your EV there."
          );
          return;
        }

        setCity(String(nearest.item.city || "Lucknow"));
        setHub(String(nearest.item.hubCode || nearest.item.hubName || ""));
        setSelectedBike("");
        setLocationHint(
          `Nearest hub selected: ${nearest.item.hubName || nearest.item.hubCode} · about ${Math.round(nearest.distance)} km away. Your GPS coordinates are not saved.`
        );
      },
      (positionError) => {
        setLocatingHub(false);
        setLocationHint(
          positionError.code === positionError.PERMISSION_DENIED
            ? "Location permission was declined. Choose a Lucknow pickup hub manually."
            : "Could not read your location. Check browser location settings or choose a Lucknow hub manually."
        );
      },
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 60_000 }
    );
  };

useEffect(() => {
  void loadData();
}, []);

useEffect(() => {
  if (!rentalDraftHydrated.current) return;
  if (bookingDone && rideStatus !== "Completed" && rideStatus !== "Cancelled") {
    markRiderBookingLock();
    setChosenPlan("rental");
    return;
  }
  if (bookingDone && (rideStatus === "Completed" || rideStatus === "Cancelled")) {
    clearRiderBookingLock();
    return;
  }
  saveRentalDraft({
    step,
    city,
    hub,
    selectedBike,
    rentalMode,
    rentalPlanId,
    rentalPaymentMode,
    rentalHours: rentalMode === "Hourly" ? rentalUnits : 1,
    rentalUnits,
    bikeSearch,
    referenceBy,
  });
}, [step, city, hub, selectedBike, rentalMode, rentalPlanId, rentalPaymentMode, rentalUnits, bikeSearch, referenceBy, bookingDone, rideStatus]);

useEffect(() => {
  if (!city) return;
  void loadData(city);
}, [city]);

useEffect(() => {
  const timer = window.setInterval(() => {
    if (bookingDone) return;
    void loadData(city, true);
  }, 12000);
  return () => window.clearInterval(timer);
}, [city, bookingDone]);

useEffect(() => {
  if (!bookingDone || !firebaseIdToken) return;
  const refreshMine = async () => {
    try {
      const mineRes = await fetch("/api/bookings/mine", {
        headers: { Authorization: `Bearer ${firebaseIdToken}` },
        cache: "no-store",
      });
      const mineData = await mineRes.json();
      const active = mineData.data as MineBooking | null;
      const lastCompleted = mineData.lastCompleted as MineBooking | null;
      if (!mineData.success) return;
      if (mineData.reserveExpired) {
        clearRiderBookingLock();
        setBookingDone(false);
        setBookingMongoId("");
        setBookingId("");
        bookingMongoIdRef.current = "";
        bookingIdRef.current = "";
        setStep(1);
        setError(
          mineData.reserveExpiredMessage || reserveExpiredMessage()
        );
        return;
      }
      if (shouldAutoResumeOpenBooking(active)) {
      setPaidAmount(Number(active.receivedAmount || 0));
      setPendingAmount(Number(active.pendingAmount || 0));
      setBookingPaymentStatus(String(active.paymentStatus || ""));
      setCashAtYardRequestedAt(active.cashAtYardRequestedAt ? String(active.cashAtYardRequestedAt) : "");
      setRideStatus(String(active.rideStatus || ""));
      setPickupOtpTestMode(Boolean(active.pickupOtpTestMode));
      setPickupOtpVerified(Boolean(active.pickupOTPVerified));
      setPickupOtp(String(active.pickupOTP || ""));
      setRideEndOtp(String(active.rideEndOTP || ""));
      setRiderReturnedAt(active.riderReturnedAt ? String(active.riderReturnedAt) : "");
      setIsRentToOwn(String(active.rentalMode || "") === "Rent To Own");
      if (Number(active.pendingAmount || 0) <= 0.009) setPaymentSuccess(true);
      try {
        await loadReceipts(firebaseIdToken);
        await loadReviewExtras(firebaseIdToken);
      } catch {}
      if (
        Number(active.receivedAmount || 0) <= 0.009 &&
        Number(active.pendingAmount || 0) > 0.009 &&
        !recoverPayRef.current
      ) {
        recoverPayRef.current = true;
        const recoverRes = await fetch("/api/razorpay/verify-payment", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${firebaseIdToken}`,
          },
          body: JSON.stringify({
            bookingMongoId: String(active._id || ""),
            recover: true,
            firebaseIdToken,
          }),
        });
        const recoverData = await recoverRes.json();
        if (recoverData.success) {
          setPaidAmount(Number(recoverData.receivedAmount || recoverData.paidAmount || 0));
          setPendingAmount(Number(recoverData.pendingAmount || 0));
          setBookingPaymentStatus(String(recoverData.paymentStatus || ""));
          if (recoverData.pickupOTP) setPickupOtp(String(recoverData.pickupOTP));
          if (recoverData.rideEndOTP) setRideEndOtp(String(recoverData.rideEndOTP));
          if (Number(recoverData.pendingAmount || 0) <= 0.009) setPaymentSuccess(true);
          setError("");
          setMessage(
            recoverData.message ||
              "Payment found on Razorpay and attached to this booking."
          );
        }
      }
        return;
      }
      const sameCompleted =
        Boolean(lastCompleted?._id) &&
        (String(lastCompleted?._id) === bookingMongoIdRef.current ||
          String(lastCompleted?.bookingId || "") === bookingIdRef.current);
      const outstandingReturn = Number(lastCompleted?.pendingAmount || 0) > 0.009 &&
        ["DAILY", "PERIOD_END"].includes(lastCompleted?.rentalPaymentMode || "");
      if (
        outstandingReturn || (isRecentCompletedRide(lastCompleted) &&
        (sameCompleted ||
          shouldPresentCompletedRide(
            lastCompleted?.completedAt || lastCompleted?.actualRideEnd
          )))
      ) {
        hydrateFromMine(lastCompleted as MineBooking, "completed");
        try {
          await loadReviewExtras(firebaseIdToken);
        } catch {}
      }
    } catch {}
  };
  void refreshMine();
  const timer = window.setInterval(() => void refreshMine(), 12000);
  return () => window.clearInterval(timer);
}, [bookingDone, firebaseIdToken]);

 useEffect(() => {
  const loadRider = async (phone: string, token: string) => {
    try {
      const res = await fetch(`/api/riders?phone=${phone}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();

      if (!data.success) return;

      const rider = data.data;
      const riderPhoneNorm = normalizeIndianPhone(rider.phone || phone);
      const sessionPhoneNorm = normalizeIndianPhone(phone);

      if (
        riderPhoneNorm &&
        sessionPhoneNorm &&
        riderPhoneNorm !== sessionPhoneNorm
      ) {
        setError(
          "This login does not match the rider on this phone. Log out, verify the correct mobile on Book EV, then try again."
        );
        setRiderId("");
        return;
      }

      setRiderName(rider.fullName || "");
      setRiderPhone(rider.phone || "");
      setRiderEmail(rider.email || "");
      setRiderId(rider.riderId || "");
      rememberRiderProfile({
        riderId: rider.riderId,
        phone: rider.phone || phone,
        name: rider.fullName,
      });
      setWalletAvailable(Number(rider.walletAvailable ?? rider.walletBalance ?? 0));
      setWalletStatus(String(rider.walletStatus || ""));
      setFirstRideFree(rider.firstRideFree === true);
      const mineRes = await fetch("/api/bookings/mine", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const mineData = await mineRes.json();
      const active = mineData.data as MineBooking | null;
      const lastCompleted = mineData.lastCompleted as MineBooking | null;

      if (mineData.success && mineData.reserveExpired) {
        clearRiderBookingLock();
        clearRentalDraft();
        setBookingDone(false);
        setBookingMongoId("");
        setBookingId("");
        bookingMongoIdRef.current = "";
        bookingIdRef.current = "";
        setReservedBike(null);
        setRideStatus("");
        setStep(1);
        setError(
          mineData.reserveExpiredMessage || reserveExpiredMessage()
        );
      } else if (
        mineData.success &&
        isUnpaidPrePaymentReserve(active)
      ) {
        syncPlanFromActiveBooking(String(active?.rentalMode || "Daily"));
        hydrateFromMine(active as MineBooking, "open");
      } else if (mineData.success && shouldAutoResumeOpenBooking(active)) {
        if (String(active.rentalMode || "") === "Rent To Own") {
          syncPlanFromActiveBooking("Rent To Own");
          window.location.replace("/rent-to-own");
          return;
        }
        syncPlanFromActiveBooking(String(active.rentalMode || "Daily"));
        hydrateFromMine(active, "open");
      } else if (
        mineData.success &&
        isRecentCompletedRide(lastCompleted) &&
        shouldPresentCompletedRide(
          lastCompleted?.completedAt || lastCompleted?.actualRideEnd
        )
      ) {
        hydrateFromMine(lastCompleted as MineBooking, "completed");
      } else {
        setBookingDone(false);
        setBookingMongoId("");
        setBookingId("");
        bookingMongoIdRef.current = "";
        bookingIdRef.current = "";
        setReservedBike(null);
        setRideStatus("");
        setStep((current) => (current === 4 ? 1 : current));
      }
      try {
        await loadReceipts(token);
        await loadReviewExtras(token);
      } catch {}
    } catch (error) {
      console.error(error);
    }
  };

  if (!auth?.app) return;

  const unsubscribe = onAuthStateChanged(auth, async (user) => {
    if (user?.phoneNumber) {
      const token = await user.getIdToken();
      const phone = user.phoneNumber.replace(/\D/g, "").slice(-10);

      setFirebaseIdToken(token);
      localStorage.setItem("kebu_rider_phone", phone);
      await loadRider(phone, token);
      return;
    }

    setFirebaseIdToken("");
  });

  return () => unsubscribe();
}, []);

  const currentBike =
    reservedBike ||
    vehicles.find((bike) => bike.vehicleId === selectedBike);

  const cityOptions = useMemo(() => {
  return cities
    .map((item) => item.cityName?.trim())
    .filter(Boolean);
}, [cities]);

const hubOptions = useMemo(() => hubs, [hubs]);

const filteredHubs = useMemo(() => {
  if (!city) return [];

  const selectedCity = normalizeText(city);

  return hubOptions.filter(
    (item) => normalizeText(item.city) === selectedCity
  );
}, [city, hubOptions]);

const selectedHubData = hubOptions.find((item) => {
  const keys = [item.hubCode, item.hubName, item.hubLocation].map(normalizeText);
  const selected = normalizeText(hub);
  const reserved = normalizeText(
    reservedHub?.hubCode || reservedHub?.hubName || ""
  );
  return (selected && keys.includes(selected)) || (reserved && keys.includes(reserved));
});

useEffect(() => {
  if (!hubs.length) return;
  const match = hubs.find((item) => {
    const keys = [item.hubCode, item.hubName, item.hubLocation].map(normalizeText);
    return (
      keys.includes(normalizeText(hub)) ||
      keys.includes(normalizeText(reservedHub?.hubCode || "")) ||
      keys.includes(normalizeText(reservedHub?.hubName || ""))
    );
  });
  if (!match) return;
  const alreadyMatched =
    reservedHub?.hubCode === match.hubCode &&
    reservedHub?.hubName === match.hubName &&
    reservedHub?.hubLocation === match.hubLocation &&
    reservedHub?.latitude === match.latitude &&
    reservedHub?.longitude === match.longitude;
  if (!alreadyMatched) {
    setReservedHub({
      _id: match._id,
      hubName: match.hubName,
      hubCode: match.hubCode,
      hubLocation: match.hubLocation,
      city: match.city,
      latitude: match.latitude,
      longitude: match.longitude,
    });
  }
  if (match.hubCode && hub !== match.hubCode) {
    setHub(match.hubCode);
  }
}, [hubs, hub, reservedHub?.hubCode, reservedHub?.hubName, reservedHub?.hubLocation, reservedHub?.latitude, reservedHub?.longitude]);

const selectedHubKeys = [
  selectedHubData?.hubCode,
  selectedHubData?.hubName,
  selectedHubData?.hubLocation,
  hub,
]
  .map(normalizeText)
  .filter(Boolean);

const hubValuesMatch = (bikeHub: string, hubKey: string) => {
  if (!bikeHub || !hubKey) return false;
  if (bikeHub === hubKey) return true;
  if (/^\d+$/.test(bikeHub) && /^\d+$/.test(hubKey)) {
    return Number(bikeHub) === Number(hubKey);
  }
  return bikeHub.includes(hubKey) || hubKey.includes(bikeHub);
};

const availableBikes = vehicles.filter((bike) => {
  const status = normalizeText(bike.vehicleStatus);
  return status === "available" || status === "";
});

const filteredBikes =
  selectedHubKeys.length === 0
    ? []
    : availableBikes
        .filter((bike) => {
          const bikeHub = normalizeText(bike.currentHub);
          const matchesHub = selectedHubKeys.some((hubKey) =>
            hubValuesMatch(bikeHub, hubKey)
          );
          if (!matchesHub) return false;
          if (!bikeSearch.trim()) return true;
          const search = bikeSearch.toLowerCase();
          return (
            bike.vehicleId?.toLowerCase().includes(search) ||
            bike.registrationNumber?.toLowerCase().includes(search)
          );
        })
        .sort(
          (a, b) =>
            amount(b.batteryPercentage) -
            amount(a.batteryPercentage)
        );

useEffect(() => {
  if (bookingDone || !selectedBike) return;
  if (!filteredBikes.some((bike) => bike.vehicleId === selectedBike)) {
    setSelectedBike("");
  }
}, [filteredBikes, selectedBike, bookingDone]);

const getPlanUnitRate = (_bike: Vehicle | undefined, mode: string) => {
  if (mode === "Hourly") {
    return homeCatalog.rates.hourly;
  }
  const tierMode = mode as RentalTierDuration;
  return selectedRentalTier.rates[tierMode];
};
const getPlanRate = (_bike: Vehicle | undefined, mode: string) =>
  Number((getPlanUnitRate(_bike, mode) * rentalUnits).toFixed(2));

const selectedRentalTier =
  homeCatalog.rentalPlans.find((plan) => plan.id === rentalPlanId) ??
  rentalPlanById(rentalPlanId) ??
  RENTAL_PLAN_TIERS[0];

const catalogRentalAmount = getPlanRate(currentBike, rentalMode);
const firstDayRentalRate = selectedRentalTier.rates.Daily;
const firstRideDiscountApplied =
  firstRideFree && !isRentToOwn && rentalMode !== "Hourly";
const selectedDeferredMode = !isRentToOwn && rentalMode !== "Hourly" && rentalPaymentMode !== "UPFRONT";
const firstRidePaymentNote = `${rentalMode === "Daily" ? "First day rent is free." : "First day's rent is free."} ${selectedDeferredMode
  ? `Pay the refundable deposit (${formatINR(riderDepositAmount)}) before pickup; rent follows your selected ${rentalPaymentMode === "DAILY" ? "daily" : rentalPaymentMode === "PERIOD_END" ? `${rentalMode.toLowerCase()} period-end` : "term-end"} schedule.`
  : "Pay the selected refundable deposit before pickup; remaining rent can be paid in full or in parts."}`;
const rentalAmount = getRiderPayableRentalFare({
  catalogRate: catalogRentalAmount,
  firstRideFree: firstRideDiscountApplied,
  rentToOwn: isRentToOwn,
  rentalMode,
  firstDayRate: firstDayRentalRate,
});
const tax = gstBreakdownInclusive(rentalAmount);
const selectedSecurityDeposit = bookingDone && riderDepositAmount > 0
  ? riderDepositAmount
  : riderDepositAmount;
const securityDeposit = selectedSecurityDeposit;
const payableAmount =
  bookingTotal > 0
    ? bookingTotal
    : Number((tax.totalWithGst + selectedSecurityDeposit).toFixed(2));
const dueBeforePickup = Math.min(
  payableAmount,
  Math.max(0, selectedSecurityDeposit - Math.max(securityDepositHeld, carriedDeposit))
);
const deferredRental = bookingDone && selectedDeferredMode;
const periodicRental = deferredRental && ["DAILY", "PERIOD_END"].includes(rentalPaymentMode);
const schedule = rentalPaymentSnapshot({ rentalPaymentMode, rentalMode, rentalUnits,
  firstRideFree: firstRideDiscountApplied, actualRideStart: rentalStart, rentalConfirmedThrough,
  rideStatus, paymentDue: payableAmount, securityDeposit, securityDepositHeld, receivedAmount: paidAmount });
useEffect(() => {
  if (rentalMode === "Daily" && rentalPaymentMode === "PERIOD_END") setRentalPaymentMode("DAILY");
}, [rentalMode, rentalPaymentMode]);
useEffect(() => {
  if (deferredRental && !paymentAmountEditedRef.current) setPaymentAmount(String(schedule.dueNow));
}, [deferredRental, schedule.dueNow]);
useEffect(() => {
  if (!periodicRental || rideStatus !== "In Ride") return;
  const timer = window.setInterval(() => setScheduleClock((n) => n + 1), 15000);
  return () => window.clearInterval(timer);
}, [periodicRental, rideStatus]);
const amountDue = bookingDone ? (deferredRental ? schedule.dueNow : pendingAmount) : payableAmount;
const dueAtSelectedSchedule = Number(pendingAmount || amountDue);
const pickupPaymentBounds = minRiderPaymentInr({
  paymentDue: payableAmount,
  securityDeposit: selectedSecurityDeposit,
  receivedAmount: paidAmount,
  pendingAmount,
  rateApplied: rentalAmount,
  totalAmount: rentalAmount,
  gstAmount: tax.gstAmount,
  firstRideFree: firstRideDiscountApplied,
  rentalMode: isRentToOwn ? "Rent To Own" : rentalMode,
  rentalPaymentMode, actualRideStart: rentalStart, rentalConfirmedThrough, rideStatus, securityDepositHeld, securityDepositCarried: carriedDeposit,
}, { pickupOtpTestMode });
const pickupPaymentMet = !pickupPaymentBounds.firstPayment;
const remainingPayLocked =
  bookingDone && isRentToOwn;
const riderPayBounds = remainingPayLocked
  ? {
      min: Number(pendingAmount || 0),
      max: Number(pendingAmount || 0),
      firstPayment: false as const,
    }
  : pickupPaymentBounds;
const walletPayNow = remainingPayLocked
  ? Number(pendingAmount)
  : Number(paymentAmount || amountDue);
const displayHub =
  selectedHubData &&
  (normalizeText(selectedHubData.hubCode) ===
    normalizeText(reservedHub?.hubCode || hub) ||
    normalizeText(selectedHubData.hubName) ===
      normalizeText(reservedHub?.hubName || ""))
    ? selectedHubData
    : selectedHubData || reservedHub;
const hubMapsQuery =
  displayHub?.latitude && displayHub?.longitude
    ? `${displayHub.latitude},${displayHub.longitude}`
    : encodeURIComponent(
        [displayHub?.hubName, displayHub?.hubLocation, displayHub?.city, hub]
          .filter(Boolean)
          .join(", ")
      );
const hubLabel = displayHub
  ? `${displayHub.hubName || displayHub.hubLocation || hub}${
      displayHub.hubCode ? ` (${displayHub.hubCode})` : ""
    }`
  : hub || "-";
const walletCoversPay =
  walletStatus !== "Blocked" &&
  walletAvailable >= walletPayNow &&
  walletPayNow > 0;

  useEffect(() => {
    if (payableAmount > 0 && !bookingDone) {
      setPaymentAmount(String(payableAmount));
    }
  }, [payableAmount, bookingDone]);

  const goToBikeStep = async () => {
  const validName = cleanName(riderName);
  const validPhone = normalizeIndianPhone(riderPhone);

  if (!nameRegex.test(validName)) {
    setError("Enter a valid rider name.");
    return;
  }

  if (!phoneRegex.test(validPhone)) {
    setError("Enter a valid 10 digit Indian mobile number.");
    return;
  }

  if (!city || !hub) {
    setError("Select pickup city and pickup hub.");
    return;
  }

  try {
    const user = auth.currentUser;

    if (!user) {
      setError("Please verify your phone number before booking.");
      return;
    }

    const token = await user.getIdToken();
    setFirebaseIdToken(token);

    const res = await fetch(`/api/riders?phone=${validPhone}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
const data = await res.json();

if (!data.success) {
  setError("Unable to verify your account.");
  return;
}

if (
  !data.data.phoneVerified ||
  data.data.approvalStatus !== "Approved" ||
  data.data.kycStatus !== "Approved" ||
  !data.data.bookingEnabled ||
  data.data.status !== "Active" ||
  data.data.blacklisted
) {
  setError(
    data.data.bookingEnabled === false
      ? "Booking is not enabled for your account. Please contact support."
      : data.data.status && data.data.status !== "Active"
        ? "Your account is not active. Please contact support."
        : "Your KYC or account has not been approved yet. Please wait for admin approval."
  );
  return;
}

setRiderName(validName);
setRiderPhone(validPhone);

setError("");
setStep(2);
  } catch {
    setError("Unable to verify your account.");
  }
};

  const goToReserveStep = () => {
    if (!currentBike) {
      setError("Select an available bike.");
      return;
    }

    if (!isBookableRentalPlan({
      mode: rentalMode,
      catalogRate: catalogRentalAmount,
      securityDeposit,
    })) {
      setError("Selected rental plan does not have a valid price.");
      return;
    }

    setError("");
    setStep(3);
  };

  const loadRazorpayScript = () => {
    return new Promise<boolean>((resolve) => {
      if (window.Razorpay) {
        resolve(true);
        return;
      }

      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const createBooking = async (e: FormEvent) => {
    e.preventDefault();
    if (bookingDone || rideStatus === "Completed" || rideStatus === "Cancelled") {
      return;
    }
    if (step !== 3) {
      return;
    }

    if (!currentBike) {
      setError("Select an available bike.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setMessage("");

      const user = auth.currentUser;
      const token = firebaseIdToken || (await user?.getIdToken());

      if (!token) {
        setError("Please verify your phone number before booking.");
        return;
      }

      const normalizedPhone =
        normalizeIndianPhone(riderPhone) ||
        normalizeIndianPhone(user?.phoneNumber || "");

      if (!phoneRegex.test(normalizedPhone)) {
        setError("Enter a valid 10 digit Indian mobile number.");
        return;
      }

      if (!riderId) {
        setError("Rider profile not loaded. Please refresh and try again.");
        return;
      }

      if (rentalUnits < 1 || rentalUnits > rentalUnitLimit(rentalMode)) {
        setError(`Choose between 1 and ${rentalUnitLimit(rentalMode)} ${rentalMode.toLowerCase()} rental units.`);
        return;
      }

      setFirebaseIdToken(token);
      setRiderPhone(normalizedPhone);

      await fetch("/api/bookings/release-unpaid-reserve", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});

      const bookingRes = await fetch("/api/bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "X-Evuddy-Client": "web",
          "X-Evuddy-Client-Capabilities": "pickupCityAck,firstPaymentHalfRental,rentalPostpaid",
        },
        body: JSON.stringify({
          bookingRequestId: crypto.randomUUID(),
          userName: riderName,
          userPhone: normalizedPhone,
          riderId,
          vehicleId: currentBike.vehicleId,
startHub: selectedHubData?.hubCode || currentBike.currentHub || hub,
pickupHubName:
  selectedHubData?.hubName ||
  selectedHubData?.hubLocation ||
  hub,
hubAliases: [
  selectedHubData?.hubName,
  selectedHubData?.hubCode,
  selectedHubData?.hubLocation,
  currentBike.currentHub,
  hub,
].filter(Boolean),
city,
pickupCity: city,
rentalMode,
          rentalPaymentMode: rentalMode === "Hourly" || isRentToOwn ? "UPFRONT" : rentalPaymentMode,
          rentalPlanId: rentalMode === "Hourly" ? undefined : rentalPlanId,
          securityDeposit: selectedSecurityDeposit,
rentalHours: rentalMode === "Hourly" ? rentalUnits : undefined,
rentalUnits: rentalMode === "Hourly" ? undefined : rentalUnits,
referenceBy,
          firebaseIdToken: token,
          paymentMode: "Razorpay",
          paymentStatus: "Pending",
        }),
      });

      const bookingData = await bookingRes.json();

      if (!bookingData.success) {
  setError(
    bookingData.errors?.join(" ") ||
      bookingData.details ||
      bookingData.message ||
      "Booking failed."
  );
  return;
}

      const createdId = String(
        bookingData.data?.bookingId || bookingData.bookingId || ""
      );
      if (!createdId || !bookingData.data?._id) {
        setError("Booking was created but no booking ID was returned.");
        return;
      }
      setBookingId(createdId);
      setBookingMongoId(String(bookingData.data?._id || ""));
      const selectedRentalPlan = rentalPlanById(rentalPlanId);
      setBatterySwapsUsed(Math.max(0, Number(bookingData.data.batterySwapsUsed || 0)));
      setBatterySwapsIncluded(Math.max(0, Number(bookingData.data.batterySwapsIncluded ?? selectedRentalPlan?.includedBatterySwaps ?? 0)));
      setBatterySwapsUnlimited(false);
      setBookingRentalPlanName(String(bookingData.data.rentalPlanName || selectedRentalPlan?.name || ""));
      bookingIdRef.current = createdId;
      bookingMongoIdRef.current = String(bookingData.data?._id || "");
      const testMode = Boolean(bookingData.data.pickupOtpTestMode);
      setPickupOtpTestMode(testMode);
      const bookingFirstRideFree = bookingData.data.firstRideFree === true;
      setFirstRideFree(bookingFirstRideFree);
      const bookedReferralDays = Math.max(0, Number(bookingData.data.referralRewardDaysApplied || 0));
      const bookedReferralDiscount = Math.max(0, Number(bookingData.data.referralRentalDiscountAmount || 0));
      setReferralRewardDaysApplied(bookedReferralDays);
      setReferralRentalDiscountAmount(bookedReferralDiscount);
      const requiredDeposit = Number(bookingData.data.securityDepositRequired || bookingData.data.securityDeposit || COMPANY_SECURITY_DEPOSIT);
      const heldDeposit = Number(bookingData.data.securityDepositHeld || 0);
      const collectedDeposit = Number(bookingData.data.securityDepositCollected ?? heldDeposit);
      setRiderDepositAmount(requiredDeposit);
      setSecurityDepositHeld(heldDeposit);
      setSecurityDepositCollected(collectedDeposit);
      setSecurityDepositPending(Number(bookingData.data.securityDepositPending ?? Math.max(0, requiredDeposit - collectedDeposit)));
      const reservedTotal = Number(
        bookingData.data.paymentDue ||
          bookingData.data.pendingAmount ||
          payableAmount
      );
      setBookingTotal(reservedTotal);
      setPendingAmount(Number(bookingData.data.pendingAmount || reservedTotal));
      const firstBounds = minRiderPaymentInr({
        rentalMode,
        rentalPaymentMode: rentalMode === "Hourly" || isRentToOwn ? "UPFRONT" : rentalPaymentMode,
        paymentDue: reservedTotal,
        securityDeposit: bookingData.data.securityDeposit ?? securityDeposit,
        receivedAmount: 0,
        pendingAmount: Number(bookingData.data.pendingAmount || reservedTotal),
        rateApplied: bookingData.data.rateApplied ?? rentalAmount,
        totalAmount: bookingData.data.totalAmount ?? rentalAmount,
        gstAmount: bookingData.data.gstAmount ?? tax.gstAmount,
        firstRideFree: bookingFirstRideFree,
      }, { pickupOtpTestMode: testMode });
      paymentAmountEditedRef.current = false;
      setPaymentAmount(
        String(
          bookingFirstRideFree
            ? Math.min(firstBounds.max, riderDepositAmount)
            : firstBounds.min > 0
              ? firstBounds.min
              : reservedTotal
        )
      );
      setPaidAmount(Number(bookingData.data.receivedAmount || 0));
      setBookingPaymentStatus(String(bookingData.data.paymentStatus || "Pending"));
      setCashAtYardRequestedAt(bookingData.data.cashAtYardRequestedAt ? String(bookingData.data.cashAtYardRequestedAt) : "");
      setReservedBike({
        ...(currentBike || ({} as Vehicle)),
        vehicleId: bookingData.data.vehicleId || currentBike?.vehicleId || selectedBike,
        stickerCode: bookingData.data.vehicleStickerCode || currentBike?.stickerCode,
        vehicleModel: bookingData.data.vehicleModel || currentBike?.vehicleModel,
        registrationNumber:
          bookingData.data.vehicleNumber || currentBike?.registrationNumber,
        batteryPercentage:
          bookingData.data.batteryPercentage ?? currentBike?.batteryPercentage,
        currentHub: bookingData.data.currentHub || currentBike?.currentHub,
      });
      setReservedHub(
        selectedHubData || {
          hubName: hub,
          hubCode: hub,
          hubLocation: hub,
        }
      );
      setBookingDone(true);
      setMessage(
        bookingFirstRideFree
          ? firstRidePaymentNote
          : `Scooter reserved. Rental fare and refundable deposit are due before pickup.`
      );
      setStep(4);
    } catch (error) {
  console.error("CREATE BOOKING ERROR:", error);
  setError("Booking failed. Please check your connection and try again.");
} finally {
      setSaving(false);
    }
  };

  const handleExpiredReservation = (message = "") => {
    clearRiderBookingLock();
    setBookingDone(false);
    setBookingMongoId("");
    setBookingId("");
    bookingMongoIdRef.current = "";
    bookingIdRef.current = "";
    setPaymentAmount("");
    paymentAmountEditedRef.current = false;
    setPaidAmount(0);
    setPendingAmount(0);
    setPaymentSuccess(false);
    setPickupOtp("");
    setRideEndOtp("");
    setRideStatus("");
    setPickupOtpVerified(false);
    setRiderReturnedAt("");
    setPaymentMessage("");
    setPaymentLoading(false);
    setBookingPaymentStatus("");
    setCashAtYardRequestedAt("");
    setReservedBike(null);
    setReservedHub(null);
    setSelectedBike("");
    setStep(2);
    setError(
      message ||
        "Your 4-minute scooter hold expired and the scooter was released. Choose an available scooter to start again."
    );
    void loadData(city, true);
  };

  const choosePaymentPreference = async (preference: "CASH_AT_YARD" | "RAZORPAY") => {
    if (!bookingId) {
      setError("Reserve the scooter first, then choose how you want to pay.");
      return;
    }
    const user = auth.currentUser;
    const token = await user?.getIdToken(true);
    if (!token) {
      setError("Please verify your phone number before choosing a payment method.");
      return;
    }

    setError("");
    setPaymentMessage("");
    setPaymentPreferenceBusy(true);
    try {
      const response = await fetch("/api/payments/cash/request", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bookingId, preference }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(String(result.message || "Unable to save this payment choice."));
      }
      setFirebaseIdToken(token);
      setCashAtYardRequestedAt(
        preference === "CASH_AT_YARD"
          ? String(result.cashAtYardRequestedAt || new Date().toISOString())
          : "",
      );
      setPendingAmount(Number(result.pendingAmount ?? pendingAmount));
      setPaymentMessage(String(result.message || "Payment choice saved."));
    } catch (preferenceError) {
      setError(preferenceError instanceof Error ? preferenceError.message : "Unable to save this payment choice.");
    } finally {
      setPaymentPreferenceBusy(false);
    }
  };

  const payWithRazorpay = async () => {
    setError("");
    setPaymentMessage("");
    setPaymentLoading(true);
    let checkoutOpened = false;

    try {
    if (!bookingMongoId) {
      setError("Reserve Scooter first.");
      return;
    }

    const payNow = Math.round(
      (remainingPayLocked
        ? Number(pendingAmount)
        : Number(paymentAmount || amountDue)) * 100
    ) / 100;

    const payCheck = validateRiderPaymentAmount(
      {
        paymentDue: payableAmount,
        securityDeposit,
        receivedAmount: paidAmount,
        pendingAmount,
        rateApplied: rentalAmount,
        totalAmount: rentalAmount,
        gstAmount: tax.gstAmount,
        rentalMode: isRentToOwn ? "Rent To Own" : rentalMode,
        rentalPaymentMode, rideStatus, actualRideStart: rentalStart, rentalConfirmedThrough, securityDepositHeld, securityDepositCarried: carriedDeposit,
        firstRideFree: firstRideDiscountApplied,
      },
      payNow,
      { pickupOtpTestMode }
    );
    if (!payCheck.ok) {
      setError(payCheck.message);
      return;
    }

    const loaded = await loadRazorpayScript();

    if (!loaded || !window.Razorpay) {
      setError("Razorpay failed to load. Check internet connection.");
      return;
    }

    const user = auth.currentUser;
    const token = await user?.getIdToken(true);

    if (!token) {
      setError("Please verify your phone number before payment.");
      return;
    }

    setFirebaseIdToken(token);

    setPaymentMessage("Creating Razorpay order...");

    const controller = new AbortController();
    const lookupTimer = window.setTimeout(() => controller.abort(), 25000);
    let orderRes: Response;
    try {
      orderRes = await fetch("/api/razorpay/create-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "X-Evuddy-Client": "web",
          "X-Evuddy-Client-Capabilities": "firstPaymentHalfRental",
        },
        body: JSON.stringify({
          bookingMongoId,
          amount: payNow,
          firebaseIdToken: token,
        }),
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(lookupTimer);
    }

    const orderData = await orderRes.json();

    if (!orderData.success) {
      setPaymentMessage("");
      if (orderRes.status === 410) {
        handleExpiredReservation(orderData.message);
        return;
      }
      setError(orderData.message || "Unable to create Razorpay order.");
      return;
    }

    if (orderData.alreadyCaptured || orderData.paidWithWallet || !orderData.orderId) {
      applyPaidResult(payNow, orderData);
      return;
    }

    const razorpay = new window.Razorpay({
      key: orderData.keyId,
      currency: orderData.currency || "INR",
      name: orderData.name || "EVUDDY",
      image: orderData.image,
      description: `Booking Payment - ${bookingId}`,
      order_id: orderData.orderId,
      prefill: {
        name: riderName,
        contact: String(riderPhone || "").replace(/\D/g, "").slice(-10),
      },
      notes: {
        bookingId,
        vehicleId: selectedBike,
      },
      theme: {
  color: "#18B368",
},
      handler: async (response) => {
        setPaymentMessage("Verifying payment...");
        const freshToken =
          (await auth.currentUser?.getIdToken(true)) || token;
        const verifyBody = {
          bookingMongoId,
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
          firebaseIdToken: freshToken,
        };
        try {
          let verifyData: { success?: boolean; message?: string } | null = null;
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const verifyRes = await fetch("/api/razorpay/verify-payment", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${freshToken}`,
              },
              body: JSON.stringify(verifyBody),
            });
            verifyData = await verifyRes.json();
            if (verifyData?.success) break;
            await new Promise((resolve) => window.setTimeout(resolve, 1200));
          }
          if (!verifyData?.success) {
            const recoverRes = await fetch("/api/razorpay/verify-payment", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${freshToken}`,
              },
              body: JSON.stringify({
                bookingMongoId,
                recover: true,
                razorpay_order_id: response.razorpay_order_id,
                firebaseIdToken: freshToken,
              }),
            });
            verifyData = await recoverRes.json();
          }
          if (!verifyData?.success) {
            const mineRes = await fetch("/api/bookings/mine", {
              headers: { Authorization: `Bearer ${freshToken}` },
              cache: "no-store",
            });
            const mineData = await mineRes.json();
            if (Number(mineData.data?.receivedAmount || 0) > 0) {
              applyPaidResult(payNow, mineData.data);
              return;
            }
            setPaymentMessage("");
            setError(
              verifyData?.message ||
                "Razorpay received the payment. Refresh this page and it will attach to your booking."
            );
            setPaymentLoading(false);
            return;
          }
          applyPaidResult(payNow, verifyData);
        } catch (error) {
          console.error(error);
          setPaymentMessage("");
          setError(
            "Razorpay received the payment. Refresh this page and it will attach to your booking."
          );
          setPaymentLoading(false);
        }
      },
      modal: {
  ondismiss: () => {
    setPaymentLoading(false);
    setPaymentMessage("Payment cancelled. You can try again.");
  },
},
    });

    razorpay.on("payment.failed", (response) => {
      setPaymentLoading(false);
      setPaymentMessage("");
      setError(response.error?.description || "Payment failed. Please try again.");
    });

    setPaymentMessage("Opening Razorpay...");
    checkoutOpened = true;
    razorpay.open();
    } catch (error) {
      console.error("RAZORPAY CHECKOUT:", error);
      setPaymentMessage("");
      const aborted =
        (error instanceof DOMException && error.name === "AbortError") ||
        (error instanceof Error && /abort/i.test(error.message));
      setError(
        aborted
          ? "Razorpay took too long to start. Check the internet connection and tap Pay again."
          : error instanceof Error && error.message
            ? error.message
            : "Could not open Razorpay. Please try again."
      );
    } finally {
      if (!checkoutOpened) setPaymentLoading(false);
    }
  };

  const applyPaidResult = (payNow: number, data: {
    pendingAmount?: number;
    remainingAmount?: number;
    receivedAmount?: number;
    paymentDue?: number;
    pickupOTP?: string;
    rideEndOTP?: string;
    message?: string;
    paymentStatus?: string;
    booking?: {
      receivedAmount?: number;
      pendingAmount?: number;
      paymentStatus?: string;
      paymentDue?: number;
      vehicleModel?: string;
      vehicleNumber?: string;
      batteryPercentage?: number;
      pickupOTP?: string;
      pickupOTPVerified?: boolean;
      pickupOtpTestMode?: boolean;
      firstRideFree?: boolean;
      rideEndOTP?: string;
    };
    data?: {
      receivedAmount?: number;
      pendingAmount?: number;
      paymentStatus?: string;
      paymentDue?: number;
      vehicleModel?: string;
      vehicleNumber?: string;
      batteryPercentage?: number;
      pickupOTP?: string;
      pickupOTPVerified?: boolean;
      pickupOtpTestMode?: boolean;
      firstRideFree?: boolean;
      rideEndOTP?: string;
    };
  }) => {
    const bookingRecord = data.booking || data.data || {};
    if (typeof bookingRecord.firstRideFree === "boolean") {
      setFirstRideFree(bookingRecord.firstRideFree);
    }
    const remaining = Number(
      Number(
        data.pendingAmount ??
          data.remainingAmount ??
          bookingRecord.pendingAmount ??
          0
      ).toFixed(2)
    );
    const receivedRaw = Number(
      data.receivedAmount ?? bookingRecord.receivedAmount
    );
    const received = Number.isFinite(receivedRaw)
      ? Number(receivedRaw.toFixed(2))
      : Number((paidAmount + payNow).toFixed(2));
    const due = Number(
      data.paymentDue ?? bookingRecord.paymentDue ?? bookingTotal ?? payableAmount
    );
    const pickupTestModeAfterPayment =
      typeof bookingRecord.pickupOtpTestMode === "boolean"
        ? bookingRecord.pickupOtpTestMode
        : pickupOtpTestMode;
    setPickupOtpTestMode(pickupTestModeAfterPayment);
    const nextPickupBounds = minRiderPaymentInr({
      paymentDue: due,
      securityDeposit,
      receivedAmount: received,
      pendingAmount: remaining,
      rateApplied: rentalAmount,
      totalAmount: rentalAmount,
      gstAmount: tax.gstAmount,
      rentalMode: isRentToOwn ? "Rent To Own" : rentalMode,
      rentalPaymentMode, rideStatus, actualRideStart: rentalStart, rentalConfirmedThrough, securityDepositHeld, securityDepositCarried: carriedDeposit,
      firstRideFree:
        typeof bookingRecord.firstRideFree === "boolean"
          ? bookingRecord.firstRideFree
          : firstRideDiscountApplied,
    }, { pickupOtpTestMode: pickupTestModeAfterPayment });
    const pickupPaymentMetAfterPayment = !nextPickupBounds.firstPayment;
    if (Number.isFinite(due) && due > 0) {
      setBookingTotal(Number(due.toFixed(2)));
    }
    setPaidAmount(received);
    setPendingAmount(Number(remaining.toFixed(2)));
    setReservedBike((prev) =>
      prev
        ? {
            ...prev,
            vehicleModel: bookingRecord.vehicleModel || prev.vehicleModel,
            registrationNumber:
              bookingRecord.vehicleNumber || prev.registrationNumber,
            batteryPercentage:
              bookingRecord.batteryPercentage ?? prev.batteryPercentage,
          }
        : prev
    );
    setBookingPaymentStatus(
      remaining > 0.009
        ? String(data.paymentStatus || bookingRecord.paymentStatus || "Partial")
        : "Paid"
    );
    const nextPickup = pickupPaymentMetAfterPayment
      ? String(data.pickupOTP || bookingRecord.pickupOTP || "")
      : "";
    const nextRideEnd = String(data.rideEndOTP || bookingRecord.rideEndOTP || "");
    setPickupOtp(nextPickup);
    setPickupOtpVerified(
      pickupPaymentMetAfterPayment && Boolean(bookingRecord.pickupOTPVerified)
    );
    if (nextRideEnd) setRideEndOtp(nextRideEnd);
    void (async () => {
      try {
        const token = firebaseIdToken || (await auth.currentUser?.getIdToken());
        if (!token) return;
        const mineRes = await fetch("/api/bookings/mine", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const mineData = await mineRes.json();
        if (Number(mineData.data?.securityDepositRequired || mineData.data?.securityDeposit) > 0) {
          const requiredDeposit = Number(mineData.data.securityDepositRequired || mineData.data.securityDeposit);
          const heldDeposit = Number(mineData.data.securityDepositHeld || 0);
          const collectedDeposit = Number(mineData.data.securityDepositCollected ?? heldDeposit);
          setRiderDepositAmount(requiredDeposit);
          setSecurityDepositHeld(heldDeposit);
          setSecurityDepositCollected(collectedDeposit);
          setSecurityDepositPending(Number(mineData.data.securityDepositPending ?? Math.max(0, requiredDeposit - collectedDeposit)));
        }
        if (pickupPaymentMetAfterPayment && mineData.data?.pickupOTP) {
          setPickupOtp(String(mineData.data.pickupOTP));
        }
        if (mineData.data?.rideEndOTP) setRideEndOtp(String(mineData.data.rideEndOTP));
      } catch {}
    })();
    if (remaining > 0.009) {
      setPaymentSuccess(false);
      setPaymentMessage(
        `Partial payment received. Paid ${formatINR(received)}. Pending ${formatINR(remaining)}.`
      );
      setMessage(
        nextPickup
          ? `Pickup OTP ${nextPickup}. Tell this to the yard. Remaining ${formatINR(remaining)} must be paid before ride end OTP.`
          : pickupPaymentMetAfterPayment
            ? `Payment saved. Pickup OTP is being prepared. The remaining ${formatINR(remaining)} can be paid during the ride.`
            : `Payment saved. Pay the remaining rental amount and refundable deposit before pickup OTP is issued.`
      );
      paymentAmountEditedRef.current = false;
      setPaymentAmount(
        String(
          deferredRental ? rentalPaymentSnapshot({ rentalPaymentMode, rentalMode, rentalUnits,
            firstRideFree: firstRideDiscountApplied, actualRideStart: rentalStart, rideStatus,
            rentalConfirmedThrough, paymentDue: due, securityDeposit, securityDepositHeld, receivedAmount: received }).dueNow
            : nextPickupBounds.firstPayment
            ? nextPickupBounds.min
            : Number(remaining.toFixed(2))
        )
      );
      if (nextPickup) {
        notifyBrowser("EVUDDY pickup OTP", `Pickup OTP ${nextPickup}`);
      }
      setPaymentLoading(false);
      return;
    }
    setPaymentSuccess(true);
    setPaymentMessage(
      data.pickupOTP
        ? `Payment successful. Your pickup OTP is ${data.pickupOTP}.`
        : data.message || "Payment successful. Booking confirmed."
    );
    notifyBrowser(
      "EVUDDY booking update",
      data.pickupOTP
        ? `Pickup OTP ${data.pickupOTP}. Show this at the hub.`
        : "Payment successful. Your scooter is reserved."
    );
    setPaymentLoading(false);
  };

  const sendOtpSms = async () => {
    try {
      const token = firebaseIdToken || (await auth.currentUser?.getIdToken());
      if (!token || !bookingId) return;
      setOtpSmsStatus("Sending OTP SMS...");
      const res = await fetch("/api/notify/booking-otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bookingId }),
      });
      const data = await res.json();
      setOtpSmsStatus(
        String(
          data.message ||
            (data.success
              ? "OTP SMS sent to your registered mobile."
              : "SMS could not be sent. Use the OTP on this page.")
        )
      );
    } catch {
      setOtpSmsStatus("SMS could not be sent. Use the OTP on this page.");
    }
  };

  const confirmRentalPeriod = async () => {
    setRideSwipeBusy(true);
    setError("");
    try {
      const token = await auth.currentUser?.getIdToken(true);
      if (!token) throw new Error("Sign in again to confirm the next period.");
      const response = await fetch("/api/rider/rental-continue", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to confirm the next period.");
      setRentalConfirmedThrough(data.rentalConfirmedThrough);
      setMessage("Next rental period confirmed.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to confirm the next period."); }
    finally { setRideSwipeBusy(false); }
  };

  const swipeRide = async (path: "/api/rides/rider-start" | "/api/rides/rider-end") => {
    setRideSwipeBusy(true);
    setError("");
    try {
      const token = await auth.currentUser?.getIdToken(true);
      if (!token) {
        setError("Please sign in again with your registered mobile.");
        return;
      }
      setFirebaseIdToken(token);
      if (path === "/api/rides/rider-start") {
        const confirmed = window.confirm(
          "Confirm you are the KYC-approved rider for this booking. Do not hand the scooter or your ride account to another person. EVUDDY records this confirmation with the ride."
        );
        if (!confirmed) return;
      }
      if (path === "/api/rides/rider-start" && !isRentToOwn) {
        if (!navigator.geolocation) {
          setError("This browser cannot share phone GPS. Use the EVUDDY app for a tracked rental ride.");
          return;
        }
        try {
          await new Promise<void>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(
              () => resolve(),
              (locationError) => reject(locationError),
              { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
            );
          });
        } catch {
          setError("Allow location for evuddy.com and turn on device location before starting the ride. For screen-locked tracking, use the EVUDDY app.");
          return;
        }
      }
      const res = await fetch(path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...(path === "/api/rides/rider-start" ? { riderCustodyConfirmed: true } : {}),
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.message || "Unable to update ride.");
        return;
      }
      if (data.rideStatus) setRideStatus(String(data.rideStatus));
      if (data.rideEndOTP) setRideEndOtp(String(data.rideEndOTP));
      if (data.riderReturnedAt) setRiderReturnedAt(String(data.riderReturnedAt));
      if (path === "/api/rides/rider-start") {
        setPickupOtpVerified(true);
        setPickupOtp("");
        setMessage("Ride started. Pay any remaining amount before you return.");
      } else {
        setMessage(
          data.message ||
            "Ride end OTP is ready. Tell this to the yard to return the scooter."
        );
      }
    } catch {
      setError("Unable to update ride. Try again.");
    } finally {
      setRideSwipeBusy(false);
    }
  };

  useEffect(() => {
    if (!bookingId || (!pickupOtp && !rideEndOtp) || !firebaseIdToken) return;
    const key = `${bookingId}:${pickupOtp}:${rideEndOtp}`;
    if (otpSmsKeyRef.current === key) return;
    otpSmsKeyRef.current = key;
    void sendOtpSms();
  }, [bookingId, pickupOtp, rideEndOtp, firebaseIdToken]);

  useEffect(() => {
    if (!bookingDone || rideStatus !== "In Ride" || isRentToOwn) {
      setRiderGpsStatus("");
      return;
    }
    if (!firebaseIdToken || !bookingId) {
      setRiderGpsStatus("Sign in to share phone GPS during this ride.");
      return;
    }
    if (!navigator.geolocation) {
      setRiderGpsStatus("This browser does not provide phone GPS. Scooter tracker location is separate.");
      return;
    }

    let active = true;
    setRiderGpsStatus("Waiting for phone GPS permission…");
    setRiderGpsUpdatedAt("");
    const watchId = navigator.geolocation.watchPosition(
      async ({ coords }) => {
        const now = Date.now();
        if (!active || now - lastRiderGpsSentAtRef.current < 15_000) return;
        lastRiderGpsSentAtRef.current = now;
        try {
          const response = await fetch("/api/rider/location", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${firebaseIdToken}`,
            },
            body: JSON.stringify({
              bookingId,
              latitude: coords.latitude,
              longitude: coords.longitude,
              accuracyMeters: coords.accuracy,
              source: "rider-phone",
            }),
          });
          if (!response.ok) throw new Error("Phone GPS update was rejected.");
          if (!active) return;
          const updatedAt = new Date().toLocaleTimeString("en-IN", {
            hour: "numeric",
            minute: "2-digit",
          });
          setRiderGpsUpdatedAt(updatedAt);
          setRiderGpsStatus("Phone GPS is sharing with EVUDDY.");
        } catch {
          if (active) setRiderGpsStatus("Phone GPS update did not reach EVUDDY. Retrying when a new location is available.");
        }
      },
      (locationError) => {
        if (!active) return;
        setRiderGpsStatus(
          locationError.code === locationError.PERMISSION_DENIED
            ? "Location permission is off. Turn it on to share phone GPS; scooter tracker location is separate."
            : "Phone GPS is temporarily unavailable. Keep location enabled; scooter tracker location is separate."
        );
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 5_000 }
    );

    return () => {
      active = false;
      navigator.geolocation.clearWatch(watchId);
    };
  }, [bookingDone, rideStatus, isRentToOwn, firebaseIdToken, bookingId]);

  const payWithWallet = async () => {
    setError("");
    setPaymentMessage("");
    setPaymentLoading(true);

    if (!bookingMongoId) {
      setError("Reserve Scooter first.");
      setPaymentLoading(false);
      return;
    }

    const payNow = remainingPayLocked
      ? Number(pendingAmount)
      : Number(paymentAmount || amountDue);
    const payCheck = validateRiderPaymentAmount(
      {
        paymentDue: payableAmount,
        securityDeposit,
        receivedAmount: paidAmount,
        pendingAmount,
        rateApplied: rentalAmount,
        totalAmount: rentalAmount,
        gstAmount: tax.gstAmount,
        rentalMode: isRentToOwn ? "Rent To Own" : rentalMode,
        rentalPaymentMode,
        actualRideStart: rentalStart,
        rentalConfirmedThrough,
        rideStatus,
        securityDepositHeld,
        firstRideFree: firstRideDiscountApplied,
      },
      payNow,
      { pickupOtpTestMode }
    );
    if (!payCheck.ok) {
      setError(payCheck.message);
      setPaymentLoading(false);
      return;
    }

    if (walletAvailable < payNow) {
      setError(
        `Wallet has ${formatINR(walletAvailable)}. Recharge it or pay with Razorpay.`
      );
      setPaymentLoading(false);
      return;
    }

    const user = auth.currentUser;
    const token = await user?.getIdToken(true);
    if (!token) {
      setError("Please verify your phone number before payment.");
      setPaymentLoading(false);
      return;
    }
    setFirebaseIdToken(token);
    setPaymentMessage("Paying from wallet...");

    const orderRes = await fetch("/api/razorpay/create-order", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Evuddy-Client": "web",
        "X-Evuddy-Client-Capabilities": "firstPaymentHalfRental",
      },
      body: JSON.stringify({
        bookingMongoId,
        amount: payNow,
        useWallet: true,
        firebaseIdToken: token,
      }),
    });
    const orderData = await orderRes.json();
    if (!orderData.success) {
      setPaymentMessage("");
      if (orderRes.status === 410) {
        handleExpiredReservation(orderData.message);
        return;
      }
      setError(orderData.message || "Wallet payment failed.");
      setPaymentLoading(false);
      return;
    }

    setWalletAvailable((old) => Number(Math.max(0, old - payNow).toFixed(2)));
    applyPaidResult(payNow, orderData);
    try {
      const riderRes = await fetch(`/api/riders?phone=${riderPhone}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const riderData = await riderRes.json();
      if (riderData.success) {
        setWalletAvailable(
          Number(
            riderData.data.walletAvailable ?? riderData.data.walletBalance ?? 0
          )
        );
        setWalletStatus(String(riderData.data.walletStatus || ""));
      }
    } catch {}
  };

  return (
    <section
className="
relative
bg-gradient-to-br
from-[#F6FFF9]
via-white
to-[#F3FFF8]
py-10
md:py-28
"
>

<div className="pointer-events-none absolute inset-0 overflow-hidden">
<div
className="
absolute
-top-44
-left-44
h-[34rem]
w-[34rem]
rounded-full
bg-[#18B368]/12
blur-[140px]
"
/>

<div
className="
absolute
-bottom-44
-right-44
h-[34rem]
w-[34rem]
rounded-full
bg-[#22C55E]/10
blur-[140px]
"
/>
</div>
      <div className="mx-auto max-w-7xl px-4 md:px-6">
        {!(step === 4 && rideStatus === "Completed") ? (
        <div className="mb-10 text-center print:hidden sm:mb-16">

<div
className="
inline-flex
items-center
gap-3
rounded-full
border
border-[#18B368]/20
bg-white
px-6
py-3
shadow-[0_10px_35px_rgba(15,23,42,.08)]
"
>

<div className="h-3 w-3 rounded-full bg-[#18B368] animate-pulse" />

<span
className="
text-sm
font-bold
tracking-[0.12em]
sm:tracking-[0.18em]
uppercase
text-[#18B368]
"
>

EVUDDY ELECTRIC MOBILITY

</span>

</div>

<h1
className="
mt-8
text-3xl
sm:text-5xl
md:text-7xl
font-black
leading-[1.05]
tracking-[-0.04em]
text-[#0F172A]
"
>

Book Your

<br />

<span
className="
bg-gradient-to-r
from-[#16A34A]
via-[#22C55E]
to-[#18B368]
bg-clip-text
text-transparent
"
>

Electric Ride

</span>

</h1>

<p
className="
mx-auto
mt-8
max-w-3xl
text-[16px]
leading-8
sm:text-[19px]
sm:leading-9
text-slate-600
"
>

Reserve your EV in minutes, choose the nearest pickup hub,

complete secure payment and start riding with India's next-generation

electric mobility platform.

</p>

<div
className="
mt-10
flex
flex-wrap
justify-center
gap-4
"
>

<div className="rounded-full bg-white px-5 py-3 shadow font-semibold text-[#16A34A]">

⚡ Instant Booking

</div>

<div className="rounded-full bg-white px-5 py-3 shadow font-semibold text-[#16A34A]">

🔋 Fully Charged Fleet

</div>

<div className="rounded-full bg-white px-5 py-3 shadow font-semibold text-[#16A34A]">

🛡 Secure Payments

</div>

<div className="rounded-full bg-white px-5 py-3 shadow font-semibold text-[#16A34A]">

📍 Smart Pickup Hubs

</div>

</div>

</div>
        ) : null}

        {error && (
          <div className="mb-5 rounded-2xl border border-red-100 bg-red-50 p-4 font-semibold text-red-700 print:hidden">
            {error}
          </div>
        )}

        {message && rideStatus !== "Completed" ? (
          <div className="mb-5 rounded-2xl border border-green-100 bg-green-50 p-4 font-semibold text-green-700 print:hidden">
            {message}
          </div>
        ) : null}

        <div className="mb-10 print:hidden">
  <div className="flex items-start justify-between gap-1 sm:gap-2">

    {[
      {
        title: "Details",
        icon: "👤",
      },
      {
        title: "Vehicle",
        icon: "🛵",
      },
      {
        title: "Reserve",
        icon: "📋",
      },
      {
        title: "Payment",
        icon: "💳",
      },
    ].map((item, index) => {

      const done =
        index + 1 < step || (index === 3 && paymentSuccess);
      const onStep = step === index + 1 && !(index === 3 && paymentSuccess);

      return (

        <div
          key={item.title}
          className="flex min-w-0 flex-1 items-center"
        >

          <div className="flex min-w-0 flex-col items-center">

            <div
              className={`
flex h-10 w-10 items-center justify-center rounded-full text-base shadow-md transition-all duration-500 sm:h-14 sm:w-14 sm:text-2xl
${
done
? "scale-105 bg-gradient-to-br from-[#16A34A] to-[#18B368] text-white sm:scale-110"
: onStep
? "scale-105 bg-gradient-to-br from-[#16A34A] to-[#18B368] text-white sm:scale-110"
: "border border-slate-200 bg-white text-slate-500"
}
`}
            >

              {done ? "✓" : item.icon}

            </div>

            <h3
              className={`
mt-2 text-center text-[11px] font-bold sm:mt-4 sm:text-[15px]
${
done || onStep
? "text-[#16A34A]"
: "text-slate-500"
}
`}
            >

              {item.title}

            </h3>

          </div>

          {index !== 3 && (

            <div
              className={`
mx-1 mb-6 h-[2px] flex-1 rounded-full sm:mx-4 sm:mb-8 sm:h-[4px]
${
step > index + 1
? "bg-gradient-to-r from-[#16A34A] to-[#22C55E]"
: "bg-slate-200"
}
`}
            />

          )}

        </div>

      );

    })}

  </div>
</div>
          
<div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.38fr_0.62fr] lg:gap-10">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (step === 3 && !bookingDone) void createBooking(event);
            }}
            className="evuddy-glass-panel min-w-0 overflow-x-hidden rounded-[28px] border border-white/80 bg-white/75 p-4 pb-28 shadow-[0_35px_100px_rgba(15,23,42,.1)] backdrop-blur-2xl print:hidden transition-all duration-300 sm:rounded-[36px] sm:p-6 md:p-10 md:pb-10"
          >
      <div className="evuddy-glass-panel mb-6 rounded-[24px] border border-white/80 bg-white/65 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6B736E]">{selectedRentalTier.name} · GST included</p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ["Hourly", homeCatalog.rates.hourly, "/hr"],
                  ["Daily", selectedRentalTier.rates.Daily, "/day"],
                  ["Weekly", selectedRentalTier.rates.Weekly, "/wk"],
                  ["Monthly", selectedRentalTier.rates.Monthly, "/mo"],
                ].map(([name, price, unit]) => (
                  <span key={String(name)} className="rounded-[18px] bg-[#F7F4EE] px-3 py-3">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B736E]">
                      {name}
                    </span>
                    <span className="mt-1 block text-lg font-semibold text-[#1C1917]">
                      {formatINR(Number(price))}
                      <span className="text-xs font-normal text-[#8A847A]"> {unit}</span>
                    </span>
                  </span>
                ))}
              </div>
              {bookingDone && rideStatus !== "Completed" && rideStatus !== "Cancelled" ? (
              <div className="mt-3 rounded-2xl bg-[#F4F6F4] px-4 py-3 text-sm text-[#5C635E]">
                You have an open normal booking. Finish payment or the ride here. Start Rent to Own after this ride is completed.
              </div>
              ) : null}
            </div>
            {step === 1 && (
              <div className="grid gap-5 md:grid-cols-2">
                <Field label="Rider Name *">
                  <MicSlot
                    label="Rider name"
                    disabled={!!riderName}
                    onText={(text) => !riderName && setRiderName(text)}
                  >
                    <input
disabled={!!riderName}
                    value={riderName}
                    onChange={(e) => setRiderName(e.target.value)}
                    className={PREMIUM_FIELD}
                    placeholder="Full name"
                  />
                  </MicSlot>
                </Field>

                <Field label="Phone Number *">
                  <MicSlot
                    label="Phone"
                    disabled={!!riderPhone}
                    onText={(text) => !riderPhone && setRiderPhone(cleanDigits(text).slice(0, 10))}
                  >
                    <input
disabled={!!riderPhone}
                    value={riderPhone}
                    onChange={(e) => setRiderPhone(cleanDigits(e.target.value).slice(0, 10))}
                    className={PREMIUM_FIELD}
                    placeholder="10 digit mobile"
                  />
                  </MicSlot>
                </Field>

                <Field label="Email">
  <input
    value={riderEmail}
    disabled
    className={PREMIUM_FIELD}
  />
</Field>

<Field label="Rider ID">
  <input
    value={riderId}
    disabled
    className={PREMIUM_FIELD}
  />
</Field>

                <Field label="Pickup City *">
                  <select
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      setHub("");
                      setSelectedBike("");
                    }}
                    className="
h-16
w-full
rounded-2xl
border
border-slate-200
bg-[#F8FAFC]
px-5
text-[15px]
font-medium
text-[#0F172A]
outline-none
transition-all
duration-300
shadow-sm
hover:border-[#22C55E]/40
focus:bg-white
focus:border-[#22C55E]
focus:ring-4
focus:ring-[#22C55E]/10
cursor-pointer
"
                  >
                    <option value="">Select city</option>
                    {cityOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Pickup Hub *">
                  <select
  value={hub}
  disabled={!city}
  onChange={(e) => {
    setHub(e.target.value);
    setSelectedBike("");
  }}
  className="
h-16
w-full
rounded-2xl
border
border-slate-200
bg-[#F8FAFC]
px-5
text-[15px]
font-medium
text-[#0F172A]
outline-none
transition-all
duration-300
shadow-sm
hover:border-[#22C55E]/40
focus:bg-white
focus:border-[#22C55E]
focus:ring-4
focus:ring-[#22C55E]/10
disabled:bg-slate-100
disabled:text-slate-400
cursor-pointer
"
>
  <option value="">{city ? "Select hub" : "Select city first"}</option>
  {filteredHubs.map((item, index) => (
  <option key={item._id || index} value={item.hubCode}>
    {item.hubName} ({item.hubCode})
    {Number(item.ratingsCount || 0) > 0
      ? ` · ${Number(item.customerRating || 0).toFixed(1)}★`
      : ""}
  </option>
))}
</select>
                  <button
                    type="button"
                    disabled={locatingHub || loading || hubs.length === 0}
                    onClick={useMyLocationForHub}
                    className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <MapPin size={16} aria-hidden="true" />
                    {locatingHub ? "Finding nearby hub…" : "Use my location"}
                  </button>
                  {locationHint ? (
                    <p className="mt-2 text-xs leading-5 text-slate-600" role="status">
                      {locationHint}
                    </p>
                  ) : null}
                </Field>

                <Field label="Employee Reference">
                  <MicSlot label="Employee reference" onText={setReferenceBy}>
                    <input
                      value={referenceBy}
                      onChange={(e) => setReferenceBy(e.target.value)}
                      className={PREMIUM_FIELD}
                      placeholder="Optional"
                    />
                  </MicSlot>
                </Field>

                <div className="flex items-end">
                  <button type="button" onClick={goToBikeStep} className={PREMIUM_BTN}>
                    Continue →
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
               <div className="mt-6 mb-6">
  <MicSlot label="Search scooter" onText={setBikeSearch}>
    <input
      type="text"
      placeholder="Search by Vehicle ID or Registration Number..."
      value={bikeSearch}
      onChange={(e) => setBikeSearch(e.target.value)}
      className={PREMIUM_FIELD}
    />
  </MicSlot>
</div>

                <div className="mb-5 grid grid-cols-2 md:grid-cols-4 gap-2">
                  {(["Hourly", "Daily", "Weekly", "Monthly"] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setRentalMode(item);
                        setRentalUnits(1);
                      }}
                      className={`min-h-16 rounded-[20px] border px-2 py-2 text-sm font-semibold shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md motion-reduce:transform-none ${
                        rentalMode === item
? "border-[#176A43] bg-[#14271D] text-white shadow-[0_8px_20px_rgba(20,39,29,.16)]"
: "border-[#E6EBE7] bg-white text-[#3F4A44] hover:border-[#91B99D]"
                      }`}
                    >
                      <span className="block text-sm sm:text-base">{item}</span>
                      <span className={`block text-xs font-semibold ${rentalMode === item ? "text-[#BFEBCB]" : "text-slate-500"}`}>
                        {formatINR(
                          item === "Hourly"
                            ? homeCatalog.rates.hourly
                            : selectedRentalTier.rates[item as RentalTierDuration]
                        )}
                        {item === "Hourly" ? "/hr" : item === "Daily" ? "/day" : item === "Weekly" ? "/wk" : "/mo"}
                      </span>
                    </button>
                  ))}
                </div>

                {rentalMode !== "Hourly" ? (
                  <section className="mb-5 rounded-[24px] border border-[#DDE8DF] bg-white p-3 shadow-[0_14px_35px_rgba(18,54,35,.06)] sm:p-4" aria-label="Choose rental plan">
                    <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#537061]">Service level</p>
                        <h3 className="mt-1 text-lg font-bold tracking-tight text-[#17261D]">Choose your EVUDDY plan</h3>
                      </div>
                      <p className="text-xs text-[#718078]">{rentalMode} fare · GST included</p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
                      {homeCatalog.rentalPlans.map((plan) => {
                        const active = rentalPlanId === plan.id;
                        const accent = {
                          lite: "from-emerald-400 to-lime-300",
                          plus: "from-cyan-400 to-emerald-300",
                          pro: "from-amber-300 to-orange-400",
                          prime: "from-fuchsia-300 to-violet-400",
                        }[plan.id];
                        return (
                          <button
                            key={plan.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setRentalPlanId(plan.id)}
                            className={`relative isolate overflow-hidden rounded-[18px] border p-3 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18754B] sm:rounded-[20px] sm:p-4 ${
                              active
                                ? "border-[#176A43] bg-gradient-to-br from-[#173D2A] via-[#102B1E] to-[#091C14] text-white shadow-[0_12px_28px_rgba(20,39,29,.2)]"
                                : "border-[#E0E8E1] bg-gradient-to-br from-white to-[#F6FAF7] text-[#17261D] hover:border-[#91B99D]"
                            }`}
                          >
                            <span className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${accent}`} aria-hidden="true" />
                            <span className="flex min-h-8 items-start justify-between gap-1 pt-1">
                              <span className="text-[13px] font-extrabold leading-4 sm:text-[15px]">{plan.name}</span>
                              {active ? <CheckCircle2 size={17} className="shrink-0 text-[#8FE0A8]" aria-hidden="true" /> : null}
                            </span>
                            <span className={`mt-1 block text-[21px] font-black tracking-[-0.05em] sm:text-[26px] ${active ? "text-white" : "text-[#14271D]"}`}>
                              {formatINR(plan.rates[rentalMode as RentalTierDuration])}
                              <span className={`ml-1 text-[10px] font-semibold tracking-normal sm:text-xs ${active ? "text-white/65" : "text-[#7A857D]"}`}>
                                {rentalMode === "Daily" ? "/day" : rentalMode === "Weekly" ? "/week" : "/month"}
                              </span>
                            </span>
                            <span className={`mt-2 block min-h-8 text-[10px] font-semibold leading-4 sm:text-[11px] ${active ? "text-white/80" : "text-[#66736A]"}`}>
                              {plan.batterySwapLabel}
                            </span>
                            <span className={`mt-1 block border-t pt-2 text-[10px] font-bold leading-4 sm:text-[11px] ${active ? "border-white/15 text-[#B6E5C2]" : "border-[#EDF0EC] text-[#28714A]"}`}>
                              {plan.serviceLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-3 text-[10px] leading-4 text-[#718078] sm:text-[11px] sm:leading-5">
                      Hourly rental stays at {formatINR(homeCatalog.rates.hourly)} per hour. Choose a refundable deposit at checkout; it is shown separately from rent.
                    </p>
                  </section>
                ) : (
                  <div className="mb-5 rounded-2xl border border-[#DDE8DF] bg-[#F7FAF7] px-4 py-3 text-sm text-[#53635A]">
                    Hourly rental is {formatINR(homeCatalog.rates.hourly)} per hour across plans. Choose the number of hours below.
                  </div>
                )}

                {!isRentToOwn && rentalMode !== "Hourly" && (
                  <section className="mb-5 rounded-2xl border border-emerald-200 bg-white p-4">
                    <h3 className="font-bold text-slate-900">When would you like to pay rent?</h3>
                    <p className="mt-1 text-xs text-slate-600">Choose a refundable deposit between ₹1,500 and ₹2,500. Pay all or part of the rent now, later, or on the selected schedule; the selected deposit must be paid before pickup.</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {([
                        ["UPFRONT", "Pay rent now", "Pay the full rent or any partial amount, plus deposit"],
                        ["DAILY", "Pay rent daily", "Deposit before pickup; rent can also be paid partially during the day"],
                        ...(rentalMode === "Daily" ? [] : [["PERIOD_END", `Pay at each ${rentalMode === "Weekly" ? "week" : "month"} end`, `Deposit before pickup; partial rent payments are accepted`]]),
                      ] as [RentalPaymentMode, string, string][]).map(([value, label, detail]) => (
                        <button key={value} type="button" aria-pressed={rentalPaymentMode === value}
                          onClick={() => {
                            paymentAmountEditedRef.current = false;
                            setPaymentAmount("");
                            setRentalPaymentMode(value);
                          }}
                          className={`rounded-xl border p-3 text-left ${rentalPaymentMode === value ? "border-emerald-600 bg-emerald-50" : "border-slate-200"}`}>
                          <span className="block text-sm font-bold text-slate-900">{label}</span>
                          <span className="mt-1 block text-xs text-slate-600">{detail}</span>
                        </button>
                      ))}
                    </div>
                    {rentalPaymentMode !== "UPFRONT" && <p className="mt-3 text-xs leading-5 text-slate-600">
                      {rentalPaymentMode === "DAILY"
                        ? "The selected refundable deposit is collected before pickup. You can also make partial rent payments during the ride; any unpaid rent is due for each completed rental day."
                        : `The selected refundable deposit is collected before pickup. Partial rent payments are accepted; remaining rent is due at each ${rentalMode === "Weekly" ? "week" : "month"} end.`}
                    </p>}
                  </section>
                )}
                <div className="mb-5 rounded-2xl border border-[#18B368]/15 bg-[#F4FFF8] px-4 py-4">
                  <p className="text-sm font-semibold text-[#0F172A]">
                    {rentalMode === "Hourly" ? "How many hours?" : "Plan length"}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {formatINR(getPlanUnitRate(currentBike, rentalMode))} per {rentalUnitLabel(rentalMode).replace(/s$/, "")} (GST included).
                  </p>
                  <div className="mt-3 flex items-center gap-3">
                    <button
                      type="button"
                      aria-label={`Decrease rental ${rentalUnitLabel(rentalMode)}`}
                      disabled={rentalUnits <= 1}
                      onClick={() => setRentalUnits((units) => Math.max(1, units - 1))}
                      className="h-11 w-11 rounded-full bg-white text-xl font-bold text-slate-700 shadow-sm ring-1 ring-slate-200 disabled:opacity-40"
                    >−</button>
                    <div className="min-w-24 text-center">
                      <span className="block text-2xl font-black text-[#0F172A]">{rentalUnits}</span>
                      <span className="text-sm font-semibold text-slate-500">{rentalUnitLabel(rentalMode)}</span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Increase rental ${rentalUnitLabel(rentalMode)}`}
                      disabled={rentalUnits >= rentalUnitLimit(rentalMode)}
                      onClick={() => setRentalUnits((units) => Math.min(rentalUnitLimit(rentalMode), units + 1))}
                      className="h-11 w-11 rounded-full bg-[#FFC900] text-xl font-bold text-[#18212B] shadow-sm disabled:opacity-40"
                    >+</button>
                    <span className="ml-auto text-right text-sm font-black text-[#146C3A]">
                      Estimated fare<br />
                      {formatINR(getRiderPayableRentalFare({
                        catalogRate: getPlanRate(currentBike, rentalMode),
                        firstRideFree: firstRideDiscountApplied,
                        rentToOwn: isRentToOwn,
                        rentalMode,
                        firstDayRate: firstDayRentalRate,
                      }))}
                    </span>
                  </div>
                  {firstRideDiscountApplied ? (
                    <p className="mt-2 text-xs font-medium text-emerald-800">
                      First rental day is free; the fare includes the remaining plan duration.
                    </p>
                  ) : null}
                </div>

                <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                  This path is hourly / daily / weekly / monthly rental. Rent to Own is the other card on Book EV.
                </div>

                   {loading ? (
  <Empty text="Loading available scooters..." />
) : !hub ? (
  <Empty text="Choose your pickup hub to view available scooters." />
) : filteredBikes.length === 0 ? (
  <Empty text="No scooters are marked Available right now. Ask admin to set bikes to Available." />
) : (              
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5 ">
                    {filteredBikes.map((bike) => {
                      const isSelected = selectedBike === bike.vehicleId;
                      const price = getRiderPayableRentalFare({
                        catalogRate: getPlanRate(bike, rentalMode),
                        firstRideFree: firstRideDiscountApplied,
                        rentToOwn: false,
                        rentalMode,
                        firstDayRate: firstDayRentalRate,
                      });
                      const scooterStickerCode = bike.stickerCode || bike.vehicleId.slice(-3);

                      return (
                        <button
                          key={bike._id}
                          type="button"
                          onClick={() => setSelectedBike(bike.vehicleId)}
                          className={`
group
relative
overflow-hidden
rounded-[32px]
border
bg-white
p-6
text-left
transition-all
duration-500
hover:-translate-y-2
hover:shadow-[0_30px_70px_rgba(15,23,42,.12)]
${
isSelected
? "border-[#18B368] shadow-[0_25px_60px_rgba(24,179,104,.20)] ring-2 ring-[#18B368]/10"
: "border-slate-200 hover:border-[#18B368]/40"
}
`}
                        >
                          <div
className="
absolute
top-0
left-0
w-full
h-1
bg-gradient-to-r
from-[#16A34A]
via-[#22C55E]
to-[#18B368]
opacity-0
group-hover:opacity-100
transition-all
duration-500
"
/>
                          <div className="flex justify-between gap-3">
                            <h4
className="
text-[28px]
font-black
tracking-[-0.03em]
text-[#0F172A]
"
                            >Scooter</h4>
                            {scooterStickerCode ? (
                              <span className="mt-1 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-emerald-800">
                                {formatVehicleStickerCode(scooterStickerCode)}
                              </span>
                            ) : null}
                            {isSelected && (

<div
className="
rounded-full
bg-[#18B368]
p-2
shadow-lg
"
>

<CheckCircle2
size={20}
className="text-white"
/>

</div>

)}
                          </div>
                          {(!bike.vehicleType || bike.vehicleType === "Electric Scooter") && (
                            <div className="mt-4 flex h-36 items-center justify-center overflow-hidden rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-white to-amber-50">
                              <YellowScooterImg className="h-full w-full p-2 transition-transform duration-300 group-hover:scale-105" alt="EVUDDY yellow electric scooter illustration" />
                            </div>
                          )}
                          <p
className="
mt-2
text-[15px]
font-medium
text-slate-500
"
>{bike.vehicleModel || "Electric Scooter"}</p>
                          {bike.vehicleColor && (
                            <p className="mt-1 text-xs font-medium text-slate-500">
                              {bike.vehicleColor}
                            </p>
                          )}
                          <p
className="
mt-1
text-[13px]
font-semibold
uppercase
tracking-[0.08em]
text-slate-400
"
>
    {bike.registrationNumber}
</p>
                          <div className="mt-4 space-y-2 text-sm text-gray-600">
                            <div>

<div className="flex justify-between mb-2">
<span>Battery </span>

<span
className="
text-[15px]
font-black
text-[#16A34A]
"
>
{bike.batteryPercentage == null ? "No live reading" : `${amount(bike.batteryPercentage)}%`}
</span>

</div>

{bike.batteryPercentage != null ? <div
className="
h-3
overflow-hidden
rounded-full
bg-slate-200
shadow-inner
"
>

<div
  className={`h-full rounded-full transition-all duration-700 ${
    amount(bike.batteryPercentage) >= 70
      ? "bg-green-500"
      : amount(bike.batteryPercentage) >= 40
      ? "bg-yellow-500"
      : "bg-red-500"
  }`}
  style={{
    width: `${amount(bike.batteryPercentage)}%`,
  }}
/>

</div> : null}

</div>
                            <div className="flex items-center justify-between">
    <span>Battery Type</span>

    <span className="font-bold text-[#0A1134]">
        {bike.batteryType || "Chargeable"}
    </span>
</div>
                            <div
className="
mt-5
rounded-[24px]
border
border-[#18B368]/10
bg-gradient-to-br
from-[#F6FFF9]
to-white
p-5
"
>

    <p className="text-xs uppercase tracking-wide text-gray-500">
        {rentalMode} Rent
    </p>

    <p
className="
mt-2
text-[34px]
font-black
tracking-[-0.03em]
text-[#16A34A]
"
>
        {formatINR(price)}
    </p>

</div>
<p
className="
mt-5
inline-flex
items-center
rounded-full
bg-slate-100
px-4
py-2
text-[13px]
font-semibold
text-slate-600
"
>
  📍 {bike.currentHub}
</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <StepButtons onBack={() => setStep(1)} onNext={goToReserveStep} nextText="Continue" />
              </div>
            )}

            {step === 3 && (
              <div>
                <div className="mb-8">

<div className="inline-flex items-center gap-3 rounded-full bg-[#F4FFF8] px-5 py-2">

<div className="h-2.5 w-2.5 rounded-full bg-[#18B368]" />

<span
className="
text-sm
font-bold
uppercase
tracking-[0.15em]
text-[#18B368]
"
>

BOOKING REVIEW

</span>

</div>

<h2
className="
mt-5
text-3xl
sm:text-4xl
font-black
tracking-[-0.03em]
text-[#0F172A]
"
>

Review Your Booking

</h2>

<p
className="
mt-3
text-[17px]
leading-8
text-slate-500
max-w-2xl
"
>

Verify all booking details before reserving your EVUDDY scooter.

</p>

</div>

                <div
                  className="evuddy-glass-panel
mt-8
rounded-[30px]
border-white/80
bg-gradient-to-br
from-white/90
to-emerald-50/70
p-7
shadow-[0_15px_40px_rgba(24,179,104,.08)]
"
>
                  <p className="text-xs uppercase tracking-[0.14em] text-slate-500">

                    {selectedDeferredMode ? "BOOKING TOTAL · RENT + DEPOSIT" : "TOTAL DUE BEFORE PICKUP"}

</p>

<p
className="
mt-3
text-3xl
sm:text-[42px]
font-black
tracking-[-0.03em]
text-[#16A34A]
"
>

{formatINR(payableAmount)}

</p>

<p className="mt-3 leading-6 text-slate-600">
  Includes GST in the rental fare and a refundable deposit of <strong className="text-emerald-800">{formatINR(securityDeposit)}</strong>.
  {selectedDeferredMode
    ? ` Before pickup, pay the selected refundable deposit (${formatINR(dueBeforePickup)}). Rent can be paid in parts and follows your selected schedule; the first ride's free day is excluded when eligible.`
    : " Before pickup, the selected refundable deposit is due. You may pay all or part of the rental amount now or later."}
</p>
                </div>

                <div
className="
mt-8
rounded-[32px]
border
border-slate-200
bg-white
p-8
shadow-[0_25px_70px_rgba(15,23,42,.08)]
"
>

  <h3
className="
mb-8
text-[30px]
font-black
tracking-[-0.03em]
text-[#0F172A]
"
>
    Booking Review
  </h3>

  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

    <Summary label="Rider Name" value={riderName} />

    <Summary label="Rider ID" value={riderId || "-"} />

    <Summary label="Scooter sticker code" value={currentBike?.stickerCode ? formatVehicleStickerCode(currentBike.stickerCode) : "Assigned on confirmation"} />

    <Summary
      label="Vehicle Model"
      value={currentBike?.vehicleModel || "-"}
    />

    <Summary
      label="Registration"
      value={currentBike?.registrationNumber || "-"}
    />

    <Summary label="Pickup City" value={city} />

    <Summary
      label="Pickup Hub"
      value={hubLabel}
    />

    <Summary label="Rental Mode" value={rentalMode} />

    <Summary
      label={rentalMode === "Hourly" ? "Hours booked" : "Plan length"}
      value={`${rentalUnits} ${rentalUnitLabel(rentalMode)}`}
    />

    <Summary
      label="Rental (GST included)"
      value={formatINR(tax.totalWithGst)}
    />

    <Summary
      label="CGST included"
      value={formatINR(tax.cgstAmount)}
    />

    <Summary
      label="SGST 2.5%"
      value={formatINR(tax.sgstAmount)}
    />

    <Summary
      label="GST included (5%)"
      value={formatINR(tax.gstAmount)}
    />

    <div className="rounded-2xl border border-[#DDE8DF] bg-[#F7FAF7] p-4 text-sm font-semibold text-[#24342A]">
      <span>Security deposit · refundable</span>
      <strong className="mt-1 block text-xl text-[#16804D]">{formatINR(securityDeposit)}</strong>
      {!bookingDone && !isRentToOwn && rentalMode !== "Hourly" ? <label className="mt-3 block text-xs font-semibold text-slate-700">Choose deposit (₹1,500–₹2,500)
        <input type="number" min={1500} max={2500} step={50} value={riderDepositAmount}
          onChange={event => { const value = Number(event.target.value); if (Number.isFinite(value) && value >= 1500 && value <= 2500) setRiderDepositAmount(Math.round(value * 100) / 100); }}
          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900" />
      </label> : null}
      <span className="mt-1 block text-xs font-normal leading-5 text-[#69776E]">
        Reconciled after the scooter is returned and cleared.
      </span>
      {bookingDone ? (
        <span className="mt-2 block text-xs font-normal leading-5 text-[#42564A]">
          Collected {formatINR(securityDepositCollected)} · balance to selected deposit {formatINR(securityDepositPending)}{securityDepositHeld < securityDepositCollected ? " · refund processed" : ""}
        </span>
      ) : null}
    </div>

    <Summary
      label="Security Deposit"
      value={formatINR(securityDeposit)}
    />

    <Summary
      label="Due before pickup"
      value={formatINR(dueBeforePickup)}
    />

    <Summary
      label="Rent billing"
      value={selectedDeferredMode
        ? rentalPaymentMode === "DAILY" ? "Daily, at day end" : rentalPaymentMode === "PERIOD_END" ? `${rentalMode} period end` : "Booked term end"
        : "Full amount upfront"}
    />

    <Summary
      label={selectedDeferredMode ? "Booking total · rent + deposit" : "Total due before pickup"}
      value={formatINR(payableAmount)}
      strong
    />

  </div>

</div>

                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <button type="button" onClick={() => setStep(2)} className={`${BOOKING_BTN_SECONDARY} sm:flex-1`}>
                    <ArrowLeft size={17} className="mr-2 inline" /> Back one step
                  </button>

                  <button
                    type="submit"
                    disabled={bookingDone || saving}
                    className={`${BOOKING_BTN_PRIMARY} sm:flex-1`}
                  >
                    <ShieldCheck size={18} />
                    {saving ? "Reserving..." : bookingDone ? "Reserved" : "Reserve Scooter"}
                  </button>
                </div>

                {bookingDone && step < 4 ? (
                  <button type="button" onClick={() => setStep(4)} className={`${BOOKING_BTN_PRIMARY} mt-4`}>
                    Continue to payment
                  </button>
                ) : null}
              </div>
            )}

            {step === 4 && (
              <div className="min-w-0">
                {bookingDone && !isRentToOwn && rideStatus !== "Completed" && rideStatus !== "Cancelled" ? (
                  <section className="mb-5 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-lime-50 p-4 shadow-sm sm:p-5" aria-label="Rental security deposit status">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="text-sm font-bold text-[#153B28]">Refundable deposit target</p>
                      <p className="text-xl font-black tracking-tight text-[#176A43]">{formatINR(securityDeposit)}</p>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:text-sm">
                      <p className="rounded-xl bg-white/80 px-3 py-2 text-slate-600">Collected <strong className="text-slate-900">{formatINR(securityDepositCollected)}</strong></p>
                      <p className="rounded-xl bg-white/80 px-3 py-2 text-slate-600">Pending to target <strong className="text-slate-900">{formatINR(securityDepositPending)}</strong></p>
                    </div>
                    <p className="mt-3 text-xs leading-5 text-slate-600">
                      Refunds are limited to the amount collected after return checks.
                    </p>
                  </section>
                ) : null}
                {bookingDone && rideStatus === "In Ride" && !isRentToOwn ? (
                  <section className="mb-5 rounded-2xl border border-sky-200 bg-sky-50/80 p-4" aria-live="polite" aria-label="Phone GPS sharing status">
                    <div className="flex items-center gap-2 text-sm font-bold text-sky-950">
                      <MapPin size={17} aria-hidden="true" /> Phone GPS during this ride
                    </div>
                    <p className="mt-1 text-sm text-sky-900">{riderGpsStatus || "Starting phone GPS…"}</p>
                    {riderGpsUpdatedAt ? <p className="mt-1 text-xs text-sky-800">Last shared at {riderGpsUpdatedAt}</p> : null}
                    <p className="mt-2 text-xs leading-5 text-sky-800">Phone GPS needs your location permission and may pause if the browser is closed or put in the background. The scooter tracker reports separately.</p>
                  </section>
                ) : null}
                {bookingDone && rideStatus === "In Ride" && !isRentToOwn && firebaseIdToken ? (
                  <div className="mb-5">
                    {rentalMode !== "Hourly" && <RiderSwapReportCard bookingId={bookingId} token={firebaseIdToken} />}
                    <BatteryEvidenceCapture
                      key={`${bookingId}-start`}
                      bookingId={bookingId}
                      stage="RIDE_START"
                      token={firebaseIdToken}
                      onSaved={() => setStartBatteryEvidenceSaved(true)}
                    />
                    {startBatteryEvidenceSaved ? (
                      rentalMode !== "Hourly" ? (
                        <div className="mt-4">
                          <BatterySwapCapture
                            bookingId={bookingId}
                            token={firebaseIdToken}
                            planName={bookingRentalPlanName || rentalPlanById(rentalPlanId)?.name || "Rental plan"}
                            used={batterySwapsUsed}
                            included={batterySwapsIncluded || rentalPlanById(rentalPlanId)?.includedBatterySwaps || 0}
                            unlimited={false}
                            payPerUse={rentalPlanId === "prime" || bookingRentalPlanName.toLowerCase() === "prime"}
                            onSaved={setBatterySwapsUsed}
                          />
                        </div>
                      ) : null
                    ) : (
                      <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Complete this starting battery and meter check before recording swaps or ending the ride.</p>
                    )}
                  </div>
                ) : null}
                {rideStatus !== "Completed" ? (
                <div className="mb-6 sm:mb-8">
<div className="inline-flex items-center gap-3 rounded-full bg-[#F4FFF8] px-5 py-2">
<div className="h-2.5 w-2.5 rounded-full bg-[#18B368]" />
<span className="text-sm font-bold uppercase tracking-[0.15em] text-[#18B368]">
{paymentSuccess
    ? "BOOKING CONFIRMED"
    : remainingPayLocked
      ? "REMAINING PAYMENT"
      : "SECURE PAYMENT"}
</span>
</div>
<h2 className="mt-5 text-2xl font-black tracking-[-0.03em] text-[#0F172A] sm:text-4xl">
{paymentSuccess
    ? "You're booked"
    : remainingPayLocked
      ? "Pay the remaining amount"
      : "Complete your payment"}
</h2>
<p className="mt-3 max-w-2xl text-base leading-7 text-slate-500 sm:text-[17px] sm:leading-8">
{paymentSuccess
    ? "Payment is complete. Use the OTP below at the selected yard. Download the summary if you want a copy."
    : remainingPayLocked
      ? pickupOtp || pickupOtpVerified
        ? "Pickup OTP is issued. Razorpay will charge only the remaining due."
        : securityDepositPending > 0.009
          ? firstRideDiscountApplied
            ? `The minimum refundable deposit is received. Pickup OTP is being prepared; ${formatINR(securityDepositPending)} remains to the target.`
            : `The pickup deposit minimum is covered. Rent can follow your selected payment schedule; ${formatINR(securityDepositPending)} remains to the deposit target.`
          : "The booking amount is paid. Pickup OTP is being prepared."
      : bookingDone
        ? paidAmount > 0.009 && pickupPaymentBounds.firstPayment
          ? `Paid ${formatINR(paidAmount)} · deposit pending ${formatINR(securityDepositPending)}.`
          : firstRideDiscountApplied
            ? firstRidePaymentNote
            : "The selected deposit is due before pickup; rental payments may be partial."
        : "Reserve a scooter first."}
</p>
{bookingDone && rideStatus !== "Completed" && rideStatus !== "Cancelled" ? (
  <button
    type="button"
    onClick={() => setStep(3)}
    className="mt-4 inline-flex min-h-10 items-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50"
  >
    <ArrowLeft size={17} className="mr-2 inline" /> Back to booking summary
  </button>
) : null}
</div>
                ) : null}

{!paymentSuccess && rideStatus !== "Completed" && rideStatus !== "Cancelled" ? (
<div
className="
mt-8
rounded-[32px]
border
border-[#18B368]/10
bg-gradient-to-br
from-[#F6FFF9]
to-white
p-4
sm:p-7
shadow-[0_15px_40px_rgba(24,179,104,.08)]
"
>

<p
className="
text-xs
font-bold
tracking-[0.16em]
uppercase
text-slate-500
"
>

PAYMENT AMOUNT

</p>
<p className="mt-2 text-sm text-slate-500">
  {deferredRental
    ? `Scheduled amount now: ${formatINR(schedule.dueNow)}. You can pay any positive amount up to the remaining balance.`
    : remainingPayLocked
    ? "Remaining amount due."
    : firstRideDiscountApplied
      ? firstRidePaymentNote
      : "Rental fare plus refundable deposit."}
</p>
    {remainingPayLocked ? (
  <div className="mt-4 flex h-16 items-center rounded-2xl border border-slate-200 bg-slate-50 px-6 text-[22px] font-black text-[#16A34A]">
    {formatINR(pendingAmount)}
  </div>
) : (
<input
  type="number"
  value={paymentAmount}
  disabled={!bookingDone || paymentSuccess}
  min={riderPayBounds.min}
  max={riderPayBounds.max}
  step="0.01"
  onChange={(e) => {
    paymentAmountEditedRef.current = true;
    setPaymentAmount(e.target.value);
  }}
  className="
mt-4
h-16
w-full
rounded-2xl
border
border-slate-200
bg-white
px-6
text-[22px]
font-black
text-[#16A34A]
outline-none
focus:border-[#18B368]
focus:ring-4
focus:ring-[#18B368]/10
"
  placeholder="Pay now amount"
/>
)}
<p className="mt-2 text-xs leading-5 text-slate-500">Enter any positive payment up to the balance. The selected refundable deposit still must be fully covered before pickup OTP is issued; rental balance can remain due.</p>

</div>
) : null}

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
  <AmountBox
    label="Total"
    value={formatINR(payableAmount)}
    tone="green"
  />
  <AmountBox
    label="Paid"
    value={formatINR(paidAmount)}
    tone="green"
  />

  <AmountBox
    label={deferredRental ? "Contract balance" : "Pending"}
    value={formatINR(pendingAmount || Math.max(0, payableAmount - paidAmount))}
    tone="amber"
  />
</div>

                {bookingDone && !paymentSuccess && amountDue > 0.009 && rideStatus !== "Completed" && rideStatus !== "Cancelled" ? (
                <section className="mt-7 space-y-4" aria-label="Choose payment method">
                  <details className="rounded-2xl border border-red-200 bg-red-50 p-4">
                    <summary className="cursor-pointer font-extrabold text-red-900">Pay by Kotak UPI QR</summary>
                    <div className="mt-3 space-y-2 text-sm text-slate-800">
                      <p>Pay {formatINR(deferredRental ? dueAtSelectedSchedule : amountDue)} to SHUBHRAX MOBILITY LIMITED. Enter the amount in your UPI app and retain the bank reference.</p>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/brand/kotak-upi-qr.jpg" alt="Kotak UPI QR for SHUBHRAX MOBILITY LIMITED" className="mx-auto w-full max-w-[280px] rounded-xl" />
                      <p>Booking {bookingId}. The team must confirm receipt in the company bank account before pickup OTP eligibility updates. You can refresh after confirmation.</p>
                    </div>
                  </details>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={paymentPreferenceBusy || paymentLoading}
                      aria-pressed={!cashAtYardRequestedAt}
                      onClick={() => void choosePaymentPreference("RAZORPAY")}
                      className={`rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/20 ${cashAtYardRequestedAt ? "border-slate-200 bg-white hover:border-slate-300" : "border-emerald-500 bg-emerald-50 shadow-sm"}`}
                    >
                      <span className="flex items-center gap-2 text-sm font-extrabold text-slate-900"><CreditCard size={18} className="text-emerald-700" /> Pay online</span>
                      <span className="mt-1 block text-xs leading-5 text-slate-600">Continue with the secure Razorpay checkout.</span>
                    </button>
                    <button
                      type="button"
                      disabled={paymentPreferenceBusy || paymentLoading || dueAtSelectedSchedule <= 0.009}
                      aria-pressed={Boolean(cashAtYardRequestedAt)}
                      onClick={() => void choosePaymentPreference("CASH_AT_YARD")}
                      className={`rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50 ${cashAtYardRequestedAt ? "border-amber-400 bg-amber-50 shadow-sm" : "border-slate-200 bg-white hover:border-amber-300"}`}
                    >
                      <span className="flex items-center gap-2 text-sm font-extrabold text-slate-900"><Wallet size={18} className="text-amber-700" /> Cash at the yard</span>
                      <span className="mt-1 block text-xs leading-5 text-slate-600">Pay the yard manager in person; the manager records the actual receipt.</span>
                    </button>
                  </div>

                  {cashAtYardRequestedAt ? (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-950" role="status">
                      <p className="font-extrabold">Cash collection requested · {formatINR(dueAtSelectedSchedule)} remaining balance</p>
                      <p className="mt-1 leading-6">No online payment has been recorded. At the yard, the manager confirms the amount in Booking Management; adding a cash photo is optional. The server issues the pickup OTP only after the required payment amount is recorded.</p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={(deferredRental ? Number(paymentAmount) <= 0 : amountDue <= 0) || paymentLoading || paymentPreferenceBusy}
                      onClick={payWithRazorpay}
                      className={`${BOOKING_BTN_PRIMARY} w-full`}
                    >
                      <CreditCard size={18} />
                      {paymentLoading
                        ? "Processing..."
                        : remainingPayLocked
                          ? `Pay remaining ${formatINR(pendingAmount)} with Razorpay`
                          : "Pay securely with Razorpay"}
                    </button>
                  )}
                  {paymentPreferenceBusy ? <p className="text-center text-xs text-slate-500" role="status">Saving your payment choice…</p> : null}
                  {paymentMessage ? <p className="text-center text-xs leading-5 text-slate-600" role="status">{paymentMessage}</p> : null}
                  <p className="text-center text-xs leading-5 text-slate-500">
                    Cash is recorded only after a yard manager confirms receipt. EVUDDY wallet is reserved for returned security deposits, not booking payments.
                  </p>
                </section>
                ) : null}

                {bookingDone && rideStatus === "Completed" && periodicRental && schedule.dueNow > 0.009 && (
                  <button type="button" disabled={paymentLoading} onClick={payWithRazorpay} className={BOOKING_BTN_PRIMARY}>
                    Pay final balance {formatINR(schedule.dueNow)}
                  </button>
                )}
                {bookingDone && rideStatus === "Completed" ? (
                  <div className="mt-2 space-y-4 sm:mt-4">
                    <div className="overflow-hidden rounded-[28px] border border-emerald-200/80 bg-[radial-gradient(circle_at_top_right,_rgba(24,179,104,0.22),_transparent_45%),linear-gradient(165deg,#042117_0%,#0B1B16_48%,#0f2a22_100%)] px-4 py-7 text-left text-white shadow-[0_24px_70px_rgba(11,27,22,0.32)] sm:rounded-[32px] sm:px-7 sm:py-9">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-2 rounded-full border border-[#6EE7A8]/30 bg-[#6EE7A8]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.22em] text-[#6EE7A8]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#6EE7A8]" />
                            Ride complete
                          </span>
                          {bookingId ? (
                            <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/80">
                              {bookingId}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-4 text-2xl font-black leading-tight tracking-[-0.04em] sm:text-4xl">
                          Thank you for riding with EVUDDY
                        </p>
                        <p className="mt-3 max-w-xl text-sm leading-7 text-white/72 sm:text-[15px]">
                          The yard has taken the scooter back. Your trip is closed on our books.
                          Deposit refunds, if any, go back on the original Razorpay payment.
                        </p>
                        {firebaseIdToken && bookingId && !isRentToOwn ? (
                          <div className="mt-6 rounded-2xl bg-white p-4 text-slate-900 sm:p-5">
                            <p className="mb-3 text-sm font-bold text-slate-950">Final battery check · after yard handover</p>
                            <p className="mb-4 text-sm leading-6 text-slate-600">{returnBatteryEvidenceSaved ? "Your final battery and meter evidence has been saved to this ride." : "After the yard accepts the scooter with the ride-end OTP, photograph the fitted battery and meter and enter the final percentage and kilometres."}</p>
                            <BatteryEvidenceCapture
                              key={`${bookingId}-return`}
                              bookingId={bookingId}
                              stage="YARD_RETURN"
                              token={firebaseIdToken}
                              onSaved={() => setReturnBatteryEvidenceSaved(true)}
                            />
                          </div>
                        ) : null}
                        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                          <button
                            type="button"
                            onClick={() => {
                              resetRiderBookingChoice();
                              window.location.href = "/ride-options";
                            }}
                            className="min-h-12 w-full rounded-full bg-[#18B368] px-5 py-3 text-sm font-bold text-white shadow-[0_12px_30px_rgba(24,179,104,0.35)] sm:w-auto"
                          >
                            Book another ride
                          </button>
                          <p className="text-xs leading-6 text-white/55 sm:max-w-xs sm:text-sm">
                            Log out or Back to website from the menu (top right) when you are done.
                          </p>
                        </div>
                        {firebaseIdToken && bookingId ? (
                          <div className="mt-7 border-t border-white/10 pt-6">
                            <RideReviewCard
                              bookingId={bookingId}
                              token={firebaseIdToken}
                              layout="hero"
                              existing={
                                myReviews.find(
                                  (row) =>
                                    normalizeBookingId(row.bookingId) ===
                                    normalizeBookingId(bookingId)
                                ) || null
                              }
                              onSaved={(review) =>
                                setMyReviews((rows) => [
                                  { ...review, bookingId },
                                  ...rows.filter(
                                    (row) =>
                                      normalizeBookingId(row.bookingId) !==
                                      normalizeBookingId(bookingId)
                                  ),
                                ])
                              }
                            />
                          </div>
                        ) : null}
                      </div>
                  </div>
                ) : bookingDone && paidAmount > 0 ? (
                  <div className="mt-4 space-y-3">
                    {pickupOtp && pickupPaymentMet && !pickupOtpVerified ? (
                      <div className="rounded-2xl border border-green-200 bg-green-50 px-5 py-5">
                        <p className="text-xs font-bold uppercase tracking-widest text-green-800">
                          Pickup OTP — tell this to the yard
                        </p>
                        <p className="mt-2 text-5xl font-black tracking-[0.28em] text-green-700">
                          {pickupOtp}
                        </p>
                        <p className="mt-2 text-sm text-green-800">
                          Tell this OTP at {hubLabel}. After the yard saves it, swipe Ride started below.
                        </p>
                        <button
                          type="button"
                          onClick={() => void sendOtpSms()}
                          className="mt-3 rounded-full border border-green-300 bg-white px-4 py-2 text-xs font-bold uppercase tracking-wide text-green-800"
                        >
                          Resend OTP SMS
                        </button>
                        {otpSmsStatus ? (
                          <p className="mt-2 text-xs text-green-900">{otpSmsStatus}</p>
                        ) : null}
                      </div>
                    ) : pickupOtpVerified && pickupPaymentMet && rideStatus !== "In Ride" ? (
                      <div className="rounded-2xl border border-sky-200 bg-sky-50 px-5 py-4 text-sm text-sky-950">
                        Yard confirmed pickup and unlocked the scooter. Slide to start your ride.
                      </div>
                    ) : rideStatus === "In Ride" ? null : (
                      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
                        {pickupPaymentMet
                          ? securityDepositPending > 0.009
                            ? `Deposit paid ${formatINR(securityDepositCollected)} · pending ${formatINR(securityDepositPending)}. Pickup OTP is being prepared.`
                            : "Booking payment is complete. Pickup OTP is being prepared."
                          : "Complete the required payment to unlock pickup."}
                      </div>
                    )}

                    {pickupPaymentMet && pickupOtpVerified && rideStatus !== "In Ride" && rideStatus !== "Completed" ? (
                      <div className="space-y-3">
                        <RideSwipeControl
                          label="Slide to start ride"
                          hint={isRentToOwn ? "Yard has saved your pickup OTP. Slide to mark the ride as started." : "After the yard confirms pickup OTP, slide to start. Then capture the starting battery and meter photos."}
                          busy={rideSwipeBusy}
                          onConfirm={() => swipeRide("/api/rides/rider-start")}
                        />
                      </div>
                    ) : null}

                    {rideStatus === "In Ride" && periodicRental && schedule.continuationRequired && schedule.dueNow <= 0.009 && (
                      <button type="button" disabled={rideSwipeBusy} onClick={() => void confirmRentalPeriod()} className={BOOKING_BTN_PRIMARY}>
                        Confirm next rental period
                      </button>
                    )}
                    {rideStatus === "In Ride" && !periodicRental && (deferredRental ? schedule.dueNow : pendingAmount) > 0.009 ? (
                      <p className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">
                        {isRentToOwn
                          ? `Today’s Rent to Own ${formatINR(pendingAmount)} (GST included) is due. Pay here or as cash at the yard. Keep the scooter — no ride-end OTP.`
                          : `Remaining ${formatINR(pendingAmount)} must be paid here or as cash at the yard before you can swipe Ride end. Paying remaining does not create the OTP yet.`}
                      </p>
                    ) : null}

                    {rideEndOtp ? (
                      <div className="rounded-2xl border border-[#1F6B4A]/20 bg-gradient-to-br from-[#E8F3EC] to-white px-5 py-5 text-[#1C1917]">
                        <p className="text-xs font-bold uppercase tracking-widest text-[#1F6B4A]">
                          Ride end OTP — tell this to the yard on return
                        </p>
                        <p className="mt-2 text-5xl font-black tracking-[0.28em] text-[#0F172A]">{rideEndOtp}</p>
                        <p className="mt-2 text-sm text-[#5C635E]">
                          Same as pickup: you generate it, the yard enters it, then the scooter is taken in.
                        </p>
                        <button
                          type="button"
                          onClick={() => void sendOtpSms()}
                          className="mt-3 rounded-full border border-[#1F6B4A]/25 bg-white px-4 py-2 text-xs font-bold uppercase tracking-wide text-[#1F6B4A] print:hidden"
                        >
                          Resend OTP SMS
                        </button>
                      </div>
                    ) : rideStatus === "In Ride" && (pendingAmount <= 0.009 || periodicRental) && !isRentToOwn ? (
                      <div className="space-y-3">
                        <RideSwipeControl
                          label="Slide to end ride"
                          hint={startBatteryEvidenceSaved
                            ? "At the yard, slide to generate your ride-end OTP. After the yard accepts the scooter, record the final battery and meter photos on the ride-complete screen."
                            : "Starting battery photos are missing. You can still return the scooter; the yard must record final return evidence and the missing start check will be flagged for review."}
                          disabled={false}
                          busy={rideSwipeBusy}
                          onConfirm={() => swipeRide("/api/rides/rider-end")}
                        />
                      </div>
                    ) : rideStatus === "In Ride" && isRentToOwn && pendingAmount <= 0.009 ? (
                      <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm text-emerald-900">
                        Today’s Rent to Own day is paid. Keep the scooter. Tomorrow’s GST-included fare will appear here when due. No ride-end OTP.
                      </p>
                    ) : null}
                  </div>
                ) : bookingDone ? (
                  <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
                    {firstRideDiscountApplied
                      ? firstRidePaymentNote
                      : "Rental fare and refundable deposit are due before pickup."}
                  </div>
                ) : null}

                {paymentMessage && (

<div
className="
mt-7
rounded-[30px]
border
border-sky-200
bg-gradient-to-br
from-sky-50
to-white
p-6
"
>

<p className="font-bold text-blue-700">
Payment Status
</p>

<p className="mt-2 text-sm text-gray-700">
{paymentMessage}
</p>

</div>

)}

{bookingDone && bookingId && firebaseIdToken && rideStatus !== "Completed" && rideStatus !== "Cancelled" ? (
  <RiderComplaintTicket
    bookingId={bookingId}
    token={firebaseIdToken}
    riderPhone={riderPhone}
    riderId={riderId}
    rideStatus={rideStatus}
  />
) : bookingDone && bookingId && rideStatus !== "Completed" && rideStatus !== "Cancelled" ? (
  <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
    Sign in with your booking phone to send a rider complaint ticket from this payment step.
  </div>
) : null}

{rideStatus === "Completed" &&
  pastRides.some(
    (r) =>
      String(r.rideStatus) === "Completed" &&
      normalizeBookingId(r.bookingId) !== normalizeBookingId(bookingId)
  ) && (
<div className="mt-8 rounded-2xl border border-slate-200 bg-white p-4 text-left sm:p-5">
    <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
      <p className="text-sm font-bold text-[#0F172A]">Your ride history</p>
      <p className="mt-1 text-xs text-slate-500">
        Ratings for past trips appear here after you submit them on the ride-complete screen.
      </p>
      <ul className="mt-3 divide-y divide-slate-200/80">
        {pastRides
          .filter(
            (ride) =>
              String(ride.rideStatus) === "Completed" &&
              normalizeBookingId(ride.bookingId) !== normalizeBookingId(bookingId)
          )
          .map((ride) => {
          const existing = myReviews.find(
            (row) => normalizeBookingId(row.bookingId) === normalizeBookingId(ride.bookingId)
          );
          const stars = Number(existing?.stars || ride.reviewStars || 0);
          return (
            <li
              key={String(ride.bookingId)}
              className="flex flex-col gap-1 py-3 text-sm text-slate-700 sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="min-w-0 font-medium">
                <span className="text-[#0F172A]">{ride.bookingId}</span>
                <span className="text-slate-400"> · </span>
                {ride.vehicleModel || "Scooter"}
                {ride.pickupCity ? ` · ${ride.pickupCity}` : ""}
              </p>
              {stars > 0 ? (
                <p className="shrink-0 text-amber-700">
                  {"★".repeat(Math.min(5, stars))}{" "}
                  <span className="text-xs text-slate-500">
                    ({existing?.status || ride.reviewStatus || "Rated"})
                  </span>
                </p>
              ) : (
                <p className="shrink-0 text-xs text-slate-500">Not rated</p>
              )}
            </li>
          );
        })}
      </ul>
      {hasMorePastRides ? (
        <button
          type="button"
          disabled={loadingMorePastRides}
          onClick={() => void loadPastRides(firebaseIdToken, true)}
          className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 disabled:opacity-60"
        >
          {loadingMorePastRides ? "Loading…" : "Load older rides"}
        </button>
      ) : null}
    </div>
</div>
)}

{bookingDone && isRentToOwn && rideStatus !== "Cancelled" ? (
    <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
      <p className="text-sm font-bold text-emerald-900">Your daily receipts</p>
      <p className="mt-1 text-xs text-emerald-800">
        Each day’s GST-included Rent to Own fare is recorded here and emailed/SMS’d to you as a receipt.
      </p>
      {receipts.length ? (
      <ul className="mt-2 space-y-1 text-xs text-emerald-950">
        {receipts.map((row) => (
          <li key={String(row.transactionId)}>
            {row.invoiceNumber || row.transactionId} · ₹{Number(row.amount || 0).toFixed(2)} ·{" "}
            {row.paymentMethod} · {row.createdAt ? new Date(row.createdAt).toLocaleString("en-IN") : ""}
          </li>
        ))}
      </ul>
      ) : (
        <p className="mt-2 text-xs text-emerald-800">Receipts appear as soon as today’s payment is captured.</p>
      )}
      {hasMoreReceipts ? (
        <button
          type="button"
          disabled={loadingMoreReceipts}
          onClick={() => void loadReceipts(firebaseIdToken, true)}
          className="mt-3 rounded-xl border border-emerald-200 bg-white px-4 py-2 text-xs font-bold text-emerald-900 disabled:opacity-60"
        >
          {loadingMoreReceipts ? "Loading…" : "Load older receipts"}
        </button>
      ) : null}
    </div>
    </div>
) : null}
              </div>
            )}
          </form>

          <aside
            id="booking-print-summary"
            className="min-w-0 space-y-6 lg:sticky lg:top-24 lg:self-start xl:top-28"
          >
            <div
className="
rounded-[28px]
border
border-slate-200
bg-white/95
backdrop-blur-xl
p-4
shadow-[0_35px_90px_rgba(15,23,42,.10)]
sm:rounded-[36px]
sm:p-6
lg:p-8
"
>
              <div className="mb-6 flex items-start justify-between gap-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-800">
                    Reservation
                  </p>
                  <h2 className="mt-1 text-2xl font-black tracking-[-0.03em] text-[#0F172A]">
                    Booking summary
                  </h2>
                  <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
                    Dates, hub, vehicle, and amounts for this booking.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const rows: Array<[string, string]> = [
                      ["Booking ID", bookingId || "-"],
                      ["Rider", riderName || "-"],
                      ["Phone", riderPhone || "-"],
                      ["City", city || "-"],
                      ["Hub", hubLabel || "-"],
                      ["Scooter sticker code", currentBike?.stickerCode ? formatVehicleStickerCode(currentBike.stickerCode) : "-"],
                      ["Model", currentBike?.vehicleModel || "-"],
                      ["Registration", currentBike?.registrationNumber || "-"],
                      ["Rental", formatINR(rentalAmount)],
                      ...(referralRewardDaysApplied > 0 ? [["Referral reward", `${referralRewardDaysApplied} free rental day(s)`] as [string, string], ["Referral rental discount", `−${formatINR(referralRentalDiscountAmount)}`] as [string, string]] : []),
                      ["CGST 2.5%", formatINR(tax.cgstAmount)],
                      ["SGST 2.5%", formatINR(tax.sgstAmount)],
                      ["Security deposit target", formatINR(securityDeposit)],
                      ["Deposit actually collected", formatINR(securityDepositCollected)],
                      ["Deposit still held", formatINR(securityDepositHeld)],
                      ["Balance to deposit target", formatINR(securityDepositPending)],
                      ["Paid", formatINR(paidAmount)],
                      ["Pending", formatINR(pendingAmount)],
                    ];
                    const html = `<!doctype html><html><head><meta charset="utf-8"><title>EVUDDY ${bookingId || "booking"}</title>
<style>body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}h1{color:#18B368}table{width:100%;border-collapse:collapse}td{border-bottom:1px solid #e5e7eb;padding:10px 0}td:first-child{font-weight:700;width:42%}</style></head><body>
<p>EVUDDY · SMART ELECTRIC MOBILITY</p>
<h1>Booking summary</h1>
<table>${rows.map(([label, value]) => `<tr><td>${label}</td><td>${value}</td></tr>`).join("")}</table>
<p style="margin-top:24px;font-size:12px;color:#64748b">Security deposit is held until the scooter is returned. Ride-end OTP is issued only after remaining fare is ₹0 and you swipe at the yard.</p>
</body></html>`;
                    downloadHtmlFile(
                      `EVUDDY-booking-${bookingId || "summary"}.html`,
                      html
                    );
                  }}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold uppercase tracking-wide text-slate-700 shadow-sm print:hidden"
                >
                  <Download size={16} className="text-[#18B368]" />
                  Download invoice
                </button>
              </div>

              <div className="space-y-3 text-sm">
                <Summary label="Rider" value={riderName || "-"} />
                <Summary label="Phone" value={riderPhone || "-"} />
                <Summary label="City" value={city || "-"} />
                <Summary label="Hub" value={hubLabel} />
                {displayHub?.hubLocation &&
                displayHub.hubLocation !== displayHub.hubName ? (
                  <Summary label="Yard address" value={String(displayHub.hubLocation)} />
                ) : null}
                <Summary label="Scooter sticker code" value={currentBike?.stickerCode ? formatVehicleStickerCode(currentBike.stickerCode) : "-"} />
                <Summary
  label="Model"
  value={currentBike?.vehicleModel || "-"}
/>
<Summary
  label="Registration"
  value={currentBike?.registrationNumber || "-"}
/>
<Summary
  label="Battery"
  value={`${amount(currentBike?.batteryPercentage)}%`}
/>
                <Summary label="Rental" value={formatINR(rentalAmount)} />
                {referralRewardDaysApplied > 0 ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-xs leading-5 text-emerald-900">
                    <strong>{referralRewardDaysApplied} free rental day(s) applied</strong> · {formatINR(referralRentalDiscountAmount)} off rental charges. Security deposit, battery swaps and other charges are not covered.
                  </div>
                ) : null}
                <Summary label="CGST 2.5%" value={formatINR(tax.cgstAmount)} />
                <Summary label="SGST 2.5%" value={formatINR(tax.sgstAmount)} />
                <Summary label="Security deposit target" value={formatINR(securityDeposit)} />
                {bookingDone ? (
                  <>
                    <Summary label="Deposit collected" value={formatINR(securityDepositCollected)} />
                    <Summary label="Deposit still held" value={formatINR(securityDepositHeld)} />
                    <Summary label="Balance to deposit target" value={formatINR(securityDepositPending)} />
                  </>
                ) : null}
                <Summary label="Grand Total" value={formatINR(payableAmount)} strong />
                {bookingDone ? (
                  <>
                    <Summary label="Paid" value={formatINR(paidAmount)} />
                    <Summary label="Pending" value={formatINR(pendingAmount)} />
                  </>
                ) : null}
                <div
  className="
  flex
  items-center
  justify-between
  border-b
  border-slate-100
  py-4
  "
>
  <span
    className="
    text-[13px]
    font-semibold
    uppercase
    tracking-[0.08em]
    text-slate-500
    "
  >
    Payment
  </span>

  <span
    className={`
    rounded-full
    px-3
    py-1.5
    text-xs
    font-bold
    ${
      paymentSuccess
        ? "bg-green-100 text-green-700"
        : bookingPaymentStatus === "Partial" || (bookingDone && paidAmount > 0)
        ? "bg-sky-100 text-sky-800"
        : bookingDone
        ? "bg-amber-100 text-amber-700"
        : "bg-slate-100 text-slate-600"
    }
    `}
  >
    {
      paymentSuccess
        ? "PAID"
        : bookingPaymentStatus === "Partial" || (bookingDone && paidAmount > 0)
        ? "PARTIAL"
        : bookingDone
        ? "PENDING"
        : "NOT STARTED"
    }
  </span>
</div>
                {pickupOtp ? <Summary label="Pickup OTP" value={pickupOtp} strong /> : null}
                {rideEndOtp ? <Summary label="Ride end OTP" value={rideEndOtp} strong /> : null}
              </div>

              {bookingId && (
  <div
className="
mt-8
rounded-[28px]
border
border-[#18B368]/10
bg-gradient-to-br
from-[#F6FFF9]
to-white
p-6
"
>

    <p className="text-xs uppercase tracking-wide text-green-600">
      Booking Reference
    </p>

    <p className="mt-2 text-lg font-black text-green-700">
      {bookingId}
    </p>

  </div>
)}
            </div>

            {displayHub && (
              <div
className="
rounded-[32px]
border
border-[#18B368]/10
bg-gradient-to-br
from-[#F6FFF9]
to-white
p-6
shadow-sm
"
>
                <div className="flex items-start gap-4">
                  <MapPin
size={26}
className="mt-1 text-[#18B368]"
/>
                  <div>
                    <h3 className="font-black text-[#0A1134]">{displayHub.hubName || hubLabel}</h3>
                    <p className="mt-1 text-sm leading-6 text-gray-600 break-words">
                      {displayHub.hubLocation || displayHub.hubName || hubLabel}
                    </p>
                    {displayHub.city ? (
                      <p className="mt-1 text-sm text-gray-500">{displayHub.city}</p>
                    ) : null}

{displayHub.latitude && displayHub.longitude ? (
  <a
    href={`https://www.google.com/maps/search/?api=1&query=${displayHub.latitude},${displayHub.longitude}`}
    target="_blank"
    rel="noopener noreferrer"
    className="mt-5 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#16A34A] to-[#18B368] px-6 py-3 text-sm font-bold text-white transition-all duration-300 hover:-translate-y-1 print:hidden"
  >
    Open in Google Maps
  </a>
) : hubMapsQuery ? (
  <a
    href={`https://www.google.com/maps/search/?api=1&query=${hubMapsQuery}`}
    target="_blank"
    rel="noopener noreferrer"
    className="mt-5 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#16A34A] to-[#18B368] px-6 py-3 text-sm font-bold text-white transition-all duration-300 hover:-translate-y-1 print:hidden"
  >
    Open in Google Maps
  </a>
) : null}
                  </div>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
      <style>{`
        @media print {
          header, nav, footer, .print\\:hidden { display: none !important; }
          body { background: white !important; }
          #booking-print-summary {
            position: static !important;
            width: 100% !important;
            box-shadow: none !important;
          }
        }
      `}</style>
    </section>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>

      <label
        className="
mb-3
block
text-[13px]
font-semibold
uppercase
tracking-[0.12em]
text-slate-500
"
      >
        {label}
      </label>

      {children}

    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (

<div
className="
rounded-[30px]
border
border-dashed
border-[#18B368]/20
bg-gradient-to-br
from-[#F6FFF9]
to-white
p-12
text-center
"
>

<div className="mb-5 text-6xl">

🛵

</div>

<h3 className="text-2xl font-black text-[#0F172A]">

No Scooters Found

</h3>

<p className="mt-4 leading-7 text-slate-500">

{text}

</p>

</div>

  );
}

function StepButtons({    
  onBack,
  onNext,
  nextText,
}: {
  onBack: () => void;
  onNext: () => void;
  nextText: string;
}) {
  return (
    <div className="mt-6 flex flex-col gap-3 sm:flex-row">
      <button
        type="button"
        onClick={onBack}
        className="
flex-1
h-16
rounded-2xl
border
border-slate-300
bg-white
font-bold
text-slate-700
transition-all
duration-300
hover:border-[#18B368]
hover:text-[#18B368]
hover:-translate-y-1
"
      >
        <ArrowLeft size={17} className="mr-2 inline" /> Back one step
      </button>
      <button
        type="button"
        onClick={onNext}
        className="
flex-1
h-16
rounded-2xl
bg-gradient-to-r
from-[#16A34A]
via-[#22C55E]
to-[#18B368]
font-bold
tracking-wide
text-white
shadow-[0_18px_45px_rgba(24,179,104,.30)]
transition-all
duration-300
hover:-translate-y-1
hover:shadow-[0_25px_55px_rgba(24,179,104,.40)]
"
      >
        {nextText}
      </button>
    </div>
  );
}

function AmountBox({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "green" | "amber";
}) {
  const classes = tone === "green" ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700";

  return (
    <div
className={`
rounded-[28px]
p-6
shadow-sm
border
${classes}
`}
>
      <p
className="
text-xs
uppercase
tracking-[0.12em]
font-bold
"
>{label}</p>
      <p
className="
mt-2
text-3xl
font-black
tracking-[-0.02em]
"
>{value}</p>
    </div>
  );
}

function Summary({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
className="
booking-summary-row
flex
items-start
justify-between
gap-4
border-b
border-slate-100
py-3
"
>
      <span
className="
shrink-0
max-w-[42%]
text-[12px]
font-semibold
uppercase
tracking-[0.06em]
text-slate-500
"
>{label}</span>
      <span
className={
strong
? "text-right text-base font-black text-[#16A34A] break-words"
: "text-right font-semibold text-[#0F172A] break-words"
}
>
        {value}
      </span>
    </div>
  );
}
