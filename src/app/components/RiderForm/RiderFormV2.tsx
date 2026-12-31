"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Smartphone } from "lucide-react";

import { auth } from "@/lib/firebase";
import {
  clearRegistrationDraft,
  hasRiderPlanReady,
  loadRegistrationDraft,
  markRiderPlanReady,
  markBookEvOtpSession,
  riderResumeHref,
  saveRegistrationDraft,
} from "@/lib/riderPlanGate";
import { DIRECT_THROUGH } from "@/lib/partnerSegments";
import {
  ACTIVE_RIDE_LOCATION_CONSENT_TEXT,
  RIDER_AGREEMENT_TEXT,
} from "@/lib/riderConsent";
import {
  ComingThroughChips,
  PREMIUM_BTN,
  PREMIUM_FIELD,
  SpeakAllButton,
  VoiceField,
} from "../FormVoice/FormVoiceDock";
import RegistrationDocumentPicker from "./RegistrationDocumentPicker";

import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  onAuthStateChanged,
  ConfirmationResult,
} from "firebase/auth";

export default function RiderFormV2() {
  const [step, setStep] = useState(1);
  const [submitted, setSubmitted] = useState(false);
  const [registeredRiderId, setRegisteredRiderId] = useState("");
 const [submitting, setSubmitting] = useState(false);
  const [fullName, setFullName] = useState("");
const [phone, setPhone] = useState("");
const [email, setEmail] = useState("");
const [referralCode, setReferralCode] = useState("");
const [comingThrough, setComingThrough] = useState<string>(DIRECT_THROUGH);
const [pickupCityAck, setPickupCityAck] = useState<"" | "LUCKNOW" | "OTHER">("");

const [otp, setOtp] = useState("");
const [otpSent, setOtpSent] = useState(false);
const [otpLoading, setOtpLoading] = useState(false);
const [otpCooldown, setOtpCooldown] = useState(0);
const [otpSendCount, setOtpSendCount] = useState(0);
const [otpVerifyAttempts, setOtpVerifyAttempts] = useState(0);
const [otpLockedUntil, setOtpLockedUntil] = useState(0);
const [firebaseUid, setFirebaseUid] = useState("");
const [firebaseIdToken, setFirebaseIdToken] = useState("");

const [otpVerified, setOtpVerified] = useState(false);

const [confirmationResult, setConfirmationResult] =
  useState<ConfirmationResult | null>(null);

  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
const otpMessageTimeout = useRef<NodeJS.Timeout | null>(null);
const registrationDraftReady = useRef(false);
const uploadedFileUrls = useRef(new Map<string, string>());

const [aadhaar, setAadhaar] = useState("");
const [license, setLicense] = useState("");
const [riderAgreementAccepted, setRiderAgreementAccepted] = useState(false);
const [activeRideLocationConsentAccepted, setActiveRideLocationConsentAccepted] = useState(false);

const [aadhaarFrontFile, setAadhaarFrontFile] = useState<File | null>(null);

const [aadhaarBackFile, setAadhaarBackFile] = useState<File | null>(null);

const [licenseFrontFile, setLicenseFrontFile] = useState<File | null>(null);

const [licenseBackFile, setLicenseBackFile] = useState<File | null>(null);
const [profilePhoto, setProfilePhoto] = useState<File | null>(null);
const [instagramId, setInstagramId] = useState("");
const [facebookId, setFacebookId] = useState("");

const [currentAddress, setCurrentAddress] = useState("");
const [reference1Name, setReference1Name] = useState("");
const [reference1Phone, setReference1Phone] = useState("");
const [reference1Address, setReference1Address] = useState("");

const [reference2Name, setReference2Name] = useState("");
const [reference2Phone, setReference2Phone] = useState("");
const [reference2Address, setReference2Address] = useState("");
const [reference1Document, setReference1Document] = useState<File | null>(null);
const [reference2Document, setReference2Document] = useState<File | null>(null);
const [referenceDataConsentAccepted, setReferenceDataConsentAccepted] = useState(false);


const [error, setError] = useState("");
const [otpMessage, setOtpMessage] = useState("");
const [checkingRegistration, setCheckingRegistration] =
useState(false);
const [approvalStatus, setApprovalStatus] =
useState("Under Review");

const [bookingEnabled, setBookingEnabled] =
useState(false);


const applyExistingFirebaseSession = async (typedPhone = "") => {
  const user = auth?.app ? auth.currentUser : null;
  const sessionPhone = indianMobile(user?.phoneNumber || "");
  const typed = indianMobile(typedPhone);
  if (!user || !phoneRegex.test(sessionPhone)) {
    return false;
  }
  if (typed && typed !== sessionPhone) {
    return false;
  }

  const token = await user.getIdToken(true);
  setPhone(sessionPhone);
  setFirebaseUid(user.uid);
  setFirebaseIdToken(token);
  setOtpVerified(true);
  setOtpSent(true);
  setOtp("");
  setConfirmationResult(null);
  setOtpMessage("Phone already verified. Continue — no second SMS is needed.");
  return true;
};

useEffect(() => {
  if (hasRiderPlanReady()) {
    window.location.replace(riderResumeHref());
  }
}, []);

useEffect(() => {
  const code = new URLSearchParams(window.location.search).get("ref");
  if (code) setReferralCode(code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16));
}, []);

useEffect(() => {
  const draft = loadRegistrationDraft();
  if (!draft) return;
  if (draft.fullName) setFullName(draft.fullName);
  if (draft.phone) setPhone(draft.phone);
  if (draft.email) setEmail(draft.email);
  if (draft.comingThrough) setComingThrough(draft.comingThrough);
  if (draft.pickupCityAck) setPickupCityAck(draft.pickupCityAck);
  if (draft.step) setStep(draft.step);
}, []);

useEffect(() => {
  if (typeof window === "undefined") return;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  window.requestAnimationFrame(() => {
    window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
  });
}, [step]);

useEffect(() => {
  if (submitted) return;
  if (!registrationDraftReady.current) {
    registrationDraftReady.current = true;
    return;
  }
  saveRegistrationDraft({
    step: (step >= 1 && step <= 6 ? step : 1) as 1 | 2 | 3 | 4 | 5 | 6,
    fullName,
    phone,
    email,
    comingThrough,
    pickupCityAck,
    savedAt: Date.now(),
  });
}, [step, fullName, phone, email, comingThrough, pickupCityAck, submitted]);

useEffect(() => {
  if (submitted) clearRegistrationDraft();
}, [submitted]);

useEffect(() => {
  if (!auth?.app) return;
  const unsubscribe = onAuthStateChanged(auth, () => {
    void applyExistingFirebaseSession();
  });
  return () => unsubscribe();
}, []);

