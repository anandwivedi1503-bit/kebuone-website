import { signOut } from "firebase/auth";

import { firebaseAuth } from "@/lib/firebase";
import { isUnpaidPrePaymentReserve } from "@/lib/unpaidPrePaymentReserve";
import { normalizeRiderRentalMode } from "@/lib/riderRentalPlan";

export const RIDER_SESSION_EVENT = "kebu-rider-session";
export const RIDER_ACCOUNT_OPEN_EVENT = "kebu-open-rider-account";

const PLAN_READY_KEY = "kebu_rider_plan_ready";
const CHOSEN_PLAN_KEY = "kebu_rider_chosen_plan";
const BOOKING_LOCK_KEY = "kebu_rider_booking_lock";
const RIDE_OPTIONS_VIEW_KEY = "kebu_ride_options_view";
const RENTAL_DRAFT_KEY = "kebu_rider_rental_draft";
const RTO_DRAFT_KEY = "kebu_rider_rto_draft";
const REGISTRATION_DRAFT_KEY = "kebu_rider_registration_draft";
const COMPLETED_DISMISSED_AT_KEY = "kebu_completed_dismissed_at";
/** Tab session only — Book EV must show mobile OTP until verified this visit. */
const BOOK_EV_OTP_SESSION_KEY = "kebu_book_ev_otp_session";

export type RiderChosenPlan = "rental" | "rto";
export type RideOptionsView = "otp" | "pending" | "plans" | "register";
export type RentalModeDraft = "Hourly" | "Daily" | "Weekly" | "Monthly";

export type RentalWizardDraft = {
  step: 1 | 2 | 3 | 4;
  city: string;
  hub: string;
  selectedBike: string;
  rentalMode: RentalModeDraft;
  rentalPlanId?: string;
  rentalHours?: number;
  rentalUnits?: number;
  rentalPaymentMode?: string;
  bikeSearch: string;
  referenceBy: string;
};

export type RegistrationDraft = {
  step: 1 | 2 | 3 | 4 | 5 | 6;
  fullName: string;
  phone: string;
  email: string;
  comingThrough: string;
  pickupCityAck?: "LUCKNOW" | "OTHER" | "";
  savedAt: number;
};

export type RtoWizardDraft = {
  step: 1 | 2 | 3 | 4;
  city: string;
  hub: string;
  selectedBike: string;
  occupation: string;
  guardianName: string;
  nomineeName: string;
  nomineeRelation: string;
  emergencyPhone: string;
  address: string;
  agreed: boolean;
  riderEmail: string;
  securityDeposit?: number;
};

function emitRiderSession() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(RIDER_SESSION_EVENT));
}

function storageGet(store: Storage, key: string) {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(store: Storage, key: string, value: string) {
  try {
    store.setItem(key, value);
  } catch {
    // Private mode / quota — never crash the site.
  }
}

function storageRemove(store: Storage, key: string) {
  try {
    store.removeItem(key);
  } catch {
    // ignore
  }
}

function readKey(key: string) {
  if (typeof window === "undefined") return null;
  const local = storageGet(window.localStorage, key);
  if (local) return local;
  const session = storageGet(window.sessionStorage, key);
  if (session) {
    storageSet(window.localStorage, key, session);
    return session;
  }
  return null;
}

function writeKey(key: string, value: string, emit = true) {
  if (typeof window === "undefined") return;
  storageSet(window.localStorage, key, value);
  storageSet(window.sessionStorage, key, value);
  if (emit) emitRiderSession();
}

function removeKey(key: string) {
  if (typeof window === "undefined") return;
  storageRemove(window.localStorage, key);
  storageRemove(window.sessionStorage, key);
}

export function hasRiderPlanReady() {
  return readKey(PLAN_READY_KEY) === "1";
}

export function markBookEvOtpSession() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(BOOK_EV_OTP_SESSION_KEY, "1");
  } catch {
    // Private mode — OTP step may repeat; still safe.
  }
}

export function hasBookEvOtpSession() {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(BOOK_EV_OTP_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function clearBookEvOtpSession() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(BOOK_EV_OTP_SESSION_KEY);
  } catch {
    // ignore
  }
}

export function markRiderPlanReady() {
  writeKey(PLAN_READY_KEY, "1");
}

export function clearRiderPlanReady() {
  removeKey(PLAN_READY_KEY);
  emitRiderSession();
}

