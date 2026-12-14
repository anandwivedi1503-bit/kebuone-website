"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { CheckCircle2, FileText, ShieldCheck } from "lucide-react";

import { auth } from "@/lib/firebase";
import { notifyBrowser } from "@/lib/notifyBrowser";
import { gstBreakdownInclusive, money } from "@/lib/gst";
import {
  COMPANY_SECURITY_DEPOSIT,
  RTO_PLAN,
  rtoContractValue,
  rtoDailyRate,
  rtoInstallment,
  rtoTenureMonths,
} from "@/lib/rentalPlans";
import { PREMIUM_BTN, PREMIUM_FIELD, VoiceArea, VoiceField } from "../FormVoice/FormVoiceDock";
import RideReviewCard from "../RideReview/RideReviewCard";
import RideSwipeControl from "../BikeBooking/RideSwipeControl";
import RiderComplaintTicket from "../BikeBooking/RiderComplaintTicket";
import {
  shouldAutoResumeOpenBooking,
  loadRtoDraft,
  clearRiderBookingLock,
  markRiderBookingLock,
  rememberRiderProfile,
  saveRtoDraft,
  setChosenPlan,
  syncPlanFromActiveBooking,
} from "@/lib/riderPlanGate";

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
  registrationNumber?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  rentToOwnDailyRate?: number;
  rentToOwnMonths?: number;
  securityDeposit?: number;
  batteryPercentage?: number;
  currentHub?: string;
  vehicleStatus?: string;
};

type Hub = {
  hubName?: string;
  hubCode?: string;
  hubLocation?: string;
  city?: string;
};

const nameRegex = /^[A-Za-z][A-Za-z\s'.-]{2,79}$/;
const phoneRegex = /^[6-9]\d{9}$/;
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NOMINEE_RELATIONS = [
  "Spouse",
  "Father",
  "Mother",
  "Son",
  "Daughter",
  "Brother",
  "Sister",
  "Other",
];

const formatINR = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);

const normalizeText = (value: unknown) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const inputClass = PREMIUM_FIELD;

