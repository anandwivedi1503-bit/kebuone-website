"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { startOpsPoll } from "@/lib/opsPoll";
import { canManageStaffAttendance, canManageStaffOperations, canViewAllStaffAttendance, canViewAllStaffReports, isSalesStaff } from "@/lib/staffOpsAccess";
import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import DashboardCard from "../DashboardUI/DashboardCard";

type Session = {
  role: "super" | "staff";
  username: string;
  displayName?: string;
  department?: string;
  phone?: string;
  jobTitle?: string;
};
type Lead = {
  _id: string; leadId: string; workerName: string; phone: string; platform: string;
  vehicleType: string; interested: string; budgetPreference?: string; workerLocation?: string; area?: string;
  followUpAt?: string | null; remarks?: string; status: string; createdBy: string; createdByName?: string; createdAt: string;
};
type Shift = {
  _id: string; username: string; displayName?: string; startedAt: string; endedAt?: string | null; active: boolean;
  department?: string; shiftDate?: string; workMode?: "OFFICE" | "WORK_FROM_HOME" | "SALES_FIELD";
  attendanceType?: "FULL_DAY" | "HALF_DAY" | "SHORT_LEAVE"; attendanceNote?: string;
  attendanceLocationSharingEnabled?: boolean;
  locationTrackingEnabled?: boolean; startLocation?: { latitude?: number | null; longitude?: number | null };
  endLocation?: { latitude?: number | null; longitude?: number | null };
  startLocationStatus?: string; endLocationStatus?: string;
};
type Report = {
  _id: string; username: string; displayName?: string; reportType: string; periodStart: string; periodEnd: string;
  department?: string; hasAttachment?: boolean; attachmentFileName?: string; hasLeadsPdf?: boolean; leadsPdfFileName?: string; isSalesReport?: boolean;
  summary: string; accomplishments?: string; blockers?: string; submittedAt: string; reviewStatus?: string; reviewNote?: string;
  managerEmailStatus?: string; managerEmailIssue?: string; canForward?: boolean; canReview?: boolean; gigWorkerLeadCount?: number;
};
type ReportEmailSetup = {
  provider: "Resend"; apiKeyConfigured: boolean; fromEmailConfigured: boolean; ready: boolean; missingSettings: string[];
};
type SalesMember = { _id: string; username: string; displayName: string; phone?: string; email?: string; workArea: string; reportingManagerEmail?: string; reportCcEmails?: string[]; isActive: boolean };
type StaffMessage = { _id: string; fromUsername: string; fromDisplayName?: string; toUsername: string; text?: string; audioUrl?: string; readAt?: string | null; createdAt: string };
type Location = {
  username: string; displayName: string; phone: string; department: string;
  latitude: number; longitude: number; accuracyMeters?: number | null; updatedAt: string; shiftStartedAt?: string | null;
};
type LeadForm = {
  workerName: string; phone: string; platform: string; vehicleType: string; interested: string;
  workerLocation: string; budgetPreference: string; remarks: string;
};

const emptyLead: LeadForm = {
  workerName: "", phone: "", platform: "", vehicleType: "EV Scooter", interested: "Yes",
  workerLocation: "", budgetPreference: "", remarks: "",
};

type SpeechRecognitionResultLike = ArrayLike<{ transcript?: string }>;
type SpeechRecognitionEventLike = { results: ArrayLike<SpeechRecognitionResultLike> };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

function VoiceInputButton({ label, language, onTranscript }: { label: string; language: string; onTranscript: (transcript: string) => boolean | void }) {
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => () => recognition.current?.stop(), []);

  const toggleListening = () => {
    if (recognition.current) {
      recognition.current.stop();
      recognition.current = null;
      setListening(false);
      return;
    }
    const browserWindow = window as SpeechRecognitionWindow;
    const Recognition = browserWindow.SpeechRecognition || browserWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setStatus("Voice input is not supported in this browser.");
      return;
    }
    try {
      const instance = new Recognition();
      recognition.current = instance;
      instance.lang = language;
      instance.interimResults = false;
      instance.maxAlternatives = 1;
      instance.onresult = (event) => {
        const transcript = String(event.results[0]?.[0]?.transcript || "").trim();
        if (transcript) {
          const accepted = onTranscript(transcript);
          setStatus(accepted === false ? "That did not match an available choice. Select it or try again." : "Voice entered. Check it before saving.");
        } else {
          setStatus("No speech was recognized. Try again or type it.");
        }
      };
      instance.onerror = () => setStatus("Microphone unavailable. Allow access or type this field.");
      instance.onend = () => {
        if (recognition.current === instance) recognition.current = null;
        setListening(false);
      };
      instance.start();
      setListening(true);
      setStatus("Listening…");
    } catch {
      recognition.current = null;
      setListening(false);
      setStatus("Could not start the microphone. Allow access or type this field.");
    }
  };

  return <span className="flex shrink-0 flex-col items-center gap-0.5">
    <button type="button" aria-label={`${listening ? "Stop" : "Speak"} ${label}`} title={`${listening ? "Stop" : "Speak"} ${label}`} onClick={toggleListening} className={`h-11 rounded-xl border px-3 text-sm font-semibold ${listening ? "border-red-200 bg-red-50 text-red-700" : "border-slate-200 bg-white text-slate-700"}`}>
      <span aria-hidden="true">🎙</span> {listening ? "Stop" : "Speak"}
    </button>
    {status ? <span aria-live="polite" className="max-w-32 text-center text-[10px] leading-tight text-slate-500">{status}</span> : null}
  </span>;
}
const jsonHeaders = { "Content-Type": "application/json" };
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
function defaultReportPeriod(type: string, today = indiaToday()) {
  const [year, month, day] = today.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (type === "WEEKLY") {
    const mondayOffset = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - mondayOffset);
    const start = date.toISOString().slice(0, 10);
    date.setUTCDate(date.getUTCDate() + 6);
    return { start, end: date.toISOString().slice(0, 10) };
  }
  if (type === "MONTHLY") {
    return { start: `${today.slice(0, 7)}-01`, end: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) };
  }
  return { start: today, end: today };
}
const isoIndiaDate = (value: string) => new Date(`${value}T00:00:00+05:30`).toISOString();
const prettyDate = (value?: string | null) => value ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "—";
function spokenPhone(value: string) {
  const directDigits = value.match(/\d/g)?.join("") || "";
  if (directDigits.length >= 10) return directDigits.slice(-10);
  const words: Record<string, string> = {
    zero: "0", oh: "0", one: "1", won: "1", two: "2", too: "2", to: "2", three: "3", four: "4", for: "4", five: "5", six: "6", seven: "7", eight: "8", ate: "8", nine: "9",
    शून्य: "0", एक: "1", दो: "2", तीन: "3", चार: "4", पांच: "5", पाँच: "5", छह: "6", छः: "6", सात: "7", आठ: "8", नौ: "9",
  };
  const dictated = value.toLowerCase().match(/[\u0900-\u097f]+|[a-z]+|\d+/g)?.map((word) => words[word] ?? (/^\d+$/.test(word) ? word : "")).join("") || "";
  return dictated.length >= 10 ? dictated.slice(-10) : value.slice(0, 14);
}
function spokenInterest(value: string) {
  const response = value.toLowerCase();
  if (/\b(no|not interested)\b|नहीं|नही/.test(response)) return "No";
  if (/\b(yes|interested)\b|हाँ|हां|रुचि|दिलचस्पी/.test(response)) return "Yes";
  return "";
}
function spokenBudgetPlan(value: string) {
  const response = value.toLowerCase();
  const englishChoice = ["Hourly", "Daily", "Weekly", "Monthly"].find((item) => response.includes(item.toLowerCase()));
  if (englishChoice) return englishChoice;
  if (/घंटा|घंटे|प्रति घंटा|घंटेवार/.test(response)) return "Hourly";
  if (/दैनिक|प्रतिदिन|रोज़|रोज/.test(response)) return "Daily";
  if (/साप्ताहिक|सप्ताह|हफ्ता|हफ़्ता/.test(response)) return "Weekly";
  if (/मासिक|महीना|महीने/.test(response)) return "Monthly";
  return "";
}
function reportEmailIssueLabel(issue?: string) {
  switch (issue) {
    case "MISSING_MANAGER_EMAIL": return "Reporting manager email is missing. Add it in Team Access or Sales team settings.";
    case "INVALID_MANAGER_EMAIL": return "Reporting manager email is invalid. Correct it in Team Access or Sales team settings.";
    case "MISSING_API_KEY": return "Resend API key is not configured on the app server.";
    case "MISSING_FROM_EMAIL": return "Verified sender mailbox is not configured on the app server.";
    case "INVALID_FROM_EMAIL": return "Sender must be a valid mailbox on a Resend-verified domain.";
    case "PROVIDER_REJECTED": return "Resend rejected the message. Helpdesk should check the server mail log and verify the key and sender domain.";
    case "PROVIDER_UNAVAILABLE": return "Resend could not be reached. Try again when the connection recovers.";
    case "ATTACHMENT_READ_FAILED": return "The saved report PDF could not be read. Re-upload the PDF and resubmit.";
    default: return "Email was not confirmed. Helpdesk can check setup and retry the saved report.";
  }
}

