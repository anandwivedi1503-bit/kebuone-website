"use client";

import { useEffect, useRef, useState } from "react";
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  onAuthStateChanged,
  type ConfirmationResult,
} from "firebase/auth";
import { ArrowRight, Bike, KeyRound } from "lucide-react";
import Link from "next/link";

import { auth } from "@/lib/firebase";
import Navbar from "@/app/Navbar/Navbar";
import Footer from "@/app/components/Footer/Footer";
import OperatingCitiesNotice from "@/app/components/Brand/OperatingCitiesNotice";
import { RTO_PLAN, type RentalTierDuration } from "@/lib/rentalPlans";
import { useHomeCatalog } from "@/app/components/HomeCatalog/useHomeCatalog";
import SessionExit from "@/app/components/SessionExit/SessionExit";
import RiderIdleGuard from "@/app/components/RiderIdleGuard/RiderIdleGuard";
import { readSmsOtpCode } from "@/lib/webOtpAutofill";
import {
  markRiderPlanReady,
  markBookEvOtpSession,
  rememberRiderProfile,
  resetRiderBookingChoice,
  setChosenPlan,
  setRideOptionsView,
  shouldAutoResumeOpenBooking,
  syncPlanFromActiveBooking,
} from "@/lib/riderPlanGate";

const formatINR = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);

const rentalPriceRange = (
  duration: RentalTierDuration,
  plans: ReturnType<typeof useHomeCatalog>["catalog"]["rentalPlans"]
) => {
  const prices = plans.map((plan) => plan.rates[duration]);
  return `${formatINR(Math.min(...prices))}–${formatINR(Math.max(...prices))}`;
};

const phoneRegex = /^[6-9]\d{9}$/;
const OTP_COOLDOWN_SECONDS = 90;
const MAX_OTP_SENDS_PER_VISIT = 4;

const firebaseOtpError = (error: unknown) => {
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
  if (code === "auth/too-many-requests" || code === "auth/quota-exceeded") {
    return "Too many OTP attempts. Please wait and try again later.";
  }
  if (code === "auth/captcha-check-failed" || code === "auth/invalid-app-credential") {
    return "reCAPTCHA verification failed. Refresh the page and try again.";
  }
  if (code === "auth/invalid-verification-code") {
    return "Incorrect OTP. Please try again.";
  }

  return "Failed to send OTP. Check Firebase Phone Auth and try again.";
};

type View = "boot" | "otp" | "pending" | "plans" | "register";

type RiderApprovalFields = {
  riderId?: string;
  bookingEnabled?: boolean;
  approvalStatus?: string;
  kycStatus?: string;
  status?: string;
  fullName?: string;
  phone?: string;
};

function isRiderApproved(rider?: RiderApprovalFields | null) {
  if (!rider) return false;
  const status = String(rider.status || "");
  const approval = String(rider.approvalStatus || "");
  const kyc = String(rider.kycStatus || "");
  if (status === "Blocked" || status === "Suspended") return false;
  if (approval === "Rejected" || kyc === "Rejected") return false;
  return (
    Boolean(rider.bookingEnabled) &&
    approval === "Approved" &&
    kyc === "Approved" &&
    status === "Active"
  );
}