export function getChosenPlan(): RiderChosenPlan | "" {
  const value = readKey(CHOSEN_PLAN_KEY);
  return value === "rental" || value === "rto" ? value : "";
}

export function setChosenPlan(plan: RiderChosenPlan) {
  writeKey(CHOSEN_PLAN_KEY, plan);
}

export function clearChosenPlan() {
  removeKey(CHOSEN_PLAN_KEY);
  emitRiderSession();
}

export function hasRiderBookingLock() {
  return readKey(BOOKING_LOCK_KEY) === "1";
}

export function markRiderBookingLock() {
  writeKey(BOOKING_LOCK_KEY, "1");
}

export function clearRiderBookingLock() {
  removeKey(BOOKING_LOCK_KEY);
  emitRiderSession();
}

type RideBookingLike = {
  _id?: unknown;
  bookingId?: unknown;
  vehicleId?: unknown;
  rideStatus?: unknown;
  paymentStatus?: unknown;
};

export function isOpenRideBooking<T extends RideBookingLike>(
  booking?: T | null
): booking is T {
  if (!booking?._id || !String(booking.bookingId || "").trim()) return false;
  if (!String(booking.vehicleId || "").trim()) return false;
  const ride = String(booking.rideStatus || "");
  if (ride === "Cancelled" || ride === "Completed") return false;
  const liveRide = [
    "Booked",
    "Reserved",
    "Payment Pending",
    "Ready For Pickup",
    "In Ride",
  ].includes(ride);
  const livePay = ["Pending", "Partial"].includes(String(booking.paymentStatus || ""));
  return liveRide || livePay;
}

/** Unpaid reserve should not reopen the payment screen when the rider taps Normal booking. */
export function shouldAutoResumeOpenBooking<T extends RideBookingLike>(
  booking?: T | null
): booking is T {
  if (!isOpenRideBooking(booking)) return false;
  return !isUnpaidPrePaymentReserve(booking);
}

export function getRideOptionsView(): RideOptionsView | "" {
  const value = readKey(RIDE_OPTIONS_VIEW_KEY);
  if (value === "otp" || value === "pending" || value === "plans" || value === "register") {
    return value;
  }
  return "";
}

export function setRideOptionsView(view: RideOptionsView) {
  writeKey(RIDE_OPTIONS_VIEW_KEY, view);
}

export function riderResumeHref() {
  const plan = getChosenPlan();
  if (hasRiderBookingLock() && plan === "rto") return "/rent-to-own";
  if (hasRiderBookingLock() && plan === "rental") return "/book-bike?flow=rental";
  return "/ride-options";
}

export function dismissCompletedRides() {
  writeKey(COMPLETED_DISMISSED_AT_KEY, String(Date.now()));
}

export function shouldPresentCompletedRide(completedAt?: unknown) {
  const at = new Date(String(completedAt || "")).getTime();
  if (!Number.isFinite(at) || at <= 0) return false;
  const dismissed = Number(readKey(COMPLETED_DISMISSED_AT_KEY) || 0);
  return at > dismissed;
}

/** After a finished ride, OTP must show plan choice — not a leftover payment screen. */
export function resetRiderBookingChoice() {
  dismissCompletedRides();
  clearChosenPlan();
  clearRiderBookingLock();
  clearRentalDraft();
  clearRtoDraft();
}

export function loadRegistrationDraft(): RegistrationDraft | null {
  const draft = readJson<RegistrationDraft>(REGISTRATION_DRAFT_KEY);
  if (!draft || ![1, 2, 3, 4, 5, 6].includes(Number(draft.step))) return null;
  const age = Date.now() - Number(draft.savedAt || 0);
  if (!Number.isFinite(age) || age > 10 * 60 * 1000) {
    clearRegistrationDraft();
    return null;
  }
  return draft;
}

export function saveRegistrationDraft(draft: RegistrationDraft) {
  writeKey(REGISTRATION_DRAFT_KEY, JSON.stringify(draft), false);
}

export function clearRegistrationDraft() {
  removeKey(REGISTRATION_DRAFT_KEY);
}

export function isRiderLoggedIn() {
  if (typeof window === "undefined") return false;
  if (!hasRiderPlanReady()) return false;
  const profile = getRiderProfile();
  if (!profile.phone && !profile.riderId) return false;
  if (firebaseAuth && !firebaseAuth.currentUser) return false;
  return true;
}