async function readJson(url: string) {
  const response = await fetch(url, { cache: "no-store", credentials: "include" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.message || "Could not load staff operations.");
  return data;
}

export default function StaffOperationsDashboard({ session }: { session: Session | null }) {
  const isAdmin = session?.role === "super";
  const isSales = isSalesStaff(session);
  const canManageOps = canManageStaffOperations(session);
  const canManageAttendance = canManageStaffAttendance(session);
  const canExportStaffReports = canManageOps || canViewAllStaffReports(session);
  const canManageLeads = canManageOps || isSales;
  const canAccessMessages = canManageOps || isSales;
  const [tab, setTab] = useState<"leads" | "attendance" | "reports" | "locations" | "sales-team" | "messages">(canManageLeads ? "leads" : "attendance");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [activeShift, setActiveShift] = useState<Shift | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [reportEmailSetup, setReportEmailSetup] = useState<ReportEmailSetup | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [salesTeam, setSalesTeam] = useState<SalesMember[]>([]);
  const [staffMessages, setStaffMessages] = useState<StaffMessage[]>([]);
  const [workArea, setWorkArea] = useState("");
  const [salesDraft, setSalesDraft] = useState({ username: "", password: "", displayName: "", phone: "", email: "", workArea: "", reportingManagerEmail: "", reportCcEmails: "" });
  const [messageDraft, setMessageDraft] = useState({ toUsername: "", text: "" });
  const [voicePublicId, setVoicePublicId] = useState("");
  const [voicePreviewUrl, setVoicePreviewUrl] = useState("");
  const [recording, setRecording] = useState(false);
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const [search, setSearch] = useState("");
  const [leadPage, setLeadPage] = useState(1);
  const [leadHasMore, setLeadHasMore] = useState(false);
  const [shiftPage, setShiftPage] = useState(1);
  const [shiftHasMore, setShiftHasMore] = useState(false);
  const [reportPage, setReportPage] = useState(1);
  const [reportHasMore, setReportHasMore] = useState(false);
  const [form, setForm] = useState<LeadForm>(emptyLead);
  const [voiceLanguage, setVoiceLanguage] = useState("en-IN");
  const [reportType, setReportType] = useState(() => isSales ? "DAILY" : "WEEKLY");
  const [periodStart, setPeriodStart] = useState(() => defaultReportPeriod(isSales ? "DAILY" : "WEEKLY").start);
  const [periodEnd, setPeriodEnd] = useState(() => defaultReportPeriod(isSales ? "DAILY" : "WEEKLY").end);
  const [periodLeadCount, setPeriodLeadCount] = useState<number | null>(null);
  const [periodCountLoading, setPeriodCountLoading] = useState(false);
  const [leadCountRevision, setLeadCountRevision] = useState(0);
  const [summary, setSummary] = useState("");
  const [accomplishments, setAccomplishments] = useState("");
  const [blockers, setBlockers] = useState("");
  const [editingReportId, setEditingReportId] = useState<string | null>(null);
  const [workMode, setWorkMode] = useState<"OFFICE" | "WORK_FROM_HOME">("OFFICE");
  const [shareAttendanceLocation, setShareAttendanceLocation] = useState(false);
  const [attendanceType, setAttendanceType] = useState<"FULL_DAY" | "HALF_DAY" | "SHORT_LEAVE">("FULL_DAY");
  const [attendanceNote, setAttendanceNote] = useState("");
  const [reportPdf, setReportPdf] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [mapKey, setMapKey] = useState("");
  const [mapError, setMapError] = useState("");
  const mapElement = useRef<HTMLDivElement | null>(null);
  const reportPdfInput = useRef<HTMLInputElement | null>(null);
  const mapInstance = useRef<any>(null);
  const markerInstances = useRef<any[]>([]);
  const watchId = useRef<number | null>(null);
  const lastLocationSentAt = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      const [leadData, shiftData, reportData, profileData] = await Promise.all([
        canManageLeads
          ? readJson(`/api/staff-ops/leads?page=${leadPage}&limit=25${search ? `&q=${encodeURIComponent(search)}` : ""}`)
          : Promise.resolve({ data: [], pagination: { hasMore: false } }),
        readJson(`/api/staff-ops/attendance?page=${shiftPage}&limit=25`),
        readJson(`/api/staff-ops/reports?page=${reportPage}&limit=25`),
        readJson("/api/staff-ops/profile"),
      ]);
      setLeads(leadData.data || []);
      setLeadHasMore(Boolean(leadData.pagination?.hasMore));
      setShifts(shiftData.data || []);
      setShiftHasMore(Boolean(shiftData.pagination?.hasMore));
      setActiveShift(shiftData.activeShift || null);
      if (shiftData.activeShift) {
        setWorkMode(shiftData.activeShift.workMode === "WORK_FROM_HOME" ? "WORK_FROM_HOME" : "OFFICE");
        setShareAttendanceLocation(shiftData.activeShift.attendanceLocationSharingEnabled === true);
        setAttendanceType(shiftData.activeShift.attendanceType || "FULL_DAY");
        setAttendanceNote(shiftData.activeShift.attendanceNote || "");
      }
      setReports(reportData.data || []);
      setReportHasMore(Boolean(reportData.pagination?.hasMore));
      setWorkArea(String(profileData.data?.workArea || ""));
      if (canManageOps) {
        const [locationData, teamData, messageData, emailSetupData] = await Promise.all([
          readJson("/api/staff-ops/location"), readJson("/api/staff-ops/sales-team"), readJson("/api/staff-ops/messages"), readJson("/api/staff-ops/email-status"),
        ]);
        setLocations(locationData.data || []);
        setSalesTeam(teamData.data || []);
        setStaffMessages(messageData.data || []);
        setReportEmailSetup(emailSetupData.data || null);
      } else if (canAccessMessages) {
        const messageData = await readJson("/api/staff-ops/messages");
        setStaffMessages(messageData.data || []);
      } else {
        setStaffMessages([]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not refresh staff operations.");
    }
  }, [session, leadPage, search, shiftPage, reportPage, isAdmin, canManageOps, canManageLeads, canAccessMessages]);

  useEffect(() => {
    void load();
    return startOpsPoll(load, 30_000);
  }, [load]);

  useEffect(() => {
    if (!isSales || !periodStart || !periodEnd || periodEnd < periodStart) {
      setPeriodLeadCount(null);
      setPeriodCountLoading(false);
      return;
    }
    const controller = new AbortController();
    setPeriodCountLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/staff-ops/leads?summary=period&from=${encodeURIComponent(periodStart)}&to=${encodeURIComponent(periodEnd)}`, {
          cache: "no-store", credentials: "include", signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.success) throw new Error(data.message || "Could not count period leads.");
        setPeriodLeadCount(Number(data.data?.count) || 0);
      } catch {
        if (!controller.signal.aborted) setPeriodLeadCount(null);
      } finally {
        if (!controller.signal.aborted) setPeriodCountLoading(false);
      }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [isSales, periodStart, periodEnd, leadCountRevision]);

  useEffect(() => {
    if (!canManageOps) return;
    let cancelled = false;
    const fetchKey = async () => {
      try {
        const data = await readJson("/api/admin/maps-config");
        if (!cancelled && data.apiKey) setMapKey(String(data.apiKey));
        else if (!cancelled) setMapError("Google Maps is not configured for this site.");
      } catch {
        if (!cancelled) setMapError("Google Maps is not configured for this site.");
      }
    };
    void fetchKey();
    return () => { cancelled = true; };
  }, [canManageOps]);

  useEffect(() => {
    if (!mapKey || !canManageOps || !mapElement.current) return;
    let cancelled = false;
    const render = async () => {
      if (!window.google?.maps) {
        const existing = document.querySelector<HTMLScriptElement>('script[src*="maps.googleapis.com/maps/api/js"]');
        if (existing) {
          await new Promise<void>((resolve) => {
            existing.addEventListener("load", () => resolve(), { once: true });
            existing.addEventListener("error", () => resolve(), { once: true });
          });
        } else {
          await new Promise<void>((resolve) => {
            const script = document.createElement("script");
            script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(mapKey)}`;
            script.async = true;
            script.onload = () => resolve();
            script.onerror = () => resolve();
            document.head.appendChild(script);
          });
        }
      }
      if (cancelled || !mapElement.current || !window.google?.maps) {
        if (!cancelled) setMapError("Google Maps could not be loaded.");
        return;
      }
      setMapError("");
      if (!mapInstance.current) {
        mapInstance.current = new window.google.maps.Map(mapElement.current, {
          center: { lat: 26.8467, lng: 80.9462 }, zoom: 12, mapTypeControl: false, streetViewControl: false,
        });
      }
      markerInstances.current.forEach((marker) => marker.setMap(null));
      markerInstances.current = [];
      const bounds = new window.google.maps.LatLngBounds();
      locations.forEach((location) => {
        const position = { lat: Number(location.latitude), lng: Number(location.longitude) };
        if (!Number.isFinite(position.lat) || !Number.isFinite(position.lng)) return;
        const marker = new window.google.maps.Marker({ map: mapInstance.current, position, title: location.displayName });
        const card = document.createElement("div");
        card.style.cssText = "font:14px Arial,sans-serif;min-width:180px;padding:4px";
        const name = document.createElement("strong"); name.textContent = location.displayName || location.username;
        const dept = document.createElement("div"); dept.textContent = [location.department, location.phone].filter(Boolean).join(" · ");
        const time = document.createElement("div"); time.textContent = `Updated ${prettyDate(location.updatedAt)}`;
        const accuracy = document.createElement("div"); accuracy.textContent = `GPS accuracy ${location.accuracyMeters ? `${Math.round(location.accuracyMeters)} m` : "unknown"}`;
        card.append(name, dept, time, accuracy);
        const info = new window.google.maps.InfoWindow({ content: card });
        marker.addListener("click", () => info.open({ map: mapInstance.current, anchor: marker }));
        markerInstances.current.push(marker);
        bounds.extend(position);
      });
      if (locations.length > 1) mapInstance.current.fitBounds(bounds);
      else if (locations.length === 1) { mapInstance.current.setCenter(bounds.getCenter()); mapInstance.current.setZoom(15); }
    };
    void render();
    return () => { cancelled = true; };
  }, [mapKey, canManageOps, locations]);

  const sendPosition = useCallback(async (position: GeolocationPosition, force = false) => {
    const now = Date.now();
    if (!force && now - lastLocationSentAt.current < 60_000) return true;
    lastLocationSentAt.current = now;
    try {
      const response = await fetch("/api/staff-ops/location", {
        method: "POST", credentials: "include", headers: jsonHeaders,
        body: JSON.stringify({ latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: position.coords.accuracy }),
      });
      return response.ok;
    } catch { return false; }
  }, []);

  useEffect(() => {
    if (!activeShift?.active || !activeShift.locationTrackingEnabled || !navigator.geolocation) return;
    let disposed = false;
    const onPosition = (position: GeolocationPosition) => {
      void sendPosition(position);
    };
    watchId.current = navigator.geolocation.watchPosition(
      onPosition,
      () => setError("Location permission or GPS is unavailable. Keep this page open and check device location settings."),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 }
    );
    const refreshPosition = () => {
      if (disposed || document.visibilityState !== "visible") return;
      navigator.geolocation.getCurrentPosition(onPosition, () => undefined, { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 });
    };
    const refreshTimer = window.setInterval(refreshPosition, 60_000);
    document.addEventListener("visibilitychange", refreshPosition);
    return () => {
      disposed = true;
      window.clearInterval(refreshTimer);
      document.removeEventListener("visibilitychange", refreshPosition);
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    };
  }, [activeShift?._id, activeShift?.active, activeShift?.locationTrackingEnabled, sendPosition]);

  const getPosition = () => new Promise<GeolocationPosition | null>((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 });
  });

  const handleShift = async (action: "check_in" | "check_out") => {
    setBusy(true); setError(""); setMessage("");
    try {
      const selectedWorkMode = action === "check_in" ? (isSales ? "SALES_FIELD" : workMode) : (activeShift?.workMode || (isSales ? "SALES_FIELD" : "OFFICE"));
      const shouldCaptureLocation = isSales || (selectedWorkMode === "WORK_FROM_HOME" && (action === "check_in" ? shareAttendanceLocation : activeShift?.attendanceLocationSharingEnabled === true));
      const position = shouldCaptureLocation ? await getPosition() : null;
      if (action === "check_in" && isSales && !position) {
        throw new Error("Turn on phone Location and allow this website to access it, then start your shift again.");
      }
      const response = await fetch("/api/staff-ops/attendance", {
        method: "POST", credentials: "include", headers: jsonHeaders,
        body: JSON.stringify({
          action,
          ...(action === "check_in" ? { workMode: selectedWorkMode, attendanceType, attendanceNote, shareAttendanceLocation } : {}),
          locationTrackingEnabled: action === "check_in" && isSales,
          ...(position ? { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMeters: position.coords.accuracy } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || "Could not update attendance.");
      if (position && isSales && action === "check_in") {
        const locationStarted = await sendPosition(position, true);
        if (!locationStarted) setError("Shift started, but the live map has not received your first GPS update yet. Keep this page open and check location permission.");
      }
      setMessage(`${action === "check_in" ? "Shift started." : "Shift ended."}${shouldCaptureLocation ? position ? " Attendance location recorded." : " Attendance saved, but location was unavailable." : ""}${action === "check_out" ? " Continuous location sharing has stopped." : ""}`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update attendance.");
    } finally { setBusy(false); }
  };

  const submitLead = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/staff-ops/leads", { method: "POST", credentials: "include", headers: jsonHeaders, body: JSON.stringify(form) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || "Could not save gig-worker details.");
      setForm(emptyLead); setLeadPage(1); setLeadCountRevision((value) => value + 1); setMessage(`Saved as ${data.data.leadId}. Add the next gig worker when ready.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save gig-worker details."); }
    finally { setBusy(false); }
  };

  const downloadFile = async (url: string, fallbackFileName: string) => {
    setError("");
    try {
      const response = await fetch(url, { cache: "no-store", credentials: "include" });
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok) {
        const data = contentType.includes("application/json") ? await response.json().catch(() => ({})) : {};
        throw new Error(data.message || `Download failed (HTTP ${response.status}). Please refresh the portal and try again.`);
      }
      if (contentType.includes("application/json")) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || "The server did not return a file. Please refresh the portal and try again.");
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error("The downloaded file was empty. Please try again.");
      const disposition = response.headers.get("content-disposition") || "";
      const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      const plainName = disposition.match(/filename="?([^";]+)"?/i)?.[1];
      let fileName = fallbackFileName;
      try { fileName = encodedName ? decodeURIComponent(encodedName) : plainName || fallbackFileName; } catch { fileName = plainName || fallbackFileName; }
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not download the file. Please try again.");
    }
  };

  const createSalesMember = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/staff-ops/sales-team", { method: "POST", credentials: "include", headers: jsonHeaders, body: JSON.stringify(salesDraft) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || "Could not add the Sales employee.");
      setSalesDraft({ username: "", password: "", displayName: "", phone: "", email: "", workArea: "", reportingManagerEmail: "", reportCcEmails: "" });
      setMessage("Sales login created. Share the initial password securely. Helpdesk can reset it if needed."); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add the Sales employee."); }
    finally { setBusy(false); }
  };

  const updateSalesMember = async (member: SalesMember, changes: Record<string, unknown>) => {
    const response = await fetch(`/api/staff-ops/sales-team/${member._id}`, { method: "PATCH", credentials: "include", headers: jsonHeaders, body: JSON.stringify(changes) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) setError(data.message || "Could not update Sales employee.");
    else { setMessage("Sales employee updated."); await load(); }
  };

  const editSalesRouting = async (member: SalesMember) => {
    const area = window.prompt("Assigned work area", member.workArea || "");
    if (area === null) return;
    const manager = window.prompt("Reporting manager email", member.reportingManagerEmail || "");
    if (manager === null) return;
    const cc = window.prompt("CC emails, separated by commas", (member.reportCcEmails || []).join(", "));
    if (cc === null) return;
    await updateSalesMember(member, { workArea: area, reportingManagerEmail: manager, reportCcEmails: cc });
  };

  const startVoiceRecording = async () => {
    if (recording) { recorderRef.current?.stop(); return; }
    setError(""); setVoicePublicId("");
    if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
    setVoicePreviewUrl("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setError("Voice recording is not supported in this browser."); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) audioChunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop()); setRecording(false); setUploadingVoice(true);
        try {
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
          if (!blob.size || blob.size > 5 * 1024 * 1024) throw new Error("Recording must be between 1 byte and 5 MB.");
          const preview = URL.createObjectURL(blob);
          const formData = new FormData(); formData.append("file", blob, "staff-voice-message.webm");
          const response = await fetch("/api/staff-ops/messages/upload", { method: "POST", credentials: "include", body: formData });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !data.success) throw new Error(data.message || "Voice upload failed.");
          setVoicePublicId(String(data.data.publicId)); setVoicePreviewUrl(preview); setMessage("Voice recording ready to send.");
        } catch (cause) { setError(cause instanceof Error ? cause.message : "Voice upload failed."); }
        finally { setUploadingVoice(false); }
      };
      recorderRef.current = recorder; recorder.start(); setRecording(true);
    } catch { setError("Microphone permission was denied or unavailable."); }
  };

  const sendStaffMessage = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/staff-ops/messages", { method: "POST", credentials: "include", headers: jsonHeaders, body: JSON.stringify({ ...messageDraft, audioPublicId: voicePublicId }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || "Could not send message.");
      setMessageDraft((current) => ({ ...current, text: "" })); setVoicePublicId(""); if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl); setVoicePreviewUrl(""); setMessage("Message delivered to the employee’s portal inbox."); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not send message."); }
    finally { setBusy(false); }
  };

  const forwardReport = async (report: Report) => {
    const response = await fetch(`/api/staff-ops/reports/${report._id}/forward`, { method: "POST", credentials: "include" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) setError(data.message || "Could not forward report.");
    else { setMessage(data.message || "Report forwarded."); await load(); }
  };

  const markMessageRead = async (item: StaffMessage) => {
    if (item.readAt) return;
    await fetch(`/api/staff-ops/messages/${item._id}`, { method: "PATCH", credentials: "include" });
    await load();
  };

  const updateLead = async (lead: Lead, changes: Record<string, unknown>) => {
    const response = await fetch(`/api/staff-ops/leads/${lead._id}`, { method: "PATCH", credentials: "include", headers: jsonHeaders, body: JSON.stringify(changes) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) setError(data.message || "Could not update lead.");
    else await load();
  };

  const submitReport = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      let body: BodyInit;
      let headers: HeadersInit | undefined;
      if (isSales) {
        body = JSON.stringify({
          summary: "",
          accomplishments: "",
          blockers,
          ...(!editingReportId ? {
            reportType,
            periodStart: isoIndiaDate(periodStart),
            periodEnd: isoIndiaDate(periodEnd),
          } : {}),
        });
        headers = jsonHeaders;
      } else {
        const payload = new FormData();
        payload.set("summary", summary);
        payload.set("accomplishments", accomplishments);
        payload.set("blockers", blockers);
        if (!editingReportId) {
          payload.set("reportType", reportType);
          payload.set("periodStart", isoIndiaDate(periodStart));
          payload.set("periodEnd", isoIndiaDate(periodEnd));
        }
        if (reportPdf) payload.set("reportPdf", reportPdf, reportPdf.name);
        body = payload;
      }
      const response = await fetch(editingReportId ? `/api/staff-ops/reports/${editingReportId}` : "/api/staff-ops/reports", {
        method: editingReportId ? "PATCH" : "POST", credentials: "include",
        ...(headers ? { headers } : {}),
        body,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || `Could not submit report (HTTP ${response.status}). Refresh Reports before retrying.`);
      setSummary(""); setAccomplishments(""); setBlockers(""); setEditingReportId(null); setReportPdf(null);
      if (reportPdfInput.current) reportPdfInput.current.value = "";
      const leadCount = Number(data.data?.gigWorkerLeadCount) || 0;
      const leadSummary = isSales ? data.data?.leadsPdfIssue
        ? ` ${leadCount} gig-worker record${leadCount === 1 ? "" : "s"} counted.`
        : ` ${leadCount} gig-worker record${leadCount === 1 ? "" : "s"} included in the PDF.` : "";
      const leadPdfStatus = data.data?.leadsPdfIssue
        ? ` ${data.data.leadsPdfIssue}`
        : " Its PDF is available in your Reports and Helpdesk portal.";
      setMessage(isSales
        ? `Leads report submitted.${leadPdfStatus}${leadSummary}${data.data?.emailStatus === "SENT" ? " It was also emailed to the configured recipients." : " Email is not configured yet; Helpdesk can download and forward the report."}`
        : data.data?.emailStatus === "SENT"
          ? "Report accepted by Resend for the reporting manager. Ask the manager to check inbox and spam."
          : `Report saved. Email was not sent. ${data.data?.emailMessage || reportEmailIssueLabel(data.data?.emailIssue)}`); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not submit report."); }
    finally { setBusy(false); }
  };

  const reviewReport = async (report: Report, reviewStatus: string) => {
    let reviewNote = "";
    if (reviewStatus === "CHANGES_REQUESTED") {
      const note = window.prompt("What should the employee correct?");
      if (note === null) return;
      reviewNote = note.trim();
      if (!reviewNote) { setError("Add a short note before requesting changes."); return; }
    }
    const response = await fetch(`/api/staff-ops/reports/${report._id}`, { method: "PATCH", credentials: "include", headers: jsonHeaders, body: JSON.stringify({ reviewStatus, reviewNote }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) setError(data.message || "Could not review report.");
    else await load();
  };

  const exportLeads = (format: "csv" | "pdf") => {
    void downloadFile(`/api/staff-ops/leads/export${format === "pdf" ? "?format=pdf" : ""}`, format === "pdf" ? "evuddy-gig-worker-leads.pdf" : "evuddy-gig-worker-leads.csv");
  };

  const changeReportType = (nextType: string) => {
    setReportType(nextType);
    const range = defaultReportPeriod(nextType);
    setPeriodStart(range.start);
    setPeriodEnd(range.end);
  };

  const updateFollowUpDate = (lead: Lead, followUpAt: string) => {
    void updateLead(lead, { followUpAt: followUpAt ? isoIndiaDate(followUpAt) : "" });
  };

  const dateInputValue = (value?: string | null) => value
    ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(value))
    : "";

  const editReport = (report: Report) => {
    setEditingReportId(report._id);
    setReportType(report.reportType);
    setPeriodStart(dateInputValue(report.periodStart));
    setPeriodEnd(dateInputValue(report.periodEnd));
    setSummary(report.summary);
    setAccomplishments(report.accomplishments || "");
    setBlockers(report.blockers || "");
    setReportPdf(null);
    if (reportPdfInput.current) reportPdfInput.current.value = "";
    setTab("reports");
  };

  const tabs: Array<readonly ["leads" | "attendance" | "reports" | "locations" | "sales-team" | "messages", string]> = [
    ...(canManageLeads ? [["leads", "Gig-worker leads"] as const] : []),
    ["attendance", "Attendance"], ["reports", "Reports"],
    ...(canManageOps ? [["locations", "Sales live map"] as const] : []),
    ...(canManageOps ? [["sales-team", "Sales team"] as const, ["messages", "Messages"] as const] : []),
    ...(!canManageOps && isSales ? [["messages", "Messages"] as const] : []),
  ];

  return (
    <PageContainer>
      <DashboardHeader
        title={canManageOps ? "Staff & Sales Operations" : isSales ? "Sales Operations" : "My EVUDDY Work"}
        subtitle={canManageOps ? "Helpdesk workspace · Sales leads, team locations, attendance, reports, and messages" : isSales ? "Your gig-worker leads, shift attendance, reports, and Helpdesk messages" : "Your attendance and employee reports"}
      />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Signed in</p><p className="mt-1 font-semibold text-[#0A1134]">{session?.displayName || session?.username || "Staff"}</p><p className="text-sm text-slate-500">{session?.department || "EVUDDY team"}</p></div>
        {canManageLeads ? <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm"><p className="text-xs uppercase tracking-wide text-slate-500">{canManageOps ? "Team leads · current page" : "My leads · current page"}</p><p className="mt-1 text-2xl font-bold text-[#0A1134]">{leads.length}</p></div> : null}
        <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Shift status</p><p className="mt-1 font-semibold text-[#0A1134]">{activeShift ? `On shift since ${prettyDate(activeShift.startedAt)}` : "Off shift"}</p></div>
        <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm"><p className="text-xs uppercase tracking-wide text-slate-500">Reports · current page</p><p className="mt-1 text-2xl font-bold text-[#0A1134]">{reports.length}</p></div>
      </div>

      {error ? <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {message ? <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p> : null}
      {canManageOps && reportEmailSetup ? <section className={`mb-4 rounded-2xl border p-4 ${reportEmailSetup.ready ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`} aria-label="Staff report email setup">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm text-[#0A1134]">Staff report email · {reportEmailSetup.ready ? "settings loaded" : "setup incomplete"}</strong><span className={`rounded-full px-3 py-1 text-xs font-semibold ${reportEmailSetup.ready ? "bg-white text-emerald-800" : "bg-white text-amber-800"}`}>{reportEmailSetup.provider}</span></div>
        {reportEmailSetup.ready
          ? <p className="mt-2 text-sm text-emerald-900">The mail key and sender reached the app server. Resend still needs to accept a real message; verify a report sender domain and submit a test report before relying on email.</p>
          : <><p className="mt-2 text-sm text-amber-900">Add these GitHub Actions repository secrets, then run <strong>Deploy to EC2</strong>:</p><ul className="mt-1 list-disc pl-5 text-sm text-amber-900">{reportEmailSetup.missingSettings.map((item) => <li key={item}><code>{item}</code></li>)}</ul></>}
        <p className="mt-2 text-xs text-slate-600">Also set each employee’s reporting manager email and optional CC list in Team Access or Sales team settings.</p>
      </section> : null}
      <nav className="no-print mb-5 flex flex-wrap gap-2" aria-label="Staff operations sections">
        {tabs.map(([id, label]) => <button key={id} type="button" onClick={() => setTab(id)} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === id ? "bg-[#0A1134] text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>{label}</button>)}
        {canManageOps ? <button type="button" onClick={() => window.print()} className="ml-auto rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">Print</button> : null}
        {canManageOps ? <><button type="button" onClick={() => exportLeads("csv")} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">Download leads CSV (Excel)</button><button type="button" onClick={() => exportLeads("pdf")} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">Download leads PDF</button></> : isSales ? <button type="button" onClick={() => exportLeads("pdf")} className="ml-auto rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">Download leads PDF</button> : null}
        {canManageAttendance ? <button type="button" onClick={() => void downloadFile("/api/staff-ops/export?type=attendance", "evuddy-attendance.csv")} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">Attendance CSV</button> : null}
        {canExportStaffReports ? <button type="button" onClick={() => void downloadFile("/api/staff-ops/export?type=reports", "evuddy-staff-reports.csv")} className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">Reports CSV</button> : null}
      </nav>

      {tab === "leads" ? (
        <div className={`grid gap-5 ${isSales ? "xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.5fr)]" : ""}`}>
          {isSales ? (
          <DashboardCard>
            <h2 className="text-lg font-bold text-[#0A1134]">Add gig worker</h2>
            <p className="mt-1 text-sm text-slate-500">Date, salesperson, vehicle type, and assigned work area are recorded automatically. Enter the worker’s own locality below.</p>
            <p className="mt-1 text-xs text-slate-500">Tap Speak beside a field to dictate. Check the text before saving; keyboard entry is always available.</p>
            <form onSubmit={submitLead} className="mt-4 grid gap-3">
              <label className="grid max-w-xs gap-1 text-sm font-medium text-slate-600">Voice language<select value={voiceLanguage} onChange={(event) => setVoiceLanguage(event.target.value)} className="h-10 rounded-xl border border-slate-200 px-3 text-slate-900"><option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option></select></label>
              <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">Today: <strong>{indiaToday()}</strong> · Assigned area: <strong>{workArea || "Not assigned"}</strong></div>
              <div className="flex items-start gap-2"><input aria-label="Gig worker name" required maxLength={80} value={form.workerName} onChange={(e) => setForm({ ...form, workerName: e.target.value })} placeholder="Gig worker name" className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3" /><VoiceInputButton label="gig worker name" language={voiceLanguage} onTranscript={(value) => setForm((current) => ({ ...current, workerName: value.slice(0, 80) }))} /></div>
              <div className="flex items-start gap-2"><input aria-label="Mobile number" required inputMode="tel" maxLength={14} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Mobile number" className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3" /><VoiceInputButton label="mobile number" language={voiceLanguage} onTranscript={(value) => setForm((current) => ({ ...current, phone: spokenPhone(value) }))} /></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1 text-sm font-medium text-slate-600"><span>Delivery platform</span><div className="flex items-start gap-2"><input aria-label="Delivery platform" required list="gig-worker-platform-options" maxLength={40} value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })} placeholder="Choose or type a platform" className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-slate-900" /><VoiceInputButton label="delivery platform" language={voiceLanguage} onTranscript={(value) => setForm((current) => ({ ...current, platform: value.slice(0, 40) }))} /></div><datalist id="gig-worker-platform-options"><option value="Swiggy"/><option value="Swiggy Instamart"/><option value="Zomato"/><option value="Flipkart Minutes"/><option value="Zepto"/><option value="Blinkit"/><option value="Amazon"/><option value="BigBasket"/><option value="Porter"/><option value="Dunzo"/><option value="Rapido"/><option value="Other"/></datalist></div>
                <label className="grid gap-1 text-sm font-medium text-slate-600">Vehicle type<input readOnly value="EV Scooter" className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-slate-700" /></label>
              </div>
              <div className="flex items-start gap-2"><input aria-label="Gig worker location or locality" required maxLength={120} value={form.workerLocation} onChange={(e) => setForm({ ...form, workerLocation: e.target.value })} placeholder="Gig worker location / locality (e.g. Gomti Nagar, Lucknow)" className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3" /><VoiceInputButton label="gig worker location" language={voiceLanguage} onTranscript={(value) => setForm((current) => ({ ...current, workerLocation: value.slice(0, 120) }))} /></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1 text-sm font-medium text-slate-600"><span>Interested?</span><div className="flex items-start gap-2"><select aria-label="Interested" value={form.interested} onChange={(e) => setForm({ ...form, interested: e.target.value })} className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3"><option>Yes</option><option>No</option></select><VoiceInputButton label="interest" language={voiceLanguage} onTranscript={(value) => { const choice = spokenInterest(value); if (!choice) return false; setForm((current) => ({ ...current, interested: choice })); return true; }} /></div></div>
                <div className="grid gap-1 text-sm font-medium text-slate-600"><span>Budget plan</span><div className="flex items-start gap-2"><select aria-label="Budget plan" value={form.budgetPreference} onChange={(e) => setForm({ ...form, budgetPreference: e.target.value })} className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3"><option value="">Select plan</option><option value="Hourly">Hourly</option><option value="Daily">Daily</option><option value="Weekly">Weekly</option><option value="Monthly">Monthly</option></select><VoiceInputButton label="budget plan" language={voiceLanguage} onTranscript={(value) => { const choice = spokenBudgetPlan(value); if (!choice) return false; setForm((current) => ({ ...current, budgetPreference: choice })); return true; }} /></div></div>
              </div>
              <div className="flex items-start gap-2"><textarea aria-label="Remarks" maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} placeholder="Remarks" rows={3} className="min-w-0 flex-1 rounded-xl border border-slate-200 p-3" /><VoiceInputButton label="remarks" language={voiceLanguage} onTranscript={(value) => setForm((current) => ({ ...current, remarks: value.slice(0, 1000) }))} /></div>
              <button disabled={busy} className="h-11 rounded-xl bg-[#18B368] px-5 font-bold text-white disabled:opacity-60">{busy ? "Saving…" : "Save gig worker"}</button>
            </form>
          </DashboardCard>
          ) : null}
          <DashboardCard>
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-[#0A1134]">{canManageOps ? "All sales leads" : "My saved leads"}</h2><p className="text-sm text-slate-500">{isSales ? "Use Add gig worker to enter another record." : "Review the team’s submitted gig-worker records."}</p></div><input value={search} onChange={(e) => { setSearch(e.target.value); setLeadPage(1); }} placeholder="Search name, mobile, area" className="h-10 w-full rounded-xl border border-slate-200 px-3 sm:max-w-xs" /></div>
            <div className="mt-4 space-y-3">
              {leads.length ? leads.map((lead) => <article key={lead._id} className="rounded-xl border border-slate-100 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold text-[#0A1134]">{lead.workerName}</p><p className="text-xs text-slate-500">{lead.leadId} · {prettyDate(lead.createdAt)}</p></div><select aria-label={`Lead status for ${lead.workerName}`} value={lead.status} onChange={(e) => void updateLead(lead, { status: e.target.value })} className="h-9 rounded-lg border border-slate-200 px-2 text-sm"><option value="NEW">New</option><option value="CONTACTED">Contacted</option><option value="FOLLOW_UP">Follow-up</option><option value="CONVERTED">Converted</option><option value="NOT_INTERESTED">Not interested</option></select></div>
                <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-slate-600">View gig-worker details</summary><div className="mt-2 grid gap-1 text-sm text-slate-700 sm:grid-cols-2"><a className="font-semibold text-[#18B368]" href={`tel:${lead.phone}`}>{lead.phone}</a><span>{lead.platform} · {lead.vehicleType}</span><span>Worker location: {lead.workerLocation || "Not recorded"}</span><span>Assigned sales area: {lead.area || "Not recorded"}</span><span>{lead.interested === "Yes" ? "Interested" : "Not interested"} · {lead.budgetPreference || "No budget noted"}</span>{canManageOps ? <label className="flex items-center gap-2 text-xs text-slate-500">Follow-up<input type="date" value={dateInputValue(lead.followUpAt)} onChange={(e) => updateFollowUpDate(lead, e.target.value)} className="rounded border border-slate-200 px-2 py-1 text-slate-800" /></label> : null}</div>{lead.remarks ? <p className="mt-2 text-sm text-slate-600">{lead.remarks}</p> : null}{canManageOps ? <p className="mt-2 text-xs text-slate-500">Submitted by {lead.createdByName || lead.createdBy}</p> : null}</details>
              </article>) : <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">No leads on this page yet.</p>}
            </div>
            <div className="no-print mt-4 flex items-center justify-between"><button disabled={leadPage <= 1} onClick={() => setLeadPage((p) => Math.max(1, p - 1))} className="rounded-full border px-4 py-2 text-sm disabled:opacity-40">Previous</button><span className="text-sm text-slate-500">Page {leadPage}</span><button disabled={!leadHasMore} onClick={() => setLeadPage((p) => p + 1)} className="rounded-full border px-4 py-2 text-sm disabled:opacity-40">Next</button></div>
          </DashboardCard>
        </div>
      ) : null}

      {tab === "attendance" ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(300px,0.7fr)_minmax(0,1.3fr)]">
          <DashboardCard>
            <h2 className="text-lg font-bold text-[#0A1134]">My shift</h2>
            <p className="mt-2 text-sm text-slate-600">{activeShift ? `Started ${prettyDate(activeShift.startedAt)}` : "You are currently off shift."}</p>
            {!activeShift && !isSales ? <label className="mt-4 grid gap-1 text-sm font-medium text-slate-600">Work mode<select value={workMode} onChange={(event) => setWorkMode(event.target.value as "OFFICE" | "WORK_FROM_HOME")} className="h-11 rounded-xl border border-slate-200 px-3 text-slate-900"><option value="OFFICE">Office</option><option value="WORK_FROM_HOME">Work from home</option></select></label> : null}
            {!activeShift && !isSales && workMode === "WORK_FROM_HOME" ? <label className="mt-3 flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><input type="checkbox" checked={shareAttendanceLocation} onChange={(event) => setShareAttendanceLocation(event.target.checked)} className="mt-1" /><span><strong>Share my location at check-in and check-out</strong><span className="mt-1 block text-xs text-slate-500">This saves two one-time location snapshots for HR. It does not track your movement between them.</span></span></label> : null}
            {!activeShift ? <><label className="mt-3 grid gap-1 text-sm font-medium text-slate-600">Attendance type<select value={attendanceType} onChange={(event) => setAttendanceType(event.target.value as "FULL_DAY" | "HALF_DAY" | "SHORT_LEAVE")} className="h-11 rounded-xl border border-slate-200 px-3 text-slate-900"><option value="FULL_DAY">Full day</option><option value="HALF_DAY">Half day</option><option value="SHORT_LEAVE">Short leave</option></select></label>{attendanceType === "SHORT_LEAVE" ? <textarea required maxLength={500} value={attendanceNote} onChange={(event) => setAttendanceNote(event.target.value)} placeholder="Short-leave note for HR" rows={2} className="mt-2 rounded-xl border border-slate-200 p-3" /> : null}</> : <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">Mode: <strong>{activeShift.workMode === "WORK_FROM_HOME" ? "Work from home" : activeShift.workMode === "SALES_FIELD" ? "Sales field" : "Office"}</strong> · Type: <strong>{activeShift.attendanceType === "SHORT_LEAVE" ? "Short leave" : activeShift.attendanceType === "HALF_DAY" ? "Half day" : "Full day"}</strong>{activeShift.attendanceNote ? ` · ${activeShift.attendanceNote}` : ""}</p>}
            {isSales && !activeShift ? <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><strong>Live location is required during Sales shifts.</strong> Allow location access when the browser asks. Keep this page open during the shift; the browser may pause GPS if the phone locks or puts the page in the background. Sharing ends when you tap End shift.</p> : isSales && activeShift ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{activeShift.locationTrackingEnabled ? "Live location sharing is on while this page is active." : "Live location sharing is off for this shift."} The Helpdesk map refreshes every 30 seconds. Sharing stops when you tap End shift.</p> : null}
            {!isSales && !activeShift ? <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">For work from home, location is collected only if you select the sharing option above. If GPS permission is unavailable, attendance still records and HR sees that the location was unavailable.</p> : null}
            <button disabled={busy} onClick={() => void handleShift(activeShift ? "check_out" : "check_in")} className={`mt-4 h-11 w-full rounded-xl font-bold text-white disabled:opacity-60 ${activeShift ? "bg-slate-700" : "bg-[#18B368]"}`}>{activeShift ? "End shift" : "Start shift"}</button>
            {isSales ? <p className="mt-2 text-xs text-slate-500">A live GPS point is required to start a Sales shift. Allow location access and keep this page open while on shift. Locked-screen tracking needs a dedicated native staff app.</p> : null}
          </DashboardCard>
          <DashboardCard>
            <h2 className="text-lg font-bold text-[#0A1134]">{canManageAttendance ? (canViewAllStaffAttendance(session) ? "Company attendance" : "Sales team attendance") : "My shift history"}</h2>
            {canManageAttendance ? <p className="mt-2 text-xs text-slate-500">{canViewAllStaffAttendance(session) ? "HR can review attendance across the company." : "Helpdesk can review its own and Sales team attendance."} Server-stamped times, work mode, attendance type, and voluntarily captured check-in/out locations are shown in India time.</p> : null}
            <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm"><thead><tr className="border-b text-xs uppercase text-slate-500"><th className="py-2">Employee</th><th>Department</th><th>Date (IST)</th><th>Mode</th><th>Type / note</th><th>Check in</th><th>Check out</th><th>Start location</th><th>End location</th></tr></thead><tbody>{shifts.map((shift) => <tr key={shift._id} className="border-b border-slate-100"><td className="py-3">{shift.displayName || shift.username}</td><td>{shift.department || "—"}</td><td>{shift.shiftDate || prettyDate(shift.startedAt).split(",")[0]}</td><td>{shift.workMode === "WORK_FROM_HOME" ? "Work from home" : shift.workMode === "SALES_FIELD" ? "Sales field" : "Office"}</td><td>{shift.attendanceType === "SHORT_LEAVE" ? "Short leave" : shift.attendanceType === "HALF_DAY" ? "Half day" : "Full day"}{shift.attendanceNote ? <span className="block max-w-40 truncate text-xs text-slate-500" title={shift.attendanceNote}>{shift.attendanceNote}</span> : null}</td><td>{prettyDate(shift.startedAt)}</td><td>{prettyDate(shift.endedAt)}</td><td>{shift.startLocation?.latitude != null && shift.startLocation.longitude != null ? <a className="text-[#18B368]" href={`https://maps.google.com/?q=${shift.startLocation.latitude},${shift.startLocation.longitude}`} target="_blank" rel="noreferrer">View start point</a> : shift.startLocationStatus || "—"}</td><td>{shift.endLocation?.latitude != null && shift.endLocation.longitude != null ? <a className="text-[#18B368]" href={`https://maps.google.com/?q=${shift.endLocation.latitude},${shift.endLocation.longitude}`} target="_blank" rel="noreferrer">View end point</a> : shift.endLocationStatus || "—"}</td></tr>)}</tbody></table>{!shifts.length ? <p className="py-5 text-sm text-slate-500">No shifts recorded yet.</p> : null}</div>
            <div className="no-print mt-4 flex items-center justify-between"><button disabled={shiftPage <= 1} onClick={() => setShiftPage((p) => Math.max(1, p - 1))} className="rounded-full border px-4 py-2 text-sm disabled:opacity-40">Previous</button><span className="text-sm text-slate-500">Page {shiftPage}</span><button disabled={!shiftHasMore} onClick={() => setShiftPage((p) => p + 1)} className="rounded-full border px-4 py-2 text-sm disabled:opacity-40">Next</button></div>
          </DashboardCard>
        </div>
      ) : null}

      {tab === "reports" ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
          <DashboardCard>
            <h2 className="text-lg font-bold text-[#0A1134]">{editingReportId ? "Edit requested report" : "Submit a report"}</h2>
            <form onSubmit={submitReport} className="mt-4 grid gap-3">
              {editingReportId ? <p className="text-sm text-slate-500">Correcting the {reportType.toLowerCase()} report for {periodStart} – {periodEnd}.</p> : <><select value={reportType} onChange={(e) => changeReportType(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3"><option value="DAILY">Daily</option><option value="WEEKLY">Weekly</option><option value="MONTHLY">Monthly</option></select><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">Period start<input required type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3" /></label><label className="grid gap-1 text-sm">Period end<input required type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3" /></label></div></>}
              {isSales && !editingReportId ? <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"><p>Gig-worker leads in this period: <strong>{periodCountLoading ? "Counting…" : periodLeadCount == null ? "Unavailable" : periodLeadCount}</strong></p><p className="mt-1 text-xs">Submit once. The PDF will be available in your Reports and the Helpdesk portal. Email is sent when the mail setup is ready.</p></div> : null}
              {editingReportId && reports.find((item) => item._id === editingReportId)?.hasAttachment ? <a href={`/api/staff-ops/reports/${editingReportId}/attachment`} className="text-sm font-semibold text-emerald-800 underline">Download the currently attached PDF</a> : null}
              {isSales ? <>
                <textarea maxLength={2000} value={blockers} onChange={(e) => setBlockers(e.target.value)} placeholder="Help needed (optional)" rows={3} className="rounded-xl border border-slate-200 p-3" />
              </> : <>
                <textarea required maxLength={5000} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Work summary" rows={4} className="rounded-xl border border-slate-200 p-3" />
                <textarea maxLength={3000} value={accomplishments} onChange={(e) => setAccomplishments(e.target.value)} placeholder="Key accomplishments" rows={3} className="rounded-xl border border-slate-200 p-3" />
                <textarea maxLength={2000} value={blockers} onChange={(e) => setBlockers(e.target.value)} placeholder="Blockers or help needed" rows={3} className="rounded-xl border border-slate-200 p-3" />
                <label className="grid gap-1 text-sm font-medium text-slate-600">Attach report PDF (optional, up to 4 MB)<input ref={reportPdfInput} type="file" accept="application/pdf,.pdf" onChange={(event) => setReportPdf(event.target.files?.[0] || null)} className="rounded-xl border border-slate-200 p-3 text-sm text-slate-700" /></label>
                {reportPdf ? <p className="text-xs text-slate-500">Selected: {reportPdf.name} · uploaded securely with report submission</p> : null}
                <p className="text-xs text-slate-500">Your reporting manager and configured CC recipients receive this report by email. They can also view it in their EVUDDY dashboard and forward it to their own manager.</p>
              </>}
              <div className="flex gap-2"><button disabled={busy} className="h-11 flex-1 rounded-xl bg-[#18B368] font-bold text-white disabled:opacity-60">{busy ? "Submitting…" : editingReportId ? "Resubmit corrected report" : isSales ? "Submit leads report" : "Submit report"}</button>{editingReportId ? <button type="button" onClick={() => { setEditingReportId(null); setSummary(""); setAccomplishments(""); setBlockers(""); setReportPdf(null); if (reportPdfInput.current) reportPdfInput.current.value = ""; }} className="h-11 rounded-xl border border-slate-200 px-4 font-semibold text-slate-700">Cancel</button> : null}</div>
            </form>
          </DashboardCard>
          <DashboardCard>
            <h2 className="text-lg font-bold text-[#0A1134]">{canViewAllStaffReports(session) ? "Company reports" : canManageOps ? "Helpdesk and Sales reports" : "My reports and reporting line"}</h2>
              <div className="mt-3 space-y-3">{reports.map((report) => {
                const salesReport = Boolean(report.isSalesReport);
                return <article key={report._id} className="rounded-xl border border-slate-100 p-3">
                  <div className="flex flex-wrap justify-between gap-2"><strong>{report.reportType} · {report.displayName || report.username} · {report.department || "Team"}</strong><span className="rounded-full bg-slate-100 px-3 py-1 text-xs">{report.reviewStatus || "SUBMITTED"}</span></div>
                  <p className="mt-1 text-xs text-slate-500">{prettyDate(report.periodStart)} – {prettyDate(report.periodEnd)} · submitted {prettyDate(report.submittedAt)}</p>
                  {(Number(report.gigWorkerLeadCount) > 0 || (report.username === session?.username && isSales)) ? <p className="mt-1 text-xs text-emerald-800">Gig-worker records included: {report.gigWorkerLeadCount || 0}</p> : null}
                  {report.summary ? <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{report.summary}</p> : null}
                  <button type="button" onClick={() => void downloadFile(`/api/staff-ops/reports/${report._id}/pdf`, `${report.reportType.toLowerCase()}-staff-report.pdf`)} className="mt-2 inline-block rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-800">Download report PDF</button>
                  {report.hasLeadsPdf ? <button type="button" onClick={() => void downloadFile(`/api/staff-ops/reports/${report._id}/leads-pdf`, report.leadsPdfFileName || "evuddy-gig-worker-leads.pdf")} className="mt-2 inline-block rounded-full bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900">Download gig-worker leads PDF</button> : null}
                  {report.hasAttachment ? <button type="button" onClick={() => void downloadFile(`/api/staff-ops/reports/${report._id}/attachment`, report.attachmentFileName || "employee-report.pdf")} className="mt-2 inline-block text-sm font-semibold text-emerald-800 underline">Download PDF · {report.attachmentFileName || "employee-report.pdf"}</button> : null}
                  {report.reviewNote ? <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><strong>Manager feedback:</strong> {report.reviewNote}</p> : null}
                  {report.username === session?.username && report.reviewStatus === "CHANGES_REQUESTED" ? <button onClick={() => editReport(report)} className="no-print mt-3 rounded-full bg-[#0A1134] px-4 py-2 text-xs font-bold text-white">Correct and resubmit</button> : null}
                  {!salesReport && report.accomplishments ? <p className="mt-2 text-sm text-slate-600"><strong>Accomplishments:</strong> {report.accomplishments}</p> : null}
                  {report.blockers ? <p className="mt-2 text-sm text-amber-800"><strong>{salesReport ? "Help needed:" : "Blockers:"}</strong> {report.blockers}</p> : null}
                  {(!salesReport || canManageOps) ? <>
                    <p className="mt-2 text-xs text-slate-500">Manager email: {report.managerEmailStatus || "NOT_CONFIGURED"}</p>
                    {report.managerEmailIssue ? <p className="mt-1 text-sm text-amber-800">{reportEmailIssueLabel(report.managerEmailIssue)}</p> : null}
                    {report.canForward ? <button onClick={() => void forwardReport(report)} className="no-print mt-3 rounded-full bg-[#0A1134] px-4 py-2 text-xs font-bold text-white">{report.managerEmailStatus === "SENT" ? "Forward to reporting manager by email" : "Retry email delivery"}</button> : null}
                  </> : null}
                  {report.canReview && report.reviewStatus === "SUBMITTED" ? <div className="no-print mt-3 flex flex-wrap gap-2"><button onClick={() => void reviewReport(report, "REVIEWED")} className="rounded-full bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">Mark reviewed</button><button onClick={() => void reviewReport(report, "CHANGES_REQUESTED")} className="rounded-full bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">Request changes</button></div> : null}
                </article>;
              })}{!reports.length ? <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">No reports submitted yet.</p> : null}</div>
            <div className="no-print mt-4 flex items-center justify-between"><button disabled={reportPage <= 1} onClick={() => setReportPage((p) => Math.max(1, p - 1))} className="rounded-full border px-4 py-2 text-sm disabled:opacity-40">Previous</button><span className="text-sm text-slate-500">Page {reportPage}</span><button disabled={!reportHasMore} onClick={() => setReportPage((p) => p + 1)} className="rounded-full border px-4 py-2 text-sm disabled:opacity-40">Next</button></div>
          </DashboardCard>
        </div>
      ) : null}

      {tab === "locations" && canManageOps ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,0.8fr)]">
          <DashboardCard>
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-bold text-[#0A1134]">Sales employees currently on shift</h2><p className="text-sm text-slate-500">Sales shifts share live location until check-out. The map refreshes every 30 seconds and shows each point’s timestamp.</p></div><button onClick={() => void load()} className="rounded-full border px-3 py-2 text-sm">Refresh</button></div>
            <div ref={mapElement} className="mt-4 h-[360px] w-full rounded-xl bg-slate-100 sm:h-[480px]" />
            {mapError ? <p className="mt-2 text-sm text-amber-700">{mapError}</p> : null}
          </DashboardCard>
          <DashboardCard>
            <h2 className="text-lg font-bold text-[#0A1134]">Latest positions</h2>
            <div className="mt-3 space-y-3">{locations.map((location) => {
              const stale = Date.now() - new Date(location.updatedAt).getTime() > 3 * 60_000;
              return <article key={location.username} className="rounded-xl border border-slate-100 p-3"><div className="flex items-start justify-between gap-2"><div><strong>{location.displayName}</strong><p className="text-xs text-slate-500">{location.department || "Team member"} · {prettyDate(location.shiftStartedAt)}</p></div><span className={`rounded-full px-2 py-1 text-xs ${stale ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"}`}>{stale ? "Stale" : "Recent"}</span></div><p className="mt-2 text-xs text-slate-600">Last GPS: {prettyDate(location.updatedAt)} · {location.accuracyMeters ? `${Math.round(location.accuracyMeters)} m accuracy` : "accuracy unavailable"}</p>{location.phone ? <a className="mt-2 inline-block text-sm font-bold text-[#18B368]" href={`tel:${location.phone}`}>Call {location.phone}</a> : null}</article>;
            })}{!locations.length ? <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">No on-shift location pings yet.</p> : null}</div>
          </DashboardCard>
        </div>
      ) : null}

      {tab === "sales-team" && canManageOps ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(320px,0.85fr)_minmax(0,1.15fr)]">
          <DashboardCard>
            <h2 className="text-lg font-bold text-[#0A1134]">Add Sales employee</h2>
            <p className="mt-1 text-sm text-slate-500">Creates a Sales-only staff login. The assigned area becomes the default area on gig-worker entries.</p>
            <form onSubmit={createSalesMember} className="mt-4 grid gap-3">
              <input required value={salesDraft.username} onChange={(e) => setSalesDraft({ ...salesDraft, username: e.target.value })} placeholder="Login username" className="h-11 rounded-xl border border-slate-200 px-3" />
              <input required minLength={12} type="password" value={salesDraft.password} onChange={(e) => setSalesDraft({ ...salesDraft, password: e.target.value })} placeholder="Temporary password (12+ characters)" className="h-11 rounded-xl border border-slate-200 px-3" />
              <input required value={salesDraft.displayName} onChange={(e) => setSalesDraft({ ...salesDraft, displayName: e.target.value })} placeholder="Employee name" className="h-11 rounded-xl border border-slate-200 px-3" />
              <input inputMode="tel" value={salesDraft.phone} onChange={(e) => setSalesDraft({ ...salesDraft, phone: e.target.value })} placeholder="Mobile number" className="h-11 rounded-xl border border-slate-200 px-3" />
              <input type="email" value={salesDraft.email} onChange={(e) => setSalesDraft({ ...salesDraft, email: e.target.value })} placeholder="Employee email (optional)" className="h-11 rounded-xl border border-slate-200 px-3" />
              <input required value={salesDraft.workArea} onChange={(e) => setSalesDraft({ ...salesDraft, workArea: e.target.value })} placeholder="Assigned work area" className="h-11 rounded-xl border border-slate-200 px-3" />
              <input type="email" value={salesDraft.reportingManagerEmail} onChange={(e) => setSalesDraft({ ...salesDraft, reportingManagerEmail: e.target.value })} placeholder="Reporting manager email" className="h-11 rounded-xl border border-slate-200 px-3" />
              <input value={salesDraft.reportCcEmails} onChange={(e) => setSalesDraft({ ...salesDraft, reportCcEmails: e.target.value })} placeholder="CC emails, comma-separated" className="h-11 rounded-xl border border-slate-200 px-3" />
              <button disabled={busy} className="h-11 rounded-xl bg-[#18B368] font-bold text-white disabled:opacity-60">{busy ? "Saving…" : "Create Sales login"}</button>
            </form>
          </DashboardCard>
          <DashboardCard>
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-bold text-[#0A1134]">Sales accounts</h2><p className="text-sm text-slate-500">Assign each employee’s work area and report route. Disable access when needed.</p></div><button type="button" onClick={() => void load()} className="rounded-full border px-3 py-2 text-sm">Refresh</button></div>
            <div className="mt-4 space-y-3">{salesTeam.map((member) => <article key={member._id} className="rounded-xl border border-slate-100 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><strong>{member.displayName || member.username}</strong><p className="text-xs text-slate-500">{member.username} · {member.workArea}</p>{member.email ? <p className="text-xs text-slate-500">{member.email}</p> : null}{member.reportingManagerEmail ? <p className="text-xs text-slate-500">Reports to {member.reportingManagerEmail}</p> : <p className="text-xs text-amber-700">Reporting manager email not set</p>}{member.phone ? <a className="mt-1 inline-block text-sm font-bold text-[#18B368]" href={`tel:${member.phone}`}>Call {member.phone}</a> : null}</div><span className={`rounded-full px-3 py-1 text-xs ${member.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{member.isActive ? "Active" : "Disabled"}</span></div><div className="mt-3 flex gap-2"><button onClick={() => void editSalesRouting(member)} className="rounded-full border px-3 py-2 text-xs font-semibold">Edit area / reporting route</button><button onClick={() => void updateSalesMember(member, { isActive: !member.isActive })} className="rounded-full border px-3 py-2 text-xs font-semibold">{member.isActive ? "Disable login" : "Enable login"}</button></div></article>)}{!salesTeam.length ? <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">No Sales accounts have been set up.</p> : null}</div>
          </DashboardCard>
        </div>
      ) : null}

      {tab === "messages" ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(300px,0.75fr)_minmax(0,1.25fr)]">
          {canManageOps ? <DashboardCard>
            <h2 className="text-lg font-bold text-[#0A1134]">Send a Sales update</h2>
            <p className="mt-1 text-sm text-slate-500">Text and voice recordings are delivered to the employee’s portal inbox. Use Call for a phone call.</p>
            <form onSubmit={sendStaffMessage} className="mt-4 grid gap-3">
              <select required value={messageDraft.toUsername} onChange={(e) => setMessageDraft({ ...messageDraft, toUsername: e.target.value })} className="h-11 rounded-xl border border-slate-200 px-3"><option value="">Choose Sales employee</option>{salesTeam.filter((person) => person.isActive).map((person) => <option key={person._id} value={person.username}>{person.displayName} · {person.workArea}</option>)}</select>
              <textarea maxLength={1500} value={messageDraft.text} onChange={(e) => setMessageDraft({ ...messageDraft, text: e.target.value })} placeholder="Message" rows={4} className="rounded-xl border border-slate-200 p-3" />
              <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={uploadingVoice} onClick={() => void startVoiceRecording()} className={`rounded-full px-4 py-2 text-sm font-semibold ${recording ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-800"}`}>{recording ? "Stop recording" : uploadingVoice ? "Uploading…" : "Record voice note"}</button>{voicePublicId ? <span className="text-xs text-emerald-700">Voice note ready</span> : null}</div>
              {voicePreviewUrl ? <audio controls src={voicePreviewUrl} className="w-full" /> : null}
              <button disabled={busy || uploadingVoice || recording} className="h-11 rounded-xl bg-[#18B368] font-bold text-white disabled:opacity-60">Send to portal</button>
            </form>
          </DashboardCard> : null}
          <DashboardCard>
            <h2 className="text-lg font-bold text-[#0A1134]">{canManageOps ? "Sent messages" : "Messages from Helpdesk"}</h2>
            <div className="mt-3 space-y-3">{staffMessages.map((item) => <article key={item._id} className={`rounded-xl border p-3 ${!item.readAt && !canManageOps ? "border-emerald-300 bg-emerald-50" : "border-slate-100"}`}><p className="text-xs text-slate-500">{canManageOps ? `To ${salesTeam.find((person) => person.username === item.toUsername)?.displayName || item.toUsername}` : `From ${item.fromDisplayName || item.fromUsername}`} · {prettyDate(item.createdAt)}</p>{item.text ? <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{item.text}</p> : null}{item.audioUrl ? <audio controls src={item.audioUrl} className="mt-2 w-full" /> : null}{!canManageOps && !item.readAt ? <button type="button" onClick={() => void markMessageRead(item)} className="mt-2 text-xs font-semibold text-emerald-800 underline">Mark as read</button> : <p className="mt-2 text-xs text-slate-400">{item.readAt ? "Read" : "Sent"}</p>}</article>)}{!staffMessages.length ? <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">No messages yet.</p> : null}</div>
          </DashboardCard>
        </div>
      ) : null}
    </PageContainer>
  );
}