export default function RideOptionsPage() {
  const { catalog } = useHomeCatalog();
  const [view, setView] = useState<View>("boot");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpSendCount, setOtpSendCount] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [riderId, setRiderId] = useState("");

  const confirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);


  useEffect(() => {
    let cancelled = false;
    let resolving = false;

    const resolveSession = async () => {
      if (cancelled || resolving) return;
      resolving = true;

      const user = auth?.currentUser;
      const storedPhone =
        user?.phoneNumber?.replace(/\D/g, "").slice(-10) ||
        localStorage.getItem("kebu_rider_phone") ||
        "";

      if (storedPhone) setPhone(storedPhone);

      if (user && storedPhone && phoneRegex.test(storedPhone)) {
        try {
          const token = await user.getIdToken();
          const response = await fetch(`/api/riders?phone=${storedPhone}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = await response.json();
          if (!cancelled && data.success && data.data) {
            if (data.data.riderId) {
              rememberRiderProfile({
                riderId: data.data.riderId,
                phone: data.data.phone,
                name: data.data.fullName,
              });
              setRiderId(data.data.riderId);
            }
            if (isRiderApproved(data.data)) {
              markBookEvOtpSession();
              await routeApprovedRider(data.data);
              resolving = false;
              return;
            }
            if (
              data.data.approvalStatus === "Under Review" ||
              (data.data.approvalStatus === "Approved" && !isRiderApproved(data.data))
            ) {
              setView("pending");
              setRideOptionsView("pending");
              resolving = false;
              return;
            }
          }
        } catch {
          // Fall through to OTP.
        }
      }

      if (!cancelled) {
        setView("otp");
        setRideOptionsView("otp");
      }
      resolving = false;
    };

    if (!auth) {
      setView("otp");
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, () => {
      void resolveSession();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (view === "boot") return;
    setRideOptionsView(view);
  }, [view]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCooldown((seconds) => Math.max(seconds - 1, 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldown]);

  useEffect(() => {
    if (!otpSent || otp.length >= 6) return;
    const ac = new AbortController();
    void readSmsOtpCode(ac.signal).then((code) => {
      if (code) setOtp(code);
    });
    return () => ac.abort();
  }, [otpSent, otp.length]);

  useEffect(() => {
    if (view !== "pending" || !riderId) return;

    const poll = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;

        const response = await fetch(`/api/riders/${encodeURIComponent(riderId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        if (data.success && isRiderApproved(data.data)) {
          await routeApprovedRider(data.data);
        }
      } catch {
        // Keep waiting for admin approval.
      }
    };

    poll();
    const interval = window.setInterval(poll, 10000);
    return () => window.clearInterval(interval);
  }, [view, riderId]);

  const resetRecaptcha = () => {
    if (recaptchaRef.current) {
      recaptchaRef.current.clear();
      recaptchaRef.current = null;
    }
    const container = document.getElementById("ride-options-recaptcha");
    if (container) container.innerHTML = "";
  };

  const routeApprovedRider = async (rider: RiderApprovalFields) => {
    markRiderPlanReady();
    try {
      const token = await auth.currentUser?.getIdToken();
      if (token) {
        const mineRes = await fetch("/api/bookings/mine", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const mineData = await mineRes.json();
        const active = mineData.data as {
          _id?: string;
          bookingId?: string;
          vehicleId?: string;
          rentalMode?: string;
          rideStatus?: string;
          paymentStatus?: string;
        } | null;
        if (mineData.success && shouldAutoResumeOpenBooking(active)) {
          syncPlanFromActiveBooking(String(active?.rentalMode || "Daily"));
          window.location.replace(
            String(active?.rentalMode || "") === "Rent To Own"
              ? "/rent-to-own"
              : "/book-bike?flow=rental&resume=1"
          );
          return;
        }
      }
    } catch {
      // No live booking — show rental vs Rent to Own.
    }
    resetRiderBookingChoice();
    if (rider.riderId) setRiderId(rider.riderId);
    setView("plans");
  };

  const applyRiderResult = async (data: {
    success?: boolean;
    data?: RiderApprovalFields;
  }) => {
    if (!data.success || !data.data) {
      window.location.replace("/register");
      return;
    }

    if (data.data.riderId) {
      rememberRiderProfile({
        riderId: data.data.riderId,
        phone: data.data.phone,
        name: data.data.fullName,
      });
      setRiderId(data.data.riderId);
    }

    if (isRiderApproved(data.data)) {
      await routeApprovedRider(data.data);
      return;
    }

    if (
      data.data.approvalStatus === "Under Review" ||
      data.data.approvalStatus === "Approved"
    ) {
      setView("pending");
      return;
    }

    window.location.replace("/register");
  };

  const sendOtp = async () => {
    try {
      setError("");
      setMessage("");
      const validPhone = phone.replace(/\D/g, "").slice(0, 10);

      if (!phoneRegex.test(validPhone)) {
        setError("Enter a valid 10 digit Indian mobile number.");
        return;
      }

      if (otpCooldown > 0) {
        setError(`Please wait ${otpCooldown}s before requesting another OTP.`);
        return;
      }

      if (otpSendCount >= MAX_OTP_SENDS_PER_VISIT) {
        setError("Too many OTP requests this visit. Wait a few minutes or log out and try again.");
        return;
      }

      const currentUser = auth.currentUser;
      const sessionPhone = currentUser?.phoneNumber?.replace(/\D/g, "").slice(-10) || "";
      if (sessionPhone && sessionPhone !== validPhone) {
        try {
          await auth.signOut();
        } catch {
          // continue
        }
      }

      setPhone(validPhone);
      setOtp("");
      setOtpLoading(true);
      confirmationRef.current = null;
      resetRecaptcha();

      recaptchaRef.current = new RecaptchaVerifier(auth, "ride-options-recaptcha", {
        size: "invisible",
        "expired-callback": () => {
          setError("reCAPTCHA expired. Please send OTP again.");
          resetRecaptcha();
        },
      });

      await recaptchaRef.current.render();

      confirmationRef.current = await signInWithPhoneNumber(
        auth,
        `+91${validPhone}`,
        recaptchaRef.current
      );

      setOtpSent(true);
      setOtpCooldown(OTP_COOLDOWN_SECONDS);
      setOtpSendCount((count) => count + 1);
      setMessage("OTP sent successfully. Tap the OTP field if autofill does not appear.");
      window.setTimeout(() => {
        void readSmsOtpCode().then((code) => {
          if (code) setOtp(code);
        });
      }, 400);
    } catch (err) {
      setError(firebaseOtpError(err));
      confirmationRef.current = null;
      resetRecaptcha();
    } finally {
      setOtpLoading(false);
    }
  };

  const verifyOtp = async () => {
    try {
      setError("");
      setMessage("");

      if (!confirmationRef.current) {
        setError("Please send OTP first.");
        return;
      }

      if (!/^[0-9]{6}$/.test(otp)) {
        setError("OTP must be 6 digits.");
        return;
      }

      setOtpLoading(true);
      const result = await confirmationRef.current.confirm(otp);
      const idToken = await result.user.getIdToken(true);
      const verifiedPhone =
        result.user.phoneNumber?.replace(/\D/g, "").slice(-10) || phone;

      localStorage.setItem("kebu_rider_phone", verifiedPhone);
      markBookEvOtpSession();

      const response = await fetch(`/api/riders?phone=${verifiedPhone}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await response.json();
      await applyRiderResult(data);
    } catch (err) {
      setError(firebaseOtpError(err));
    } finally {
      setOtpLoading(false);
    }
  };

  return (
    <main>
      <RiderIdleGuard />
      <Navbar />
      {view === "boot" && <section className="min-h-[40vh]" />}

      {view === "otp" && (
        <section className="page-under-nav rider-flow-shell bg-[#F6FAF8] px-4 pb-20 sm:px-6 lg:px-10">
          <div className="mx-auto max-w-lg space-y-4">
            <OperatingCitiesNotice compact />
          <div className="rounded-[28px] border border-white bg-white p-6 shadow-[0_20px_50px_rgba(15,23,42,0.06)] sm:p-8">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#18B368]">
              Verify to continue
            </p>
            <h1 className="mt-3 text-3xl font-black tracking-[-0.05em] text-[#0F172A]">
              Confirm your mobile number
            </h1>
            <p className="mt-3 text-sm leading-6 text-slate-500">
              Every Book EV visit starts here — confirm your mobile with OTP (even if you
              used this phone before). New riders continue to registration after OTP.
              Returning riders pick Normal booking or Rent to Own. An unpaid or in-progress
              ride still opens so you can pay or finish it.
            </p>

            <label className="mt-8 block text-sm font-semibold text-[#0F172A]">
              Mobile number
              <input
                value={phone}
                onChange={(event) => setPhone(event.target.value.replace(/\D/g, "").slice(0, 10))}
                inputMode="numeric"
                placeholder="10 digit mobile number"
                className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 outline-none focus:border-[#18B368]"
              />
            </label>

            {otpSent && (
              <label className="mt-4 block text-sm font-semibold text-[#0F172A]">
                OTP
                <input
                  value={otp}
                  onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  onFocus={() => {
                    void readSmsOtpCode().then((code) => {
                      if (code) setOtp(code);
                    });
                  }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  name="one-time-code"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="6 digit OTP"
                  className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 text-lg tracking-[0.35em] outline-none focus:border-[#18B368] focus:ring-2 focus:ring-[#18B368]/20"
                />
              </label>
            )}

            {error && <p className="mt-4 text-sm font-semibold text-red-600">{error}</p>}
            {message && <p className="mt-4 text-sm font-semibold text-[#18B368]">{message}</p>}

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={sendOtp}
                disabled={otpLoading || otpCooldown > 0}
                className="rounded-full bg-[#0B1B16] px-6 py-3 font-bold text-white disabled:opacity-60"
              >
                {otpLoading && !otpSent
                  ? "Sending..."
                  : otpCooldown > 0
                    ? `Resend in ${otpCooldown}s`
                    : otpSent
                      ? "Resend OTP"
                      : "Send OTP"}
              </button>
              {otpSent && (
                <button
                  type="button"
                  onClick={verifyOtp}
                  disabled={otpLoading}
                  className="rounded-full bg-[#18B368] px-6 py-3 font-bold text-white disabled:opacity-60"
                >
                  {otpLoading ? "Verifying..." : "Verify OTP"}
                </button>
              )}
            </div>

            <p className="mt-6 text-sm text-slate-500">
              New rider?{" "}
              <Link href="/register" className="font-bold text-[#18B368]">
                Complete registration
              </Link>
            </p>
            <div id="ride-options-recaptcha" />
          </div>
          </div>
        </section>
      )}

      {view === "pending" && (
        <section className="page-under-nav flex min-h-[70vh] flex-col justify-center px-4 pb-24 text-center">
          <h1 className="text-3xl font-black text-[#0F172A]">Waiting for admin approval</h1>
          <p className="mx-auto mt-3 max-w-xl text-slate-500">
            Your rider profile is under review. Ride options appear here as soon as an
            admin approves your account.
          </p>
          <div className="mx-auto mt-8 max-w-lg">
            <SessionExit />
          </div>
        </section>
      )}

      {view === "register" && (
        <section className="page-under-nav px-4 pb-24 text-center">
          <h1 className="text-3xl font-black text-[#0F172A]">Registration required</h1>
          <p className="mt-3 text-slate-500">
            This number is already verified. Complete registration — you will not get a second SMS.
          </p>
          <Link
            href="/register"
            className="mt-8 inline-flex rounded-full bg-[#18B368] px-8 py-4 font-bold text-white"
          >
            Register now
          </Link>
        </section>
      )}

      {view === "plans" && (
        <section className="page-under-nav bg-[#F6FAF8] px-4 pb-20 sm:px-6 lg:px-10">
          <div className="mx-auto max-w-5xl text-center">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#18B368]">
              Verification successful
            </p>
            <h1 className="mt-3 text-3xl font-black tracking-[-0.05em] text-[#0F172A] sm:text-5xl">
              How do you want to ride?
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-slate-500">
              Pick Normal booking or Rent to Own. A finished ride does not come back. Only a ride you
              already paid for (or are actively on) reopens on payment — an unpaid reserve does not
              skip the booking steps.
            </p>
            <div className="mx-auto mt-6 max-w-lg">
              <SessionExit />
            </div>
          </div>

          <div className={`mx-auto mt-10 grid max-w-5xl gap-5 ${catalog.features?.showRentToOwnPromo === false ? "lg:grid-cols-1" : "lg:grid-cols-2"}`}>
            <Link
              href="/book-bike?flow=rental"
              onClick={() => {
                resetRiderBookingChoice();
                setChosenPlan("rental");
                markRiderPlanReady();
              }}
              className="group rounded-[28px] border border-white bg-white p-6 shadow-[0_20px_50px_rgba(15,23,42,0.06)] transition hover:-translate-y-1 sm:p-8"
            >
              <span className="inline-flex rounded-full bg-[#18B368]/10 px-3 py-1 text-xs font-bold text-[#18B368]">
                FLEXIBLE RENTAL
              </span>
              <div className="mt-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#18B368] text-white">
                <Bike size={22} />
              </div>
              <h2 className="mt-5 text-2xl font-black text-[#0F172A]">Normal booking</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Rent by the hour, day, week or month. Return the scooter when your plan ends.
              </p>
              <div className="mt-5 grid grid-cols-2 gap-2 text-sm">
                <span className="rounded-xl bg-[#F7FBF8] px-3 py-2 font-semibold">
                  Hourly {formatINR(catalog.rates.hourly)}
                </span>
                <span className="rounded-xl bg-[#F7FBF8] px-3 py-2 font-semibold">
                  Daily {rentalPriceRange("Daily", catalog.rentalPlans)}
                </span>
                <span className="rounded-xl bg-[#F7FBF8] px-3 py-2 font-semibold">
                  Weekly {rentalPriceRange("Weekly", catalog.rentalPlans)}
                </span>
                <span className="rounded-xl bg-[#F7FBF8] px-3 py-2 font-semibold">
                  Monthly {rentalPriceRange("Monthly", catalog.rentalPlans)}
                </span>
              </div>
              <span className="mt-6 inline-flex items-center gap-2 font-bold text-[#18B368]">
                Continue to booking <ArrowRight size={16} />
              </span>
            </Link>

            {catalog.features?.showRentToOwnPromo === false ? null : <Link
              href="/rent-to-own"
              onClick={() => setChosenPlan("rto")}
              className="group rounded-[28px] border border-[#18B368]/20 bg-[#0B1B16] p-6 text-white shadow-[0_20px_50px_rgba(15,23,42,0.12)] transition hover:-translate-y-1 sm:p-8"
            >
              <span className="inline-flex rounded-full bg-[#18B368] px-3 py-1 text-xs font-bold">
                OWN AFTER 20 MONTHS
              </span>
              <div className="mt-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#18B368]">
                <KeyRound size={22} />
              </div>
              <h2 className="mt-5 text-2xl font-black">Rent to Own</h2>
              <p className="mt-2 text-sm leading-6 text-white/70">
                Pay {formatINR(RTO_PLAN.dailyRate)} per day for {RTO_PLAN.tenureMonths} months.
                After successful completion, the scooter becomes yours.
              </p>
              <div className="mt-5 rounded-2xl bg-white/8 p-4 text-sm">
                <p>
                  Pay now: <b>{formatINR(RTO_PLAN.dailyRate)}</b> GST included + refundable deposit selected at checkout
                </p>
                <p className="mt-1 text-white/70">Refundable deposit. Own after {RTO_PLAN.tenureMonths} months.</p>
              </div>
              <span className="mt-6 inline-flex items-center gap-2 font-bold text-[#6EE7A8]">
                Start Rent to Own <ArrowRight size={16} />
              </span>
            </Link>}
          </div>
        </section>
      )}
      <Footer />
    </main>
  );
}