export function getRiderProfile() {
  if (typeof window === "undefined") {
    return { riderId: "", phone: "", name: "" };
  }
  return {
    riderId:
      storageGet(window.localStorage, "kebu_rider_id") ||
      storageGet(window.sessionStorage, "kebu_rider_id") ||
      "",
    phone:
      storageGet(window.localStorage, "kebu_rider_phone") ||
      storageGet(window.sessionStorage, "kebu_rider_phone") ||
      "",
    name:
      storageGet(window.localStorage, "kebu_rider_name") ||
      storageGet(window.sessionStorage, "kebu_rider_name") ||
      "",
  };
}

export function rememberRiderProfile(profile: {
  riderId?: string;
  phone?: string;
  name?: string;
}) {
  if (typeof window === "undefined") return;
  if (profile.riderId) {
    storageSet(window.localStorage, "kebu_rider_id", profile.riderId);
    storageSet(window.sessionStorage, "kebu_rider_id", profile.riderId);
  }
  if (profile.phone) {
    storageSet(window.localStorage, "kebu_rider_phone", profile.phone);
    storageSet(window.sessionStorage, "kebu_rider_phone", profile.phone);
  }
  if (profile.name) {
    storageSet(window.localStorage, "kebu_rider_name", profile.name);
    storageSet(window.sessionStorage, "kebu_rider_name", profile.name);
  }
  emitRiderSession();
}

export function openRiderAccountMenu() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(RIDER_ACCOUNT_OPEN_EVENT));
}

function readJson<T>(key: string): T | null {
  try {
    const raw = readKey(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function loadRentalDraft(): RentalWizardDraft | null {
  const draft = readJson<RentalWizardDraft>(RENTAL_DRAFT_KEY);
  if (!draft || ![1, 2, 3].includes(Number(draft.step))) {
    if (draft && Number(draft.step) === 4) removeKey(RENTAL_DRAFT_KEY);
    return null;
  }
  return { ...draft, rentalMode: normalizeRiderRentalMode(draft.rentalMode) };
}

export function saveRentalDraft(draft: RentalWizardDraft) {
  if (draft.step === 4) return;
  writeKey(RENTAL_DRAFT_KEY, JSON.stringify(draft), false);
}

export function clearRentalDraft() {
  removeKey(RENTAL_DRAFT_KEY);
  emitRiderSession();
}

export function loadRtoDraft(): RtoWizardDraft | null {
  const draft = readJson<RtoWizardDraft>(RTO_DRAFT_KEY);
  if (!draft || ![1, 2, 3].includes(Number(draft.step))) {
    if (draft && Number(draft.step) === 4) removeKey(RTO_DRAFT_KEY);
    return null;
  }
  return draft;
}

export function saveRtoDraft(draft: RtoWizardDraft) {
  if (draft.step === 4) return;
  writeKey(RTO_DRAFT_KEY, JSON.stringify(draft), false);
}

export function clearRtoDraft() {
  removeKey(RTO_DRAFT_KEY);
  emitRiderSession();
}

export function syncPlanFromActiveBooking(rentalMode?: string) {
  if (String(rentalMode || "") === "Rent To Own") {
    setChosenPlan("rto");
  } else if (rentalMode) {
    setChosenPlan("rental");
  }
  markRiderBookingLock();
  markRiderPlanReady();
}

export function clearRiderClientSession() {
  if (typeof window === "undefined") return;

  removeKey(PLAN_READY_KEY);
  removeKey(BOOKING_LOCK_KEY);
  removeKey(RIDE_OPTIONS_VIEW_KEY);
  emitRiderSession();
}

export function leaveToWebsite() {
  if (typeof window === "undefined") return;
  window.location.href = "/";
}

export async function logoutRider() {
  if (typeof window === "undefined") return;

  clearBookEvOtpSession();
  removeKey(PLAN_READY_KEY);
  removeKey(BOOKING_LOCK_KEY);
  removeKey(CHOSEN_PLAN_KEY);
  removeKey(RIDE_OPTIONS_VIEW_KEY);
  removeKey(RENTAL_DRAFT_KEY);
  removeKey(RTO_DRAFT_KEY);
  removeKey(COMPLETED_DISMISSED_AT_KEY);
  emitRiderSession();

  try {
    if (firebaseAuth) await signOut(firebaseAuth);
  } catch {
    // Still send the rider home even if Firebase sign-out fails.
  }

  window.location.href = "/";
}