export default function RentToOwnBooking() {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(() => loadRtoDraft()?.step || 1);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [cities, setCities] = useState<{ cityName: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [riderName, setRiderName] = useState("");
  const [riderPhone, setRiderPhone] = useState("");
  const [riderEmail, setRiderEmail] = useState(() => loadRtoDraft()?.riderEmail || "");
  const [riderId, setRiderId] = useState("");
  const [firebaseIdToken, setFirebaseIdToken] = useState("");
  const [walletAvailable, setWalletAvailable] = useState(0);

  const [city, setCity] = useState(() => loadRtoDraft()?.city || "");
  const [hub, setHub] = useState(() => loadRtoDraft()?.hub || "");
  const [selectedBike, setSelectedBike] = useState(() => loadRtoDraft()?.selectedBike || "");
  const [occupation, setOccupation] = useState(() => loadRtoDraft()?.occupation || "");
  const [guardianName, setGuardianName] = useState(() => loadRtoDraft()?.guardianName || "");
  const [nomineeName, setNomineeName] = useState(() => loadRtoDraft()?.nomineeName || "");
  const [nomineeRelation, setNomineeRelation] = useState(() => loadRtoDraft()?.nomineeRelation || "");
  const [emergencyPhone, setEmergencyPhone] = useState(() => loadRtoDraft()?.emergencyPhone || "");
  const [address, setAddress] = useState(() => loadRtoDraft()?.address || "");
  const [agreed, setAgreed] = useState(() => Boolean(loadRtoDraft()?.agreed));
  const [bookingId, setBookingId] = useState("");
  const [bookingMongoId, setBookingMongoId] = useState("");
  const [certificateNumber, setCertificateNumber] = useState("");
  const [pendingAmount, setPendingAmount] = useState(0);
  const [pickupOtp, setPickupOtp] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [rideStatus, setRideStatus] = useState("");
  const [pickupOtpVerified, setPickupOtpVerified] = useState(false);
  const [rideSwipeBusy, setRideSwipeBusy] = useState(false);
  const [rtoReview, setRtoReview] = useState<{
    reviewId?: string;
    stars?: number;
    status?: string;
    staffReply?: string;
    comment?: string;
  } | null>(null);
  const rtoDraftHydrated = useRef(true);

  const currentBike = vehicles.find((bike) => bike.vehicleId === selectedBike);
  const dailyRate = rtoDailyRate();
  const tenureMonths = rtoTenureMonths(currentBike?.rentToOwnMonths);
  const installment = rtoInstallment();
  const contractValue = rtoContractValue(undefined, tenureMonths);
  const tax = gstBreakdownInclusive(installment);
  const securityDeposit = COMPANY_SECURITY_DEPOSIT;
  const payableAmount = tax.totalWithGst + securityDeposit;

  const filteredHubs = useMemo(() => {
    if (!city) return [];
    return hubs.filter((item) => normalizeText(item.city) === normalizeText(city));
  }, [city, hubs]);

  const selectedHub = hubs.find(
    (item) => normalizeText(item.hubCode) === normalizeText(hub)
  );

  const availableBikes = vehicles.filter((bike) => {
    const status = normalizeText(bike.vehicleStatus);
    return status === "available" || status === "";
  });

  const selectedHubKeys = [
    selectedHub?.hubCode,
    selectedHub?.hubName,
    selectedHub?.hubLocation,
    hub,
  ]
    .map(normalizeText)
    .filter(Boolean);

  const bikes = availableBikes.filter((bike) => {
    if (selectedHubKeys.length === 0) return false;
    const bikeHub = normalizeText(bike.currentHub);
    return selectedHubKeys.some(
      (hubKey) =>
        bikeHub === hubKey ||
        bikeHub.includes(hubKey) ||
        hubKey.includes(bikeHub)
    );
  });

  const loadData = async (selectedCity = "", silent = false) => {
    try {
      if (!silent) setLoading(true);
      const hubUrl = selectedCity
        ? `/api/hubs?city=${encodeURIComponent(selectedCity)}`
        : "/api/hubs";
      const [vehicleRes, cityRes, hubRes] = await Promise.all([
        fetch("/api/vehicles"),
        fetch("/api/cities"),
        fetch(hubUrl),
      ]);
      const vehicleData = await vehicleRes.json();
      const cityData = await cityRes.json();
      const hubData = await hubRes.json();
      if (vehicleData.success) setVehicles(vehicleData.data || []);
      if (cityData.success) setCities(cityData.data || []);
      if (hubData.success) setHubs(hubData.data || []);
    } catch {
      if (!silent) setError("Unable to load Rent to Own data.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (!firebaseIdToken || !bookingId) return;
    let cancelled = false;
    fetch("/api/reviews/mine", {
      headers: { Authorization: `Bearer ${firebaseIdToken}` },
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled || !json.success) return;
        const found = (json.data || []).find(
          (row: { bookingId?: string }) => row.bookingId === bookingId
        );
        if (found) setRtoReview(found);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [firebaseIdToken, bookingId]);

  useEffect(() => {
    if (!rtoDraftHydrated.current) return;
    if (step >= 4 && bookingId) {
      saveRtoDraft({
        step: 4,
        city,
        hub,
        selectedBike,
        occupation,
        guardianName,
        nomineeName,
        nomineeRelation,
        emergencyPhone,
        address,
        agreed,
        riderEmail,
        securityDeposit,
      });
      markRiderBookingLock();
      setChosenPlan("rto");
      return;
    }
    saveRtoDraft({
      step,
      city,
      hub,
      selectedBike,
      occupation,
      guardianName,
      nomineeName,
      nomineeRelation,
      emergencyPhone,
      address,
      agreed,
      riderEmail,
      securityDeposit,
    });
  }, [
    step,
    city,
    hub,
    selectedBike,
    occupation,
    guardianName,
    nomineeName,
    nomineeRelation,
    emergencyPhone,
    address,
    agreed,
    riderEmail,
    securityDeposit,
    bookingId,
  ]);

  useEffect(() => {
    if (city) void loadData(city);
  }, [city]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (step > 1) return;
      void loadData(city, true);
    }, 12000);
    return () => window.clearInterval(timer);
  }, [city, step]);

  useEffect(() => {
    if (step !== 4 || !firebaseIdToken) return;
    const tick = async () => {
      try {
        const mineRes = await fetch("/api/bookings/mine", {
          headers: { Authorization: `Bearer ${firebaseIdToken}` },
          cache: "no-store",
        });
        const mineData = await mineRes.json();
        const active = mineData.data;
        if (!mineData.success || !active?._id) return;
        setRideStatus(String(active.rideStatus || ""));
        setPickupOtpVerified(Boolean(active.pickupOTPVerified));
        if (active.pickupOTP) setPickupOtp(String(active.pickupOTP));
        setPendingAmount(Number(active.pendingAmount || 0));
        setPaymentSuccess(Number(active.pendingAmount || 0) <= 0.009);
      } catch {
        // Keep the current payment screen if refresh fails.
      }
    };
    void tick();
    const interval = window.setInterval(() => void tick(), 8000);
    return () => window.clearInterval(interval);
  }, [step, firebaseIdToken]);

  useEffect(() => {
    if (!auth?.app) return;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user?.phoneNumber) return;
      const token = await user.getIdToken();
      const phone = user.phoneNumber.replace(/\D/g, "").slice(-10);
      setFirebaseIdToken(token);
      setRiderPhone(phone);
      const res = await fetch(`/api/riders?phone=${phone}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        setRiderName(data.data.fullName || "");
        setRiderId(data.data.riderId || "");
        setRiderEmail(data.data.email || "");
        setWalletAvailable(Number(data.data.walletAvailable ?? data.data.walletBalance ?? 0));
        rememberRiderProfile({
          riderId: data.data.riderId,
          phone,
          name: data.data.fullName,
        });
      }
      try {
        const mineRes = await fetch("/api/bookings/mine", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const mineData = await mineRes.json();
        const active = mineData.data;
        if (mineData.success && shouldAutoResumeOpenBooking(active)) {
          if (String(active.rentalMode || "") !== "Rent To Own") {
            syncPlanFromActiveBooking(String(active.rentalMode || "Daily"));
            window.location.replace("/book-bike?flow=rental&resume=1");
            return;
          }
          syncPlanFromActiveBooking("Rent To Own");
          setBookingId(String(active.bookingId || ""));
          setBookingMongoId(String(active._id));
          setCertificateNumber(String(active.rtoCertificateNumber || ""));
          setPendingAmount(Number(active.pendingAmount || 0));
          setPickupOtp(String(active.pickupOTP || ""));
          setRideStatus(String(active.rideStatus || ""));
          setPickupOtpVerified(Boolean(active.pickupOTPVerified));
          setPaymentSuccess(Number(active.pendingAmount || 0) <= 0.009);
          setCity(String(active.pickupCity || city || ""));
          setHub(String(active.startHub || active.pickupHubName || ""));
          setSelectedBike(String(active.vehicleId || ""));
          setStep(4);
        } else {
          setStep((current) => (current === 4 && !bookingId ? 1 : current));
        }
      } catch {
        // Draft restore still covers the application steps.
      }
    });
    return () => unsubscribe();
  }, []);

  const validateApplication = () => {
    if (!currentBike) return "Select a scooter.";
    if (!emailRegex.test(riderEmail.trim())) return "Enter a valid email address.";
    if (occupation.trim().length < 2) return "Enter your occupation.";
    if (!nameRegex.test(guardianName.trim())) return "Enter father / guardian full name.";
    if (!nameRegex.test(nomineeName.trim())) return "Enter a valid nominee name.";
    if (!NOMINEE_RELATIONS.includes(nomineeRelation)) return "Select nominee relation.";
    if (!phoneRegex.test(emergencyPhone)) return "Enter a valid 10-digit emergency mobile number.";
    if (emergencyPhone === riderPhone) return "Emergency contact must be different from your number.";
    if (address.trim().length < 12) return "Enter your full permanent address.";
    if (!agreed) return "Please accept the ownership agreement.";
    return "";
  };

  const goToReview = (event: FormEvent) => {
    event.preventDefault();
    const nextError = validateApplication();
    if (nextError) {
      setError(nextError);
      return;
    }
    setError("");
    setStep(3);
  };

  const createBooking = async (event: FormEvent) => {
    event.preventDefault();
    const nextError = validateApplication();
    if (nextError) {
      setError(nextError);
      return;
    }

    setSaving(true);
    setError("");
    try {
      const token = firebaseIdToken || (await auth.currentUser?.getIdToken()) || "";
      const bookingRes = await fetch("/api/bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookingRequestId: crypto.randomUUID(),
          userName: riderName,
          userPhone: riderPhone,
          riderId,
          vehicleId: currentBike?.vehicleId,
          startHub: selectedHub?.hubCode || currentBike?.currentHub || hub,
          pickupHubName: selectedHub?.hubName || hub,
          hubAliases: [
            selectedHub?.hubName,
            selectedHub?.hubCode,
            selectedHub?.hubLocation,
            hub,
            currentBike?.currentHub,
          ].filter(Boolean),
          city,
          pickupCity: city,
          rentalMode: "Rent To Own",
          firebaseIdToken: token,
          rtoNomineeName: nomineeName.trim(),
          rtoNomineeRelation: nomineeRelation,
          rtoGuardianName: guardianName.trim(),
          rtoEmergencyPhone: emergencyPhone,
          rtoEmail: riderEmail.trim(),
          rtoPermanentAddress: address.trim(),
          rtoOccupation: occupation.trim(),
          rtoAgreementAccepted: true,
          securityDeposit,
        }),
      });
      const bookingData = await bookingRes.json();
      if (!bookingData.success) {
        setError(bookingData.errors?.join(" ") || bookingData.message || "Could not start Rent to Own.");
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
      setCertificateNumber(bookingData.data.rtoCertificateNumber || "");
      setPendingAmount(Number(bookingData.data.pendingAmount || payableAmount));
      setMessage("Agreement saved. Pay today’s GST-included fare plus the refundable deposit to activate Rent to Own.");
      setStep(4);
    } catch {
      setError("Could not create the Rent to Own booking.");
    } finally {
      setSaving(false);
    }
  };

  const handleExpiredReservation = (message = "") => {
    clearRiderBookingLock();
    setBookingId("");
    setBookingMongoId("");
    setCertificateNumber("");
    setPendingAmount(0);
    setPickupOtp("");
    setPaymentSuccess(false);
    setRideStatus("");
    setPickupOtpVerified(false);
    setSelectedBike("");
    setPaymentLoading(false);
    setStep(3);
    setError(
      message ||
        "Your 4-minute scooter hold expired and the scooter was released. Review your Rent to Own details and reserve again."
    );
    void loadData(city, true);
  };

  const payWithRazorpay = async () => {
    setError("");
    setPaymentLoading(true);
    try {
      const payNow = Math.round(Number(pendingAmount || payableAmount) * 100) / 100;
      const token =
        (await auth.currentUser?.getIdToken(true)) || firebaseIdToken || "";
      if (!token) {
        setError("Please verify your phone number before payment.");
        setPaymentLoading(false);
        return;
      }
      setFirebaseIdToken(token);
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
        if (orderRes.status === 410) {
          handleExpiredReservation(orderData.message);
          return;
        }
        setError(orderData.message || "Unable to start payment.");
        setPaymentLoading(false);
        return;
      }

      const applyRtoPaid = (data: {
        pendingAmount?: number;
        pickupOTP?: string;
        message?: string;
        data?: { pickupOTP?: string; pendingAmount?: number };
      }) => {
        setPaymentSuccess(true);
        setPendingAmount(Number(data.pendingAmount ?? data.data?.pendingAmount ?? 0));
        setPickupOtp(data.data?.pickupOTP || data.pickupOTP || "");
        setMessage(
          data.message || "Rent to Own activated. Collect the scooter with your pickup OTP."
        );
        notifyBrowser(
          "EVUDDY Rent to Own",
          "Payment successful. Collect the scooter with your pickup OTP."
        );
      };

      if (orderData.alreadyCaptured || orderData.paidWithWallet || !orderData.orderId) {
        applyRtoPaid(orderData);
        return;
      }

      const keyId = orderData.keyId || orderData.data?.keyId;
      const orderId = orderData.orderId || orderData.data?.orderId;

      const openCheckout = () => {
        const razorpay = new window.Razorpay!({
          key: keyId,
          currency: orderData.currency || "INR",
          name: orderData.name || "EVUDDY Rent to Own",
          image: orderData.image,
          description: bookingId,
          order_id: orderId,
          prefill: {
            name: riderName,
            contact: String(riderPhone || "").replace(/\D/g, "").slice(-10),
          },
          notes: { bookingMongoId },
          theme: { color: "#18B368" },
          handler: async (response: RazorpayResponse) => {
            const freshToken =
              (await auth.currentUser?.getIdToken(true)) || token;
            const verifyBody = {
              bookingMongoId,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              firebaseIdToken: freshToken,
            };
            let verifyData: {
              success?: boolean;
              message?: string;
              pendingAmount?: number;
              pickupOTP?: string;
              data?: { pickupOTP?: string; pendingAmount?: number };
            } | null = null;
            try {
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
            } catch {
              verifyData = { success: false, message: "Payment verification failed." };
            }
            if (!verifyData?.success) {
              setPaymentLoading(false);
              setError(
                verifyData?.message ||
                  "Razorpay received the payment. Refresh this page and it will attach to your booking."
              );
              return;
            }
            setPaymentLoading(false);
            applyRtoPaid(verifyData);
          },
          modal: {
            ondismiss: () => {
              setPaymentLoading(false);
              setError("Payment cancelled. You can try again.");
            },
          },
        });
        razorpay.on("payment.failed", (response) => {
          setPaymentLoading(false);
          setError(response.error?.description || "Payment failed. Please try again.");
        });
    razorpay.open();
      };

      if (!window.Razorpay) {
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.onload = openCheckout;
        script.onerror = () => {
          setError("Payment could not be started.");
          setPaymentLoading(false);
        };
        document.body.appendChild(script);
      } else {
        openCheckout();
      }
    } catch {
      setError("Payment could not be started.");
      setPaymentLoading(false);
    }
  };

  const payWithWallet = async () => {
    setError("");
    setPaymentLoading(true);
    try {
      const payNow = Number(pendingAmount || payableAmount);
      if (walletAvailable < payNow) {
        setError(`Wallet has ${formatINR(walletAvailable)}. Pay remaining fare with Razorpay.`);
        return;
      }
      const token = firebaseIdToken || (await auth.currentUser?.getIdToken()) || "";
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
        if (orderRes.status === 410) {
          handleExpiredReservation(orderData.message);
          return;
        }
        setError(orderData.message || "Wallet payment failed.");
        return;
      }
      setWalletAvailable((old) => Number(Math.max(0, old - payNow).toFixed(2)));
      setPaymentSuccess(true);
      setPendingAmount(Number(orderData.pendingAmount ?? 0));
      setPickupOtp(orderData.pickupOTP || "");
      setMessage(orderData.message || "Rent to Own activated from wallet. Collect the scooter with your pickup OTP.");
      notifyBrowser(
        "EVUDDY Rent to Own",
        "Wallet payment successful. Collect the scooter with your pickup OTP."
      );
    } catch {
      setError("Wallet payment could not be started.");
    } finally {
      setPaymentLoading(false);
    }
  };

  const swipeRideStart = async () => {
    if (!window.confirm("Confirm you are the KYC-approved rider for this scooter and will not hand it to another person. The confirmation will be recorded with this ride.")) {
      return;
    }
    setRideSwipeBusy(true);
    setError("");
    try {
      const token = await auth.currentUser?.getIdToken(true);
      if (!token) {
        setError("Please sign in again with your registered mobile.");
        return;
      }
      setFirebaseIdToken(token);
      const res = await fetch("/api/rides/rider-start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ riderCustodyConfirmed: true }),
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.message || "Unable to start ride.");
        return;
      }
      setRideStatus(String(data.rideStatus || "In Ride"));
      setPickupOtpVerified(true);
      setPickupOtp("");
      setMessage("Ride started. Pay each day’s GST-included fare when it is due.");
    } catch {
      setError("Unable to start ride. Try again.");
    } finally {
      setRideSwipeBusy(false);
    }
  };

  return (
    <section className="bg-[#F6FAF8] px-4 py-10 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-4xl">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#18B368]">Rent to Own</p>
        <h1 className="mt-2 text-3xl font-black text-[#0F172A] sm:text-5xl">
          Own your EVUDDY in {RTO_PLAN.tenureMonths} months
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-500 sm:text-base">
          Fixed plan: {formatINR(dailyRate)} per day (GST included) for {tenureMonths} months.
          Pay {formatINR(payableAmount)} now — today’s fare plus a refundable security deposit of {formatINR(securityDeposit)}.
          After {tenureMonths} months of successful daily payments, ownership of the scooter transfers to you.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-white p-4">
            <p className="text-xs font-bold uppercase text-slate-400">Daily</p>
            <p className="mt-1 text-xl font-black">{formatINR(dailyRate)}</p>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <p className="text-xs font-bold uppercase text-slate-400">Pay now</p>
            <p className="mt-1 text-xl font-black">{formatINR(payableAmount)}</p>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <p className="text-xs font-bold uppercase text-slate-400">GST included</p>
            <p className="mt-1 text-xl font-black">{formatINR(tax.gstAmount)}</p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-2 text-[11px] font-bold sm:flex sm:flex-wrap sm:text-xs">
          {["Scooter", "Application", "Agreement", "Pay"].map((label, index) => (
            <span
              key={label}
              className={`rounded-full px-3 py-1 ${
                step === index + 1 ? "bg-[#18B368] text-white" : "bg-white text-slate-500"
              }`}
            >
              {index + 1}. {label}
            </span>
          ))}
        </div>

        {error ? <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-rose-600">{error}</p> : null}
        {message ? <p className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-emerald-700">{message}</p> : null}

        {step === 1 && (
          <div className="mt-8 space-y-4 rounded-[28px] bg-white p-5 sm:p-8">
            <label className="block text-sm font-bold">City *</label>
            <select
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setHub("");
              }}
              className={inputClass}
            >
              <option value="">Select city</option>
              {cities.map((item) => (
                <option key={item.cityName} value={item.cityName}>
                  {item.cityName}
                </option>
              ))}
            </select>
            <label className="block text-sm font-bold">Pickup hub *</label>
            <select value={hub} onChange={(e) => setHub(e.target.value)} className={inputClass}>
              <option value="">Select hub</option>
              {filteredHubs.map((item) => (
                <option key={item.hubCode} value={item.hubCode}>
                  {item.hubName} ({item.hubCode})
                </option>
              ))}
            </select>
            <p className="text-sm font-bold">Available scooters *</p>
            {loading ? (
              <p className="text-slate-500">Loading scooters...</p>
            ) : bikes.length === 0 ? (
              <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
                No scooters are marked Available right now. Ask admin to set bikes to Available.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {bikes.map((bike) => (
                  <button
                    key={bike._id}
                    type="button"
                    onClick={() => {
                      setSelectedBike(bike.vehicleId);
                      setAgreed(false);
                    }}
                    className={`min-h-[7rem] rounded-2xl border p-4 text-left ${
                      selectedBike === bike.vehicleId
                        ? "border-[#18B368] bg-[#F0FDF4]"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <p className="font-black">{bike.vehicleId}</p>
                    <p className="text-sm text-slate-500">{bike.vehicleModel || "EVUDDY Scooter"}</p>
                    {bike.vehicleColor && <p className="text-xs font-medium text-slate-500">{bike.vehicleColor}</p>}
                    {bike.registrationNumber ? (
                      <p className="text-xs text-slate-400">Reg: {bike.registrationNumber}</p>
                    ) : null}
                    <p className="text-xs text-slate-400">
                      Hub: {bike.currentHub || "-"} · Battery: {bike.batteryPercentage ?? "-"}%
                    </p>
                    <p className="mt-2 text-sm font-semibold text-[#18B368]">
                      {formatINR(dailyRate)}/day · {tenureMonths} months
                    </p>
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={!selectedBike || !city || !hub}
              onClick={() => setStep(2)}
              className={PREMIUM_BTN}
            >
              Continue to application
            </button>
          </div>
        )}

        {step === 2 && (
          <form className="mt-8 space-y-4 rounded-[28px] bg-white p-5 sm:p-8" onSubmit={goToReview}>
            <h2 className="text-2xl font-black">Ownership application</h2>
            <p className="text-sm text-[#5C635E]">
              Tap the mic on every field. KYC is already on file — complete the Rent to Own details.
            </p>
            <VoiceField label="Rider name" value={riderName} onChange={() => undefined} readOnly />
            <VoiceField label="Registered mobile" value={riderPhone} onChange={() => undefined} readOnly mic={false} />
            <VoiceField
              label="Email *"
              type="email"
              value={riderEmail}
              onChange={setRiderEmail}
              placeholder="name@email.com"
            />
            <VoiceField
              label="Occupation *"
              value={occupation}
              onChange={setOccupation}
              placeholder="e.g. Delivery partner, Student, Private job"
            />
            <VoiceField
              label="Father / guardian name *"
              value={guardianName}
              onChange={setGuardianName}
              placeholder="Full name"
            />
            <VoiceField
              label="Nominee full name *"
              value={nomineeName}
              onChange={setNomineeName}
              placeholder="Person who receives ownership if required"
            />
            <label className="block text-sm font-bold">Nominee relation *</label>
            <select
              className={inputClass}
              value={nomineeRelation}
              onChange={(e) => setNomineeRelation(e.target.value)}
            >
              <option value="">Select relation</option>
              {NOMINEE_RELATIONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <VoiceField
              label="Emergency contact number *"
              type="tel"
              numeric
              inputMode="numeric"
              value={emergencyPhone}
              onChange={setEmergencyPhone}
              placeholder="10 digit mobile number"
            />
            <VoiceArea
              label="Permanent address *"
              placeholder="House / street, area, city, PIN"
              value={address}
              onChange={setAddress}
            />
            <div className="rounded-2xl border border-[#D5E0D7] bg-[#F7FAF7] p-4 text-sm font-semibold text-[#24342A]">
              <span>Refundable security deposit</span>
              <strong className="mt-1 block text-xl text-[#16804D]">{formatINR(COMPANY_SECURITY_DEPOSIT)}</strong>
              <span className="mt-1 block text-xs font-normal leading-5 text-slate-500">
                Reconciled after the scooter is returned and cleared.
              </span>
            </div>
            <label className="flex items-start gap-3 text-sm text-slate-600">
              <input
                type="checkbox"
                className="mt-1"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              I agree to pay {formatINR(dailyRate)} GST included every day for {tenureMonths} months, plus a one-time refundable security deposit of {formatINR(securityDeposit)}. After successful daily payments, ownership of scooter {selectedBike} transfers to me, subject to EVUDDY terms.
            </label>
            <div className="flex gap-3">
              <button type="button" onClick={() => setStep(1)} className="h-14 flex-1 rounded-full border font-bold">
                Back
              </button>
              <button type="submit" className={`${PREMIUM_BTN} flex-1`}>
                Review agreement
              </button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={createBooking} className="mt-8 space-y-4 rounded-[28px] bg-white p-5 sm:p-8">
            <h2 className="flex items-center gap-2 text-2xl font-black">
              <FileText className="text-[#18B368]" /> Rent to Own agreement
            </h2>
            <div id="rto-certificate" className="rounded-2xl border border-dashed border-[#18B368]/40 bg-[#F7FBF8] p-5 text-sm leading-7">
              <p className="font-black">EVUDDY RENT TO OWN AGREEMENT</p>
              <p>Rider: {riderName} ({riderId})</p>
              <p>Mobile: {riderPhone} | Email: {riderEmail}</p>
              <p>Father / guardian: {guardianName}</p>
              <p>Occupation: {occupation}</p>
              <p>Vehicle: {selectedBike} {currentBike?.vehicleModel ? `· ${currentBike.vehicleModel}` : ""}</p>
              <p>Registration: {currentBike?.registrationNumber || "-"}</p>
              <p>City / hub: {city} / {selectedHub?.hubName || hub}</p>
              <p>Daily rate: {formatINR(dailyRate)} | Tenure: {tenureMonths} months</p>
              <p>Contract rental value: {formatINR(contractValue)}</p>
              <p>Amount now: {formatINR(installment)} GST included + deposit {formatINR(securityDeposit)}</p>
              <p>CGST 2.5% (included): {formatINR(tax.cgstAmount)} | SGST 2.5% (included): {formatINR(tax.sgstAmount)}</p>
              <p>Security deposit (refundable): {formatINR(securityDeposit)}</p>
              <p>Payable now: {formatINR(payableAmount)}</p>
              <p>Nominee: {nomineeName} ({nomineeRelation})</p>
              <p>Emergency contact: {emergencyPhone}</p>
              <p>Permanent address: {address}</p>
              <p className="mt-3 font-semibold">
                After {tenureMonths} months of successful daily payments, ownership of this scooter shall
                transfer to the rider named above.
              </p>
            </div>
            <div className="rounded-2xl bg-[#0B1B16] p-5 text-white">
              <p>Payable now (GST-included fare + deposit)</p>
              <p className="text-3xl font-black">{formatINR(payableAmount)}</p>
              <p className="mt-2 text-sm text-white/70">
                {formatINR(installment)} GST included + {formatINR(securityDeposit)} deposit
              </p>
            </div>
            <div className="flex gap-3">
              <button type="button" onClick={() => setStep(2)} className="h-14 flex-1 rounded-full border font-bold">
                Back
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-14 flex-1 rounded-full bg-[#18B368] font-bold text-white"
              >
                {saving ? "Saving..." : "Confirm and pay"}
              </button>
            </div>
          </form>
        )}

        {step === 4 && (
          <div className="mt-8 space-y-4 rounded-[28px] bg-white p-5 sm:p-8">
            <h2 className="text-2xl font-black">Payment & certificate</h2>
            <p>Booking ID: <b>{bookingId}</b></p>
            {certificateNumber ? <p>Certificate: <b>{certificateNumber}</b></p> : null}
            <div className="rounded-2xl bg-[#F7FBF8] p-4 text-sm">
              <p>Rent to Own: {formatINR(dailyRate)} GST included per day</p>
              <p>Today’s rent: {formatINR(installment)}</p>
              <p>CGST 2.5% {formatINR(tax.cgstAmount)} + SGST 2.5% {formatINR(tax.sgstAmount)} (included)</p>
              <p>Refundable security deposit: {formatINR(securityDeposit)}</p>
              <p className="mt-2 font-semibold">Pay now: {formatINR(pendingAmount || payableAmount)}</p>
            </div>
            {!paymentSuccess ? (
              <>
              <button
                type="button"
                disabled={paymentLoading}
                onClick={() => void payWithRazorpay()}
                className="h-14 w-full rounded-full bg-[#18B368] font-bold text-white disabled:bg-slate-300"
              >
                {paymentLoading
                  ? "Processing..."
                  : `Pay ${formatINR(pendingAmount || payableAmount)} with Razorpay`}
              </button>
              <p className="text-center text-xs text-slate-500">
                Pay with Razorpay only. Wallet is for returned deposit hold, not daily Rent to Own fare.
              </p>
              </>
            ) : (
              <div className="rounded-2xl bg-emerald-50 p-5">
                <p className="flex items-center gap-2 font-black text-emerald-700">
                  <CheckCircle2 /> Rent to Own activated
                </p>
                {pickupOtp ? (
                  <p className="mt-2 flex items-center gap-2 text-lg font-black">
                    <ShieldCheck /> Pickup OTP: {pickupOtp}
                  </p>
                ) : null}
                <p className="mt-2 text-sm text-emerald-800">
                  Show this OTP at the hub. After the yard unlocks the scooter, swipe below to start the ride. Pay {formatINR(dailyRate)} GST included each day — a receipt is sent to you. Keep the certificate.
                </p>
                {pickupOtpVerified && rideStatus !== "In Ride" && rideStatus !== "Completed" ? (
                  <div className="mt-4">
                    <RideSwipeControl
                      label="Slide to start ride"
                      hint="Yard has confirmed pickup. Slide to mark the ride as started."
                      busy={rideSwipeBusy}
                      onConfirm={() => swipeRideStart()}
                    />
                  </div>
                ) : null}
                {rideStatus === "In Ride" ? (
                  <p className="mt-3 rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-900">
                    Ride started. Stay on this page for daily payments when they are due.
                  </p>
                ) : null}
                {rideStatus === "Completed" && firebaseIdToken && bookingId ? (
                  <div className="mt-4">
                    <RideReviewCard
                      bookingId={bookingId}
                      token={firebaseIdToken}
                      existing={rtoReview}
                      onSaved={setRtoReview}
                    />
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="mt-4 h-12 rounded-full border border-emerald-700 px-6 font-bold text-emerald-800"
                >
                  Print / save certificate
                </button>
              </div>
            )}
            {bookingId && firebaseIdToken ? (
              <RiderComplaintTicket
                bookingId={bookingId}
                token={firebaseIdToken}
                riderPhone={riderPhone}
                riderId={riderId}
                rideStatus={rideStatus}
              />
            ) : bookingId ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                Sign in with your booking phone to send a rider complaint ticket from this payment step.
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