useEffect(() => {
  if (!submitted) return;
  const riderId = window.localStorage.getItem("kebu_rider_id");
  if (!riderId) return;

  let active = true;
  let inFlight = false;
  let redirecting = false;
  const refreshApproval = async () => {
    if (!active || inFlight || redirecting || document.visibilityState === "hidden") return;
    inFlight = true;
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!active || !token) return;

      const response = await fetch(`/api/riders/${encodeURIComponent(riderId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) return;

      const data = await response.json();
      if (!active || !data.success) return;

      setApprovalStatus(data.data.approvalStatus);
      setBookingEnabled(data.data.bookingEnabled);

      if (data.data.bookingEnabled && data.data.approvalStatus === "Approved") {
        redirecting = true;
        window.localStorage.setItem("kebu_rider_id", String(data.data.riderId || riderId));
        markRiderPlanReady();
        markBookEvOtpSession();
        clearRegistrationDraft();
        window.location.replace("/ride-options");
      }
    } catch {
      // Keep the pending screen available; the next poll retries.
    } finally {
      inFlight = false;
    }
  };

  void refreshApproval();
  const interval = window.setInterval(() => void refreshApproval(), 10_000);
  const onFocus = () => void refreshApproval();
  const onVisibility = () => {
    if (document.visibilityState === "visible") void refreshApproval();
  };
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    active = false;
    window.clearInterval(interval);
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}, [submitted]);
const nameRegex = /^[A-Za-z][A-Za-z\s'.-]{2,79}$/;
const phoneRegex = /^[6-9]\d{9}$/;
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const aadhaarRegex = /^\d{12}$/;
const drivingLicenseRegex = /^[A-Z]{2}\d{13}$/;

const allowedDocumentTypes = [
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
];

const allowedPhotoTypes = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
];

const maxFileSize = 5 * 1024 * 1024;

const cleanDigits = (value: string) => value.replace(/\D/g, "");
const indianMobile = (value: string) => {
  const digits = cleanDigits(value);
  return digits.length > 10 ? digits.slice(-10) : digits.slice(0, 10);
};
const cleanName = (value: string) => value.trim().replace(/\s+/g, " ");
const cleanLicense = (value: string) =>
  value.toUpperCase().replace(/[^A-Z0-9]/g, "");

const OTP_COOLDOWN_SECONDS = 60;
const MAX_OTP_SENDS_PER_PHONE = 3;
const MAX_OTP_VERIFY_ATTEMPTS = 5;

const getFirebaseOtpErrorMessage = (error: unknown) => {
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code?: string }).code)
      : "";

  if (code === "auth/unauthorized-domain") {  
 
    return "This domain is not allowed in Firebase. Add your hosting domain in Firebase Authentication settings.";
  }

  if (code === "auth/invalid-phone-number") {
    return "Enter a valid 10 digit Indian mobile number.";
  }

  if (code === "auth/too-many-requests") {
    return "Too many OTP attempts. Please wait and try again later.";
  }

  if (code === "auth/quota-exceeded") {
    return "Firebase SMS quota is exceeded. Check billing and phone auth limits.";
  }

  if (code === "auth/captcha-check-failed" || code === "auth/invalid-app-credential") {
    return "reCAPTCHA verification failed. Refresh the page and try again.";
  }

  return "Failed to send OTP. Check Firebase Phone Auth, authorized domain, billing, and reCAPTCHA setup.";
};

const resetRecaptcha = () => {
  if (recaptchaVerifierRef.current) {
    recaptchaVerifierRef.current.clear();
    recaptchaVerifierRef.current = null;
  }

  const container = document.getElementById("recaptcha-container");
  if (container) {
    container.innerHTML = "";
  }
};

const getOtpPhone = () => cleanDigits(phone).slice(0, 10);
const showOtpMessage = (
  message: string,
  duration = 3000
) => {
  setOtpMessage(message);

  if (otpMessageTimeout.current) {
    clearTimeout(otpMessageTimeout.current);
  }

  otpMessageTimeout.current = setTimeout(() => {
    setOtpMessage("");
  }, duration);
};


const fileTypeAllowed = (file: File, allowedTypes: string[]) => {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/jpg") {
    return allowedTypes.includes("image/jpeg") || allowedTypes.includes("image/jpg");
  }
  if (mime === "image/heif") {
    return allowedTypes.includes("image/heic") || allowedTypes.includes("image/heif");
  }
  if (mime && allowedTypes.includes(mime)) return true;
  const name = file.name.toLowerCase();
  if (/\.(jpe?g)$/.test(name)) {
    return allowedTypes.includes("image/jpeg") || allowedTypes.includes("image/jpg");
  }
  if (name.endsWith(".png")) return allowedTypes.includes("image/png");
  if (name.endsWith(".webp")) return allowedTypes.includes("image/webp");
  if (name.endsWith(".heic") || name.endsWith(".heif")) {
    return allowedTypes.includes("image/heic") || allowedTypes.includes("image/heif");
  }
  if (name.endsWith(".pdf")) return allowedTypes.includes("application/pdf");
  return !mime;
};

const validateSelectedFile = (
  file: File | null,
  allowedTypes: string[],
  label: string
) => {
  if (!file) return false;

  if (!fileTypeAllowed(file, allowedTypes)) {
    setError(`${label} must be PDF, JPG, PNG, or WEBP only`);
    return false;
  }

  if (file.size > maxFileSize) {
    setError(`${label} must be less than 5 MB`);
    return false;
  }

  return true;
};

const selectValidatedFile = (
  file: File | null,
  setFile: (file: File | null) => void,
  allowedTypes: string[],
  label: string
) => {
  if (!file) {
    setFile(null);
    return;
  }

  if (!validateSelectedFile(file, allowedTypes, label)) {
    setFile(null);
    return;
  }

  setFile(file);
  setError("");
};
const areFilesIdentical = (
  file1: File | null,
  file2: File | null
) => {
  if (!file1 || !file2) return false;

  return (
    file1.name === file2.name &&
    file1.size === file2.size &&
    file1.lastModified === file2.lastModified
  );
};

const fileCacheKey = (file: File) =>
  `${file.name}:${file.size}:${file.lastModified}`;

const isImageFile = (file: File) => {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  return /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
};

const compressImageForUpload = (file: File) =>
  new Promise<File>((resolve) => {
    if (!isImageFile(file)) {
      resolve(file);
      return;
    }

    const image = new Image();
    const objectUrl = URL.createObjectURL(file);

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxEdge = 1600;
      const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) {
        resolve(file);
        return;
      }
      context.drawImage(image, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size < 1) {
            resolve(file);
            return;
          }
          if (blob.size >= file.size) {
            resolve(file);
            return;
          }
          resolve(
            new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
              type: "image/jpeg",
              lastModified: file.lastModified,
            })
          );
        },
        "image/jpeg",
        0.82
      );
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    image.src = objectUrl;
  });

const readResponseJson = async (response: Response): Promise<any> => {
  const text = await response.text();
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(
      response.status === 413
        ? "A document is too large. Use a photo under 5 MB or a smaller PDF."
        : "The server could not complete this step. Please try again."
    );
  }
};

const refreshRegistrationToken = async () => {
  if (!auth.currentUser) {
    throw new Error("Please verify OTP again before creating your account.");
  }
  return auth.currentUser.getIdToken(true);
};

const uploadFile = async (
  file: File,
  token: string,
  purpose = "kyc-document"
) => {
  const cacheKey = `${purpose}:${fileCacheKey(file)}`;
  const cached = uploadedFileUrls.current.get(cacheKey);
  if (cached) {
    return cached;
  }

  const prepared = await compressImageForUpload(file);
  const form = new FormData();
  form.append("file", prepared);
  form.append("firebaseIdToken", token);
  form.append("purpose", purpose);

  const response = await fetch("/api/upload", {
    method: "POST",
    body: form,
  });

  const data = await readResponseJson(response);

  const uploadedValue = purpose === "reference-document"
    ? data.referenceDocumentPublicId
    : data.url;
  if (!data.success || !uploadedValue) {
    throw new Error(
      String(data.error || data.message || "File upload failed")
    );
  }

  const url = String(uploadedValue);
  uploadedFileUrls.current.set(cacheKey, url);
  return url;
};
const submitForm = async () => {

  if (submitting) return;

  setSubmitting(true);

  try {
setError("");
showOtpMessage("Preparing your registration...");

    let activeFirebaseIdToken = await refreshRegistrationToken();
    setFirebaseIdToken(activeFirebaseIdToken);

 let aadhaarFrontUrl = "";
let aadhaarBackUrl = "";

let licenseFrontUrl = "";
let licenseBackUrl = "";

let profileUrl = "";

if (aadhaarFrontFile) {
    showOtpMessage("Uploading Aadhaar front...");
    aadhaarFrontUrl = await uploadFile(
      aadhaarFrontFile,
      await refreshRegistrationToken()
    );
}

if (aadhaarBackFile) {
    showOtpMessage("Uploading Aadhaar back...");
    aadhaarBackUrl = await uploadFile(
      aadhaarBackFile,
      await refreshRegistrationToken()
    );
}

if (licenseFrontFile) {
    showOtpMessage("Uploading driving license front...");
    licenseFrontUrl = await uploadFile(
      licenseFrontFile,
      await refreshRegistrationToken()
    );
}

if (licenseBackFile) {
    showOtpMessage("Uploading driving license back...");
    licenseBackUrl = await uploadFile(
      licenseBackFile,
      await refreshRegistrationToken()
    );
}

if (profilePhoto) {
    showOtpMessage("Uploading profile photo...");
    profileUrl = await uploadFile(
      profilePhoto,
      await refreshRegistrationToken()
    );
}

let reference1DocumentPublicId = "";
let reference2DocumentPublicId = "";
if (reference1Document) {
  showOtpMessage("Uploading Reference 1 document securely...");
  reference1DocumentPublicId = await uploadFile(reference1Document, await refreshRegistrationToken(), "reference-document");
}
if (reference2Document) {
  showOtpMessage("Uploading Reference 2 document securely...");
  reference2DocumentPublicId = await uploadFile(reference2Document, await refreshRegistrationToken(), "reference-document");
}

    showOtpMessage("Creating your rider account...");
    activeFirebaseIdToken = await refreshRegistrationToken();
    setFirebaseIdToken(activeFirebaseIdToken);

    const response = await fetch("/api/riders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Evuddy-Client": "web",
      },

      body: JSON.stringify({
        fullName,
        phone,
        email,
        referralCode: referralCode.trim().toUpperCase(),
        phoneVerified: otpVerified,
        firebaseUid: auth.currentUser?.uid || firebaseUid,
firebaseIdToken: activeFirebaseIdToken,

        aadhaarNumber: aadhaar,
        drivingLicense: license,

        aadhaarFrontUrl,

aadhaarBackUrl,

licenseFrontUrl,

licenseBackUrl,

profilePhotoUrl: profileUrl,

        instagramId,
        facebookId,

        comingThrough,
        pickupCityAck,
        riderAgreementAccepted,
        activeRideLocationConsentAccepted,

        reference1Name,
        reference1Phone,
        reference1Address,
        reference1DocumentPublicId,

        reference2Name,
        reference2Phone,
        reference2Address,
        reference2DocumentPublicId,
        currentAddress,
        referenceDataConsentAccepted,
      }),
    });

    const result = await readResponseJson(response);

if (!response.ok) {

  if (
    result.riderExists &&
    result.riderStatus === "Approved"
  ) {

    localStorage.setItem(
      "kebu_rider_phone",
      phone
    );

    if (result.riderId) {
      localStorage.setItem(
        "kebu_rider_id",
        result.riderId
      );
    }

    markRiderPlanReady();
    window.location.href = riderResumeHref();
    return;
  }

  if (
    result.riderExists &&
    result.riderStatus === "Under Review"
  ) {

    if (result.riderId) {
      localStorage.setItem(
        "kebu_rider_id",
        result.riderId
      );
    }

    localStorage.setItem(
      "kebu_rider_phone",
      phone
    );

    setRegisteredRiderId(result.riderId || "");

    setApprovalStatus("Under Review");

    setBookingEnabled(false);

    setSubmitted(true);

    return;
  }

  if (
    result.riderExists &&
    result.riderStatus === "Rejected"
  ) {

    alert(result.message);

    return;
  }

  setError(
    String(result.message || result.errors?.join?.(" ") || "Registration failed.")
  );

  return;
}

localStorage.setItem(
  "kebu_rider_phone",
  phone
);

if (result.data?.riderId) {

  localStorage.setItem(
    "kebu_rider_id",
    result.data.riderId
  );

  setRegisteredRiderId(
    result.data.riderId
  );

}

setApprovalStatus("Under Review");

setBookingEnabled(false);

showOtpMessage(
  "Registration completed successfully."
);

setSubmitted(true);

// Reset registration state

    setStep(6);

setOtp("");

setOtpSent(false);

setConfirmationResult(null);

setOtpVerified(false);

setOtpCooldown(0);

setOtpVerifyAttempts(0);

setOtpSendCount(0);

setFirebaseUid("");

 setFirebaseIdToken("");

  } catch (error) {
  console.error(error);
  const message =
    error instanceof Error ? error.message.trim() : "";
  setError(
    message ||
      "Registration failed. If documents already uploaded, tap Create rider account again."
  );
} finally {
  setSubmitting(false);
}
};

useEffect(() => {
  if (otpCooldown <= 0) return;

  const timer = window.setInterval(() => {
    setOtpCooldown((seconds) => Math.max(seconds - 1, 0));
  }, 1000);

  return () => window.clearInterval(timer);
}, [otpCooldown]);

useEffect(() => {
  return () => {
    if (otpMessageTimeout.current) {
      clearTimeout(otpMessageTimeout.current);
    }
  };
}, []);

const sendOtp = async () => {
  try {
    setError("");
    setOtpMessage("");

    const validPhone = indianMobile(phone);

    if (!phoneRegex.test(validPhone)) {
      setError("Enter a valid 10 digit Indian mobile number.");
      return;
    }

    if (otpVerified) {
      setOtpMessage("Phone Number is already verified");
      return;
    }

    if (otpCooldown > 0) {
      setError(`Please wait ${otpCooldown}s before requesting another OTP.`);
      return;
    }

    if (otpSendCount >= MAX_OTP_SENDS_PER_PHONE) {
      setError("Maximum OTP sends reached for this session. Refresh and try again later.");
      return;
    }

    setPhone(validPhone);
    setOtp("");
    setOtpVerified(false);
    setOtpLoading(true);
    setConfirmationResult(null);

    const reused = await applyExistingFirebaseSession(validPhone);
    if (reused) {
      return;
    }

    resetRecaptcha();

    recaptchaVerifierRef.current = new RecaptchaVerifier(
      auth,
      "recaptcha-container",
      {
        size: "invisible",
        callback: () => {
          setOtpMessage("Security verified. Sending OTP...");
        },
        "expired-callback": () => {
          setError("reCAPTCHA expired. Please send OTP again.");
          resetRecaptcha();
        },
      }
    );

    await recaptchaVerifierRef.current.render();

    const result = await signInWithPhoneNumber(
      auth,
      `+91${validPhone}`,
      recaptchaVerifierRef.current
    );

    setConfirmationResult(result);
    setOtpSent(true);
    setOtp("");
    setOtpCooldown(OTP_COOLDOWN_SECONDS);
    setOtpSendCount((count) => count + 1);
    showOtpMessage("OTP sent successfully.");
  } catch (error) {
    console.error(error);
    setError(getFirebaseOtpErrorMessage(error));
    setConfirmationResult(null);
    resetRecaptcha();
  } finally {
    setOtpLoading(false);
  }
};

const verifyOtp = async () => {
  try {
    setError("");
    setOtpMessage("");

    if (!confirmationResult) {
      setError("Please send OTP first");
      return;
    }

    if (otpVerifyAttempts >= MAX_OTP_VERIFY_ATTEMPTS) {
      setError("Too many wrong OTP attempts. Please resend OTP.");
      resetRecaptcha();
      setConfirmationResult(null);
      return;
    }

    if (!/^[0-9]{6}$/.test(otp)) {
      setError("OTP must be 6 digits");
      return;
    }

    const result = await confirmationResult.confirm(otp);
    const user = result.user;
    const idToken = await user.getIdToken(true);

    setFirebaseUid(user.uid);
    setFirebaseIdToken(idToken);
    setOtpVerified(true);
    setOtpCooldown(0);
    setOtpVerifyAttempts(0);
    // Check whether this phone number is already registered


    try {

  const response = await fetch(
    `/api/riders?phone=${phone}`,
    {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    }
  );

  const data = await response.json();

  if (data.success) {

    localStorage.setItem(
      "kebu_rider_phone",
      phone
    );

    if (data.data.riderId) {

      localStorage.setItem(
        "kebu_rider_id",
        data.data.riderId
      );

      setRegisteredRiderId(
        data.data.riderId
      );

    }

    if (
      data.data.approvalStatus === "Approved" &&
      data.data.bookingEnabled
    ) {
      markRiderPlanReady();
      window.location.href = riderResumeHref();
      return;

    }

    if (
      data.data.approvalStatus === "Under Review"
    ) {

      setApprovalStatus("Under Review");

      setBookingEnabled(false);

      setSubmitted(true);

      return;

    }

    if (
      data.data.approvalStatus === "Rejected"
    ) {

      alert(
        "Your previous registration was rejected. Please contact support."
      );

      return;

    }

  }

} catch (error) {

  console.error(error);

}

showOtpMessage("Phone verified successfully.");
  } catch (error) {
    console.error(error);

    const nextAttempts = otpVerifyAttempts + 1;
    setOtpVerifyAttempts(nextAttempts);
    setOtpVerified(false);

    if (nextAttempts >= MAX_OTP_VERIFY_ATTEMPTS) {
      resetRecaptcha();
      setConfirmationResult(null);
      setError("Too many wrong OTP attempts. Please resend OTP.");
      return;
    }

    setError(
  `Invalid OTP. ${
    MAX_OTP_VERIFY_ATTEMPTS - nextAttempts
  } attempt(s) remaining.`
);
    setOtpMessage("");
  }
};

const validateStep = () => {
  if (step === 1) {
    const validName = cleanName(fullName);
    const validPhone = indianMobile(phone);
    const validEmail = email.trim().toLowerCase();

    if (!nameRegex.test(validName)) {
      setError("Enter a valid full name using letters only");
      return false;
    }

    if (!phoneRegex.test(validPhone)) {
      setError("Enter a valid 10 digit Indian mobile number");
      return false;
    }

    if (!emailRegex.test(validEmail)) {
      setError("Enter a valid email address");
      return false;
    }

    setFullName(validName);
    setPhone(validPhone);
    setEmail(validEmail);
  }

  if (step === 2) {
    if (!otpVerified) {
      setError("Please verify OTP first");
      return false;
    }
  }

  if (step === 3) {
    if (pickupCityAck !== "LUCKNOW") {
      setError(
        pickupCityAck === "OTHER"
          ? "EVUDDY currently accepts new rider registrations for Lucknow pickups only. Select Lucknow only if you plan to collect from a Lucknow hub. Your current location and Aadhaar address may be elsewhere."
          : "Select Lucknow as your intended pickup city to register. Your current location and Aadhaar address may be elsewhere."
      );
      return false;
    }

    const validAadhaar = cleanDigits(aadhaar);
    const validLicense = cleanLicense(license);

    if (!aadhaarRegex.test(validAadhaar)) {
      setError("Aadhaar number must be exactly 12 digits");
      return false;
    }

    if (validLicense && !drivingLicenseRegex.test(validLicense)) {
      setError("Enter a valid Indian driving license number");
      return false;
    }

    setAadhaar(validAadhaar);
    setLicense(validLicense);
  }

  if (step === 4) {
    if (!reference1Name.trim()) {
      setError("Enter Reference Person 1 name to continue.");
      return false;
    }
    if (!reference1Phone.trim()) {
      setError("Enter Reference Person 1 mobile number to continue.");
      return false;
    }
    if (!nameRegex.test(cleanName(reference1Name))) {
      setError("Enter a valid Reference Person 1 name");
      return false;
    }

    if (!phoneRegex.test(cleanDigits(reference1Phone))) {
      setError("Enter a valid Reference Person 1 phone number");
      return false;
    }

    if (reference2Name.trim() && !nameRegex.test(cleanName(reference2Name))) {
      setError("Enter a valid Reference Person 2 name");
      return false;
    }

    if (reference2Phone.trim() && !phoneRegex.test(cleanDigits(reference2Phone))) {
      setError("Enter a valid Reference Person 2 phone number");
      return false;
    }

    const hasReferenceDetails = Boolean(
      reference1Name.trim() || reference1Phone.trim() || reference1Address.trim() ||
      reference2Name.trim() || reference2Phone.trim() || reference2Address.trim()
    );
    if (hasReferenceDetails && !referenceDataConsentAccepted) {
      setError("Confirm that your references agreed to share these details for EVUDDY verification.");
      return false;
    }

    setReference1Name(cleanName(reference1Name));
    setReference1Phone(cleanDigits(reference1Phone));
    setReference2Name(cleanName(reference2Name));
    setReference2Phone(cleanDigits(reference2Phone));
  }

  if (step === 5) {
   if ((reference1Document || reference2Document) && !referenceDataConsentAccepted) {
    setError("Confirm that your references agreed to share these documents for EVUDDY verification.");
    return false;
   }
   if (!aadhaarFrontFile) {
    setError("Please upload Aadhaar Front.");
    return false;
}

if (!aadhaarBackFile) {
    setError("Please upload Aadhaar Back.");
    return false;
}

if (areFilesIdentical(aadhaarFrontFile, aadhaarBackFile)) {

  setError(
    "Aadhaar Front and Aadhaar Back cannot be the same file."
  );

  return false;

}

if (
    !validateSelectedFile(
        aadhaarFrontFile,
        allowedDocumentTypes,
        "Aadhaar Front"
    )
) {
    return false;
}

if (
    !validateSelectedFile(
        aadhaarBackFile,
        allowedDocumentTypes,
        "Aadhaar Back"
    )
) {
    return false;
}

if (
    licenseFrontFile &&
    !validateSelectedFile(
        licenseFrontFile,
        allowedDocumentTypes,
        "Driving License Front"
    )
) {
    return false;
}

if (
  licenseFrontFile &&
  licenseBackFile &&
  areFilesIdentical(
    licenseFrontFile,
    licenseBackFile
  )
) {
  setError(
    "Driving License Front and Back cannot be the same file."
  );

  return false;
}

if (
    licenseBackFile &&
    !validateSelectedFile(
        licenseBackFile,
        allowedDocumentTypes,
        "Driving License Back"
    )
) {
    return false;
}
    if (!profilePhoto) {
      setError("Please upload Profile Photo");
      return false;
    }

    if (!validateSelectedFile(profilePhoto, allowedPhotoTypes, "Profile photo")) {
      return false;
    }

  }

  if (step === 6) {
    if (!riderAgreementAccepted || !activeRideLocationConsentAccepted) {
      setError("Read and accept both the rider responsibility agreement and active-ride location sharing disclosure to submit.");
      return false;
    }
  }

  setError("");
  return true;
};

const isContinueDisabled = step === 2 && !otpVerified;

if (checkingRegistration) {

  return (

    <section
      className="py-16 px-4 bg-white text-center sm:py-40"
    >

      <div className="max-w-xl mx-auto">

        <div
          className="
          w-16
          h-16
          mx-auto
          rounded-full
          border-4
          border-[#FF165E]
          border-t-transparent
          animate-spin
          mb-8
          "
        />

        <h2 className="text-3xl font-black text-[#0A1134]">
          Checking Rider Status...
        </h2>

        <p className="text-gray-500 mt-4">
          Please wait while we verify your account.
        </p>

      </div>

    </section>

  );

}

if (submitted) {
  return (
  <section
    id="rider-registration"
    className="py-16 px-4 bg-gradient-to-b from-white via-[#FFF7FA] to-white sm:py-32"
  >

      <div className="max-w-3xl mx-auto px-6">

        <div className="
        bg-white
        rounded-[40px]
        p-6 md:p-12
        shadow-[0_30px_100px_rgba(255,22,94,0.12)]
        text-center
        border border-[#18B368]/20
        ">

          <div className="text-6xl mb-6 animate-bounce sm:text-8xl">
✅
</div>

          <h2 className="text-3xl font-black text-[#0A1134] mb-4 sm:text-5xl">
            Waiting for admin approval
          </h2>

          <p className="text-[#444] text-lg mb-10">
            Registration submitted. You can book or start Rent to Own only after an admin approves your KYC.
          </p>

          <div className="grid md:grid-cols-3 gap-6 mb-10">

            <div className="bg-[#F0F7F3] rounded-3xl p-6">
              <p className="text-sm text-gray-500 mb-2">
                Reference ID
              </p>

              <h3 className="font-bold text-[#FF165E]">
                {registeredRiderId || "Generating Rider ID..."}
              </h3>
            </div>

            <div className="bg-[#F0F7F3] rounded-3xl p-6">
              <p className="text-sm text-gray-500 mb-2">
                KYC Status
              </p>

              <h3
className={`font-bold ${
approvalStatus==="Approved"
? "text-green-600"
: approvalStatus==="Rejected"
? "text-red-600"
: "text-orange-500"
}`}
>
{approvalStatus}
</h3>
            </div>

            <div className="bg-[#F0F7F3] rounded-3xl p-6">
              <p className="text-sm text-gray-500 mb-2">
                Approval Time
              </p>

              <h3 className="font-bold text-green-600">
                Within 24 Hours
              </h3>
            </div>

            <div className="bg-[#F0F7F3] rounded-3xl p-6">
    <p className="text-sm text-gray-500 mb-2">
        Booking Access
    </p>

    <h3
className={`font-bold ${
bookingEnabled
? "text-green-600"
: "text-red-600"
}`}
>
{bookingEnabled
? "Enabled"
: "Disabled"}
</h3>
</div>

          </div>

          {bookingEnabled ? (

<p className="text-green-700 font-semibold mb-8">

🎉 Congratulations!

Your account has been approved.

You can now book your first bike.

</p>

) : (

<p className="text-[#555] mb-8">

Your documents have been securely submitted.

Our verification team is reviewing your profile.

This page updates automatically after approval.

</p>

)}

          <div className="flex flex-col md:flex-row gap-4 justify-center">

  
  {bookingEnabled ? (

<button

onClick={()=>{
markRiderPlanReady();
window.location.href=riderResumeHref();
}}

className="
px-10
py-4
rounded-2xl
bg-gradient-to-r
from-[#FF165E]
to-[#FF5A8B]
text-white
font-bold
"

>

Book Your First Bike

</button>

) : (

<button

disabled

className="
px-10
py-4
rounded-2xl
bg-gray-300
text-gray-600
font-bold
cursor-not-allowed
"

>

Waiting For Admin Approval

</button>

)}
  <button
    onClick={() => window.location.href = "/"}
    className="
    px-10
    py-4
    rounded-2xl
    border
    border-[#18B368]/25
    text-[#FF165E]
    font-bold
    "
  >
    Return Home
  </button>

</div>

        </div>

      </div>

    </section>
  );
}

  return (
   <section
  id="rider-registration"
  className="evuddy-registration-shell
pt-4
pb-16
lg:pt-8
lg:pb-24
bg-gradient-to-br
from-white
via-[#F7FFFB]
to-[#F2FFF7]
overflow-hidden
"
>
      <div className="max-w-7xl mx-auto px-4 sm:px-6">

        <div className="grid gap-8 lg:grid-cols-[1fr_0.95fr] lg:gap-10 items-start">

          {/* ================= LEFT PREMIUM SECTION ================= */}

<div className="relative hidden lg:block">

  <div
className="
relative
overflow-hidden
rounded-[28px]
h-[300px]
sm:h-[380px]
lg:h-[720px]
lg:rounded-[42px]
bg-[#081C15]
p-0
shadow-[0_40px_120px_rgba(0,0,0,0.18)]
"
>

    <img
      src="/brand/scene-register-kyc.png"
      alt="EVUDDY yellow electric scooter"
      className="h-full w-full object-cover object-center"
      style={{
        width: "100%",
        height: "100%",
        maxWidth: "none",
        maxHeight: "none",
        display: "block",
      }}
    />

    <div className="absolute inset-0 bg-gradient-to-br from-[#081C15]/35 via-[#0B2A20]/20 to-transparent lg:from-[#081C15]/82 lg:via-[#0B2A20]/58 lg:to-[#18B368]/22" />

  </div>

  {/* Premium Logo */}

<div className="absolute top-10 left-8 z-20 hidden lg:block">

  <span
    className="
    inline-flex
    items-center
    rounded-full
    bg-white/10
    backdrop-blur-xl
    border
    border-white/15
    px-4
    py-2
    text-[11px]
    uppercase
    tracking-[0.22em]
    text-green-300
    "
  >
    Smart Electric Mobility
  </span>

  <h2
    className="
    mt-6
    text-[42px]
    font-black
    tracking-tight
    leading-none
    text-white
    "
  >
    EVUDDY
  </h2>

  <p
className="
mt-3
max-w-[240px]
text-[15px]
leading-8
text-white/80
"
>
India's premium electric mobility ecosystem built for riders,
rentals and smart commuting.
</p>

</div>
  
  {/* Reserved for future hero content */}
  {/* Floating Card */}

  <div
className="
hidden
lg:block
absolute
top-16
right-2
w-[170px]
rounded-[28px]
bg-white/10
backdrop-blur-2xl
border
border-white/20
shadow-[0_25px_60px_rgba(0,0,0,.25)]
p-6
z-20
"
>

<div className="flex items-center gap-3">

<div
className="
w-10
h-10
rounded-2xl
bg-gradient-to-br
from-[#22C55E]
to-[#16A34A]
flex
items-center
justify-center
text-white
text-xl
"
>

⚡

</div>

<div>

<p className="text-white text-[24px] font-black leading-none">

24 hrs

</p>

<p className="text-white/70 text-xs uppercase tracking-[0.15em] mt-2">

Average Approval

</p>

</div>

</div>

<div className="mt-5 border-t border-white/10 pt-4">

<p className="text-green-300 text-sm font-medium">

Fast Digital Verification

</p>

</div>

</div>

  <div
className="
hidden
lg:block
absolute
bottom-10
left-6
w-[170px]
rounded-[28px]
bg-white/10
backdrop-blur-2xl
border
border-white/20
shadow-[0_25px_60px_rgba(0,0,0,.25)]
p-5
z-20
"
>

<div className="flex items-center gap-3">

<div
className="
w-10
h-10
rounded-2xl
bg-gradient-to-br
from-[#22C55E]
to-[#16A34A]
flex
items-center
justify-center
text-white
text-lg
"
>

🛡

</div>

<div>

<p className="text-white text-[24px] font-black">

100%

</p>

<p className="text-white/70 text-xs uppercase tracking-[0.15em]">

Secure Registration

</p>

</div>

</div>

<div className="mt-5 border-t border-white/10 pt-4">

<p className="text-green-300 text-sm">

Aadhaar Protected

</p>

</div>

</div>

</div>

          {/* RIGHT FORM */}

          <div>
 <span
  className="
inline-flex
items-center
gap-2
px-5
py-2.5
rounded-full
bg-[#F4FFF8]
border
border-[#22C55E]/20
text-[#16A34A]
font-semibold
shadow-sm
mb-6
"
>
  <span
    className="
w-2.5
h-2.5
rounded-full
bg-[#22C55E]
animate-pulse
"
  />

  Rider Registration
</span>

            <h2
className="
text-[32px]
sm:text-[50px]
md:text-[64px]
leading-[0.95]
font-black
tracking-tight
text-[#0F172A]
"
>
Your ride starts here
</h2>

<h3
className="
mt-3
text-[28px]
sm:text-[38px]
md:text-[52px]
font-black
tracking-tight
bg-gradient-to-r
from-[#16A34A]
via-[#22C55E]
to-[#18B368]
bg-clip-text
text-transparent
"
>
Join EVUDDY
</h3>

<p
className="
mt-6
mb-10
max-w-xl
text-[18px]
leading-8
text-slate-600
"
>
Complete six short steps. You can go back one screen at a time before submitting. Staff then finish the KYC review on the live desk.
</p>

            <div
className="registration-progress-legacy
flex
items-center
justify-between
mb-10
mt-8
overflow-x-auto
rounded-[24px]
bg-white
border
border-slate-200
shadow-sm
px-3
sm:px-6
py-5
"
>

  <div className="flex flex-col items-center">
  <div
className={`
w-14
h-14
rounded-full
flex
items-center
justify-center
font-black
text-lg
transition-all
duration-300
shadow-lg
${
step >= 1
? "bg-gradient-to-br from-[#16A34A] via-[#22C55E] to-[#18B368] text-white scale-110 shadow-[0_12px_35px_rgba(34,197,94,.35)]"
: "bg-slate-200 text-slate-500"
}
`}
>
    1
  </div>

  <span className="text-xs mt-2 text-gray-600 font-medium">
    Personal
  </span>
</div>

  <div className="
flex-1
h-[4px]
rounded-full
bg-slate-200
mx-3
overflow-hidden
">
    <div
className={`
${step >= 2 ? "w-full" : "w-0"}
h-full
bg-gradient-to-r
from-[#16A34A]
via-[#22C55E]
to-[#18B368]
transition-all
duration-500
`}
/>
  </div>

  <div className="flex flex-col items-center">
  <div
className={`
w-14
h-14
rounded-full
flex
items-center
justify-center
font-black
text-lg
transition-all
duration-300
shadow-lg
${
step >= 2
? "bg-gradient-to-br from-[#16A34A] via-[#22C55E] to-[#18B368] text-white scale-110"
: "bg-slate-200 text-slate-500"
}
`}
>
    2
  </div>

  <span className="text-xs mt-2 text-gray-600 font-medium">
    Verify
  </span>
</div>

  <div className="
flex-1
h-[4px]
rounded-full
bg-slate-200
mx-3
overflow-hidden
">
    <div className={`${step >= 3 ? "w-full" : "w-0"} h-full bg-[#22C55E] transition-all duration-500`} />
  </div>

  <div className="flex flex-col items-center">
  <div
className={`
w-14
h-14
rounded-full
flex
items-center
justify-center
font-black
text-lg
transition-all
duration-300
shadow-lg
${
step >= 3
? "bg-gradient-to-br from-[#16A34A] via-[#22C55E] to-[#18B368] text-white scale-110"
: "bg-slate-200 text-slate-500"
}
`}
>
    3
  </div>

  <span className="text-xs mt-2 text-gray-600 font-medium">
    KYC
  </span>
</div>

  <div className="
flex-1
h-[4px]
rounded-full
bg-slate-200
mx-3
overflow-hidden
">
    <div className={`${step >= 4 ? "w-full" : "w-0"} h-full bg-[#22C55E] transition-all duration-500`} />
  </div>

  <div className="flex flex-col items-center">
  <div
className={`
w-14
h-14
rounded-full
flex
items-center
justify-center
font-black
text-lg
transition-all
duration-300
shadow-lg
${
step >= 4
? "bg-gradient-to-br from-[#16A34A] via-[#22C55E] to-[#18B368] text-white scale-110"
: "bg-slate-200 text-slate-500"
}
`}
>
    4
  </div>

  <span className="text-xs mt-2 text-[#0A1134] font-semibold">
    Documents
  </span>
</div>

</div>

            <div className="evuddy-glass-panel mb-8 rounded-3xl p-4 sm:p-5" aria-label={`Registration progress, step ${step} of 6`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-800">Step {step} of 6</p>
                  <p className="mt-1 text-base font-bold text-slate-900">{["Personal details", "Confirm your mobile", "Identity & pickup", "Optional profile", "Upload documents", "Review & consent"][step - 1]}</p>
                </div>
                <span className="rounded-full bg-white/75 px-3 py-1.5 text-xs font-semibold text-slate-600">{step === 6 ? "Last step" : `${6 - step} steps left`}</span>
              </div>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-200/80">
                <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-green-500 to-teal-400 transition-[width] duration-500" style={{ width: `${(step / 6) * 100}%` }} />
              </div>
              <div className="mt-3 hidden grid-cols-6 gap-2 sm:grid">
                {["Personal", "Mobile", "Identity", "Profile", "Documents", "Consent"].map((label, index) => (
                  <span key={label} className={`text-center text-[11px] font-semibold ${step >= index + 1 ? "text-emerald-800" : "text-slate-400"}`}>{step > index + 1 ? <Check size={12} className="mx-auto" /> : null}{label}</span>
                ))}
              </div>
            </div>

            {/* FORM CARD */}

            <div className="evuddy-glass-panel relative overflow-hidden rounded-[32px] border border-white/70 bg-white/75 p-4 shadow-[0_35px_90px_rgba(15,23,42,0.10)] backdrop-blur-2xl transition-all duration-300 sm:rounded-[40px] sm:p-8 md:p-10">
              {step === 1 && (
                <>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#1F6B4A]">
                    Personal · Step 1 of 6
                  </p>
                  <h3 className="font-display mt-2 text-3xl font-medium tracking-[-0.03em] text-[#1C1917] sm:text-4xl">
                    Personal Information
                  </h3>
                  <p className="mt-3 mb-6 text-sm leading-6 text-[#5C635E]">
                    Tap the mic to speak. We&apos;ll send an OTP to this number.
                  </p>
                  <div className="mb-6 rounded-full bg-[#EAF7EF] px-4 py-3 text-[13px] font-medium text-[#146C3A]">
                    Connected to evuddy.com — rider records use the live API.
                  </div>
                  <div className="space-y-5">
                    <SpeakAllButton
                      onParsed={(parts) => {
                        if (parts.name) {
                          setFullName(parts.name);
                          setError("");
                        }
                        if (parts.phone) {
                          setPhone(parts.phone);
                          setError("");
                        }
                        if (parts.email) {
                          setEmail(parts.email);
                          setError("");
                        }
                      }}
                    />
                    <VoiceField
                      label="Full name *"
                      value={fullName}
                      onChange={(value) => {
                        setFullName(value);
                        setError("");
                      }}
                      placeholder="As on Aadhaar · or tap the mic"
                    />
                    <VoiceField
                      label="Mobile number *"
                      type="tel"
                      inputMode="numeric"
                      numeric
                      leading={
                        <>
                          <span>🇮🇳</span> +91
                        </>
                      }
                      value={phone}
                      onChange={(next) => {
                        setPhone(next);
                        const digits = indianMobile(next);
                        const sessionPhone = indianMobile(auth.currentUser?.phoneNumber || "");
                        if (sessionPhone && digits === sessionPhone && phoneRegex.test(sessionPhone)) {
                          void applyExistingFirebaseSession(digits);
                          return;
                        }
                        setOtp("");
                        setOtpSent(false);
                        setOtpVerified(false);
                        setConfirmationResult(null);
                        setOtpMessage("");
                        setError("");
                        setOtpSendCount(0);
                        setOtpVerifyAttempts(0);
                        if (recaptchaVerifierRef.current) {
                          recaptchaVerifierRef.current.clear();
                          recaptchaVerifierRef.current = null;
                        }
                      }}
                      placeholder="10-digit mobile · or speak"
                    />
                    <VoiceField
                      label="Email *"
                      type="email"
                      value={email}
                      onChange={(value) => {
                        setEmail(value);
                        setError("");
                      }}
                      placeholder='name@email.com · say "at" and "dot"'
                    />
                    <label className="block">
                      <span className="mb-2 block text-sm font-semibold text-slate-700">Referral code <span className="font-normal text-slate-400">(optional)</span></span>
                      <input
                        autoComplete="off"
                        maxLength={16}
                        value={referralCode}
                        onChange={(event) => {
                          setReferralCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16));
                          setError("");
                        }}
                        placeholder="Enter the code shared by your EVUDDY rider"
                        className={PREMIUM_FIELD}
                      />
                      <span className="mt-1 block text-xs text-slate-500">Referral rewards are for new riders after approved KYC/onboarding and seven paid ride days.</span>
                    </label>
                    <ComingThroughChips
                      value={comingThrough}
                      onChange={(value) => {
                        setComingThrough(value);
                        setError("");
                      }}
                    />
                  </div>
                </>
              )}

              {step === 2 && (
  <>
  
    <div className="rider-verify-heading">
      <span className="rider-verify-icon" aria-hidden="true"><Smartphone size={25} /></span>
      <div>
        <p className="rider-verify-kicker">EVUDDY · Account verification</p>
        <h3 className="rider-otp-title">Confirm your mobile</h3>
      </div>
    </div>

    <p
className="
text-[16px]
text-slate-500
mb-8
leading-7
"
>
Enter the 6-digit code sent to your mobile. It may appear automatically above your keyboard.
</p>

    <div className="space-y-5">
      <section className="rider-verify-number flex items-center gap-4 rounded-2xl p-4" aria-label="Mobile number to verify">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800"><Smartphone size={20} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Confirm your number</p>
          <p className="mt-1 truncate text-base font-bold text-slate-900">+91 {phone}</p>
          <p className="mt-1 text-xs text-slate-500">We use this number for ride updates and account access.</p>
        </div>
        <button type="button" onClick={() => { setStep(1); setOtp(""); setOtpSent(false); setOtpVerified(false); setConfirmationResult(null); }} className="shrink-0 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-bold text-slate-700 transition hover:border-emerald-300 hover:text-emerald-800">Edit</button>
      </section>
      <div id="recaptcha-container"></div>

      <input
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label="Six-digit verification code"
        maxLength={6}
        disabled={otpVerified}
        placeholder="•  •  •  •  •  •"
        value={otp}
        onChange={(e) => {
          setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
          setError("");
          setOtpMessage("");
        }}
        className={`${PREMIUM_FIELD} rider-otp-input`}
      />

      <button
        type="button"
        onClick={sendOtp}
        disabled={otpLoading || otpVerified || otpCooldown > 0 || otpSendCount >= MAX_OTP_SENDS_PER_PHONE}
        className={PREMIUM_BTN}
      >
        {otpLoading
  ? "Sending OTP..."
  : otpCooldown > 0
  ? `Resend OTP in ${otpCooldown}s`
  : otpSent
  ? "Resend OTP"
  : "Send OTP"}
      </button>

      {otpVerified ? (
  <div
    className="rider-otp-verified"
  >
    ✓ Phone Number Verified
  </div>
) : (
  otpSent && (
    <button
      type="button"
      onClick={verifyOtp}
      disabled={otpLoading}
      className={`${PREMIUM_BTN} rider-otp-verify-button`}
    >
      Verify OTP
    </button>
  )
)}

      {otpMessage && (
  <div className="
  p-4
  rounded-xl
  bg-green-50
  border
  border-green-200
  text-green-700
  font-semibold
  ">
    {otpMessage}
  </div>
      )}
      </div>
      </>
              )}
            

              {step === 3 && (
                <>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#1F6B4A]">
                    KYC · Step 3 of 6
                  </p>
                  <h3 className="font-display mt-2 mb-6 text-3xl font-medium tracking-[-0.03em] text-[#1C1917]">
                    Identity & pickup
                  </h3>

                  <div className="space-y-5">
                    <fieldset className="rounded-2xl border border-[#18B368]/25 bg-[#F4FAF7] px-4 py-4">
                      <legend className="px-1 text-sm font-semibold text-[#0F172A]">
                        Where do you plan to pick up? (required)
                      </legend>
                      <p className="mt-1 text-xs leading-5 text-[#5C635E]">
                        New rider registration is currently for <strong>Lucknow</strong> pickups.
                        You can register while elsewhere if you plan to collect from a Lucknow hub;
                        your Aadhaar address does not need to be in Lucknow.
                      </p>
                      <div className="mt-3 space-y-2">
                        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-transparent bg-white px-3 py-3 has-[:checked]:border-[#18B368]">
                          <input
                            type="radio"
                            name="pickupCityAck"
                            value="LUCKNOW"
                            checked={pickupCityAck === "LUCKNOW"}
                            onChange={() => {
                              setPickupCityAck("LUCKNOW");
                              setError("");
                            }}
                            className="mt-1"
                          />
                          <span className="text-sm text-[#0F172A]">
                            I plan to pick up my EV from a <strong>Lucknow, Uttar Pradesh</strong> hub
                          </span>
                        </label>
                        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-transparent bg-white px-3 py-3 has-[:checked]:border-[#18B368]">
                          <input
                            type="radio"
                            name="pickupCityAck"
                            value="OTHER"
                            checked={pickupCityAck === "OTHER"}
                            onChange={() => {
                              setPickupCityAck("OTHER");
                              setError("");
                            }}
                            className="mt-1"
                          />
                          <span className="text-sm text-[#0F172A]">
                            I plan to pick up in another city (new registrations are not open there yet)
                          </span>
                        </label>
                      </div>
                    </fieldset>
                    <VoiceField
                      label="Aadhaar number *"
                      inputMode="numeric"
                      autoComplete="off"
                      maxDigits={12}
                      maxLength={12}
                      value={aadhaar}
                      onChange={(value) => {
                        setAadhaar(value.replace(/\D/g, "").slice(0, 12));
                        setError("");
                      }}
                      placeholder="12-digit Aadhaar · or tap the mic"
                    />
                    <VoiceField
                      label="Driving licence (optional)"
                      autoComplete="off"
                      autoCapitalize="characters"
                      maxLength={16}
                      value={license}
                      onChange={(value) => {
                        setLicense(value.toUpperCase());
                        setError("");
                      }}
                      placeholder="e.g. MH1420110062821"
                    />
                  </div>
                </>
              )}

              {step === 4 && (
                <>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-800">Profile · Step 4 of 6</p>
                  <h3 className="font-display mt-2 text-3xl font-medium tracking-[-0.03em] text-slate-900 sm:text-4xl">Optional profile details</h3>
                  <p className="mb-6 mt-3 text-sm leading-6 text-slate-600">These details are optional. Add them now or leave them blank and continue.</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <VoiceField label="Instagram (optional)" maxLength={100} value={instagramId} onChange={(value) => setInstagramId(value.slice(0, 100))} placeholder="Instagram ID" />
                    <VoiceField label="Facebook (optional)" maxLength={100} value={facebookId} onChange={(value) => setFacebookId(value.slice(0, 100))} placeholder="Facebook ID" />
                    <VoiceField label="Current address (optional)" maxLength={500} value={currentAddress} onChange={(value) => setCurrentAddress(value.slice(0, 500))} placeholder="Where you currently live" />
                    <VoiceField label="Reference 1 name (required)" value={reference1Name} onChange={setReference1Name} placeholder="Full name" />
                    <VoiceField label="Reference 1 phone (required)" type="tel" numeric inputMode="numeric" value={reference1Phone} onChange={setReference1Phone} placeholder="10-digit mobile" />
                    <VoiceField label="Reference 1 home address (optional)" maxLength={500} value={reference1Address} onChange={(value) => setReference1Address(value.slice(0, 500))} placeholder="Reference 1 address" />
                    <VoiceField label="Reference 2 name (optional)" value={reference2Name} onChange={setReference2Name} placeholder="Full name" />
                    <VoiceField label="Reference 2 phone (optional)" type="tel" numeric inputMode="numeric" value={reference2Phone} onChange={setReference2Phone} placeholder="10-digit mobile" />
                    <VoiceField label="Reference 2 home address (optional)" maxLength={500} value={reference2Address} onChange={(value) => setReference2Address(value.slice(0, 500))} placeholder="Reference 2 address" />
                  </div>
                  <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-sm leading-6 text-slate-700">
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-emerald-600" checked={referenceDataConsentAccepted} onChange={(event) => setReferenceDataConsentAccepted(event.target.checked)} />
                    <span>If I provide reference details or documents, I have their permission to share them with EVUDDY for rider verification. EVUDDY will limit reference document access to authorized KYC staff.</span>
                  </label>
                </>
              )}

              {step === 5 && (
                <>
                  <h3
className="
text-[34px]
font-black
tracking-tight
text-[#0F172A]
mb-5
"
>
                    Upload Documents
                  </h3>

                  <p
className="
text-[16px]
text-slate-500
mb-8
leading-7
"
>
                    Step 5 of 6
</p>

                  <p className="-mt-4 mb-6 rounded-xl border border-sky-100 bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-900">
                    Helpdesk compares the name and Aadhaar number you entered with these uploaded documents before KYC approval. This is a manual document check, not an automated UIDAI verification.
                  </p>

                  <p className="mb-5 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-950">Reference documents are optional. Uploaded reference images are stored as authenticated files and can be opened only through the authorized KYC dashboard.</p>

                  <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-6">
                    <RegistrationDocumentPicker
                      title="Aadhaar Front"
                      icon="📄"
                      required
                      allowPdf
                      file={aadhaarFrontFile}
                      onSelect={(file) =>
                        selectValidatedFile(
                          file,
                          setAadhaarFrontFile,
                          allowedDocumentTypes,
                          "Aadhaar Front"
                        )
                      }
                      onClear={() => setAadhaarFrontFile(null)}
                    />
                    <RegistrationDocumentPicker
                      title="Aadhaar Back"
                      icon="📄"
                      required
                      allowPdf
                      file={aadhaarBackFile}
                      onSelect={(file) =>
                        selectValidatedFile(
                          file,
                          setAadhaarBackFile,
                          allowedDocumentTypes,
                          "Aadhaar Back"
                        )
                      }
                      onClear={() => setAadhaarBackFile(null)}
                    />
                    <RegistrationDocumentPicker
                      title="Driving License Front"
                      icon="🪪"
                      optional
                      allowPdf
                      file={licenseFrontFile}
                      onSelect={(file) =>
                        selectValidatedFile(
                          file,
                          setLicenseFrontFile,
                          allowedDocumentTypes,
                          "Driving license front"
                        )
                      }
                      onClear={() => setLicenseFrontFile(null)}
                    />
                    <RegistrationDocumentPicker
                      title="Driving License Back"
                      icon="🪪"
                      optional
                      allowPdf
                      file={licenseBackFile}
                      onSelect={(file) =>
                        selectValidatedFile(
                          file,
                          setLicenseBackFile,
                          allowedDocumentTypes,
                          "Driving license Back"
                        )
                      }
                      onClear={() => setLicenseBackFile(null)}
                    />
                    <RegistrationDocumentPicker
                      title="Profile Photo"
                      icon="📷"
                      required
                      photoOnly
                      hint="Passport-size photo — camera or gallery"
                      file={profilePhoto}
                      onSelect={(file) =>
                        selectValidatedFile(
                          file,
                          setProfilePhoto,
                          allowedPhotoTypes,
                          "Profile photo"
                        )
                      }
                      onClear={() => setProfilePhoto(null)}
                    />
                    <RegistrationDocumentPicker
                      title="Reference 1 document"
                      icon="🗂️"
                      optional
                      photoOnly
                      file={reference1Document}
                      onSelect={(file) => selectValidatedFile(file, setReference1Document, allowedPhotoTypes, "Reference 1 document")}
                      onClear={() => setReference1Document(null)}
                    />
                    <RegistrationDocumentPicker
                      title="Reference 2 document"
                      icon="🗂️"
                      optional
                      photoOnly
                      file={reference2Document}
                      onSelect={(file) => selectValidatedFile(file, setReference2Document, allowedPhotoTypes, "Reference 2 document")}
                      onClear={() => setReference2Document(null)}
                    />
                  </div>
                </>
              )}

              {step === 6 && (
                <>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-800">Final step · 6 of 6</p>
                  <h3 className="font-display mt-2 text-3xl font-medium tracking-[-0.03em] text-slate-900 sm:text-4xl">Review & consent</h3>
                  <p className="mb-6 mt-3 text-sm leading-6 text-slate-600">Read the notices and confirm your choices before sending the registration for review.</p>
                  <div className="mt-6 space-y-3">
                    <section className="evuddy-glass-panel rounded-2xl border-amber-200/80 bg-amber-50/60 p-4">
                      <details className="mb-3">
                        <summary className="cursor-pointer text-sm font-bold text-slate-900">Read rider responsibility agreement</summary>
                        <p className="mt-3 text-sm leading-6 text-slate-700">{RIDER_AGREEMENT_TEXT}</p>
                        <p className="mt-2 text-xs leading-5 text-slate-500">This draft should be reviewed by EVUDDY’s Indian counsel before being treated as a final enforceable contract.</p>
                      </details>
                      <label className="flex cursor-pointer items-start gap-3 text-sm leading-6 text-slate-800">
                        <input type="checkbox" className="mt-1 h-4 w-4 accent-emerald-600" checked={riderAgreementAccepted} onChange={(event) => setRiderAgreementAccepted(event.target.checked)} />
                        <span>I have read and accept the rider responsibility agreement. My name and acceptance time will be saved with my KYC record.</span>
                      </label>
                    </section>
                    <section className="evuddy-glass-panel rounded-2xl border-sky-200/80 bg-sky-50/60 p-4">
                      <details className="mb-3">
                        <summary className="cursor-pointer text-sm font-bold text-slate-900">Read active-ride location sharing notice</summary>
                        <p className="mt-3 text-sm leading-6 text-slate-700">{ACTIVE_RIDE_LOCATION_CONSENT_TEXT}</p>
                      </details>
                      <label className="flex cursor-pointer items-start gap-3 text-sm leading-6 text-slate-800">
                        <input type="checkbox" className="mt-1 h-4 w-4 accent-emerald-600" checked={activeRideLocationConsentAccepted} onChange={(event) => setActiveRideLocationConsentAccepted(event.target.checked)} />
                        <span>I understand and consent to phone GPS sharing only during an active rental ride. The app will ask for device location permission before the ride starts.</span>
                      </label>
                    </section>
                  </div>
                </>
              )}

              {error && (
  <div className="mb-4 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 font-semibold">
    {error}
  </div>
)}

              <div className="flex justify-between mt-8">

                {step > 1 ? (
                  <button
                    onClick={() => setStep(step - 1)}
                    className="inline-flex min-h-12 items-center gap-2 rounded-2xl border border-white/70 bg-white/70 px-5 text-sm font-bold text-slate-700 shadow-sm backdrop-blur transition hover:-translate-x-0.5 hover:border-emerald-300 hover:text-emerald-800"
                  >
                    <ArrowLeft size={17} /> Back one step
                  </button>
                ) : (
                  <div />
                )}

                {step < 6 ? (
                  <button
  type="button"
  disabled={isContinueDisabled}
  onClick={() => {
    if (isContinueDisabled) {
      setError("Please verify OTP first");
      return;
    }

    if (validateStep()) {
      setStep(step + 1);
    }
  }}
  className={`${PREMIUM_BTN} w-auto min-w-[200px] px-8 ${
    isContinueDisabled ? "opacity-50" : ""
  }`}
>
  {step === 1 ? "Continue" : step === 2 ? "Continue to identity" : step === 3 ? "Continue to profile" : step === 4 ? "Continue to documents" : "Continue to consent"}
  <ArrowRight size={17} className="ml-2 inline" />
</button>
                ) : (
                  <button
                  disabled={submitting}
  onClick={() => {

    if(validateStep()){
      submitForm();
    }

  }}
  className="
px-8
py-3
rounded-xl
bg-gradient-to-r
from-[#16A34A]
via-[#22C55E]
to-[#18B368]
text-white
font-bold
shadow-lg
transition-all
duration-300
disabled:opacity-50
disabled:cursor-not-allowed
disabled:scale-100
hover:scale-[1.03]
hover:shadow-[0_20px_50px_rgba(34,197,94,.35)]
"
>
  {submitting ? "Creating Rider Account..." : "Submit Registration"}
</button>
                )}

              </div>

            </div>

            <div className="flex flex-wrap gap-4 mt-8">

  <div className="
px-6
py-3
rounded-full
bg-white
border
border-[#DCFCE7]
text-[#16A34A]
text-sm
font-semibold
shadow-sm
transition-all
duration-300
hover:-translate-y-1
hover:shadow-lg
">
    ✓ Aadhaar Protected
  </div>

  <div className="
px-6
py-3
rounded-full
bg-white
border
border-[#DCFCE7]
text-[#16A34A]
text-sm
font-semibold
shadow-sm
transition-all
duration-300
hover:-translate-y-1
hover:shadow-lg
">
    ✓ Secure Registration
  </div>

  <div className="
px-6
py-3
rounded-full
bg-white
border
border-[#DCFCE7]
text-[#16A34A]
text-sm
font-semibold
shadow-sm
transition-all
duration-300
hover:-translate-y-1
hover:shadow-lg
">
    ✓ Verified Platform
  </div>

</div>

          </div>

        </div>

      </div>

    </section>
  );
}
