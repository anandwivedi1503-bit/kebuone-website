import type { Metadata } from "next";
import { LegalPage } from "@/app/components/Legal/LegalPage";

export const metadata: Metadata = {
  title: "Terms and Conditions | EVUDDY",
  alternates: { canonical: "/terms-and-conditions" },
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms and Conditions" updated="Last updated: September 2026">
      <p>
        By registering as a rider you agree to complete KYC, follow hub pickup rules, and pay rental or
        Rent to Own dues through EVUDDY.
      </p>
      <p>
        Hourly rental is ₹60 per hour. Daily, weekly and monthly rental choices are EVUDDY Lite
        (₹199/day, ₹1,393/week, ₹5,970/month), EVUDDY Plus (₹230/day, ₹1,610/week, ₹6,900/month),
        EVUDDY Pro (₹249/day, ₹1,743/week, ₹7,470/month), and EVUDDY Prime
        (₹130/day, ₹910/week, ₹3,900/month). Rental fares include GST (CGST 2.5% + SGST 2.5%).
      </p>
      <p>
        A separate refundable security deposit is due at checkout. Choose from the amounts offered for
        the selected scooter; options may include ₹1,500, ₹2,000 and ₹2,500. The deposit is not taxed
        and is returned after scooter return and account clearance, subject to the booking and damage
        terms.
      </p>
      <p>
        Rent to Own is ₹300 per day GST included for 20 months, plus the refundable security deposit
        selected at checkout. Ownership transfers only after successful completion of the plan, subject
        to EVUDDY verification.
      </p>
      <p>
        Booking, OTP pickup and vehicle use must follow hub instructions. Misuse, damage or unpaid dues may
        lead to blocked booking access.
      </p>
    </LegalPage>
  );
}
