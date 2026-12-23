import HolidaySectionNote from "../Festive/HolidaySectionNote";
import Link from "next/link";
import { ArrowRight, BadgeCheck, CalendarDays, KeyRound, Smartphone } from "lucide-react";

const STEPS = [
  { n: "01", icon: Smartphone, title: "Create your rider account", text: "Verify your mobile number and submit the required KYC details." },
  { n: "02", icon: CalendarDays, title: "Choose a plan and hub", text: "Select a rental period and an available scooter at the Lucknow pickup hub." },
  { n: "03", icon: BadgeCheck, title: "Complete checkout", text: "Review the rental, refundable deposit and booking details before payment." },
  { n: "04", icon: KeyRound, title: "Collect with your OTP", text: "Show your pickup OTP to the hub team and begin your ride." },
];

export default function HowItWorks() {
  return (
    <section id="how-it-works" className="home-section home-steps-section scroll-mt-28">
      <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <HolidaySectionNote section="steps" />
            <p className="home-section-kicker">Simple from the start</p>
            <h2 className="home-section-title mt-3">Your next ride,<span>in four clear steps.</span></h2>
          </div>
          <Link href="/ride-options" className="home-text-link">
            Start a booking <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <ol className="home-steps-grid mt-10">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <li key={step.n} className="home-step-card">
                <div className="flex items-center justify-between">
                  <span className="home-step-number">{step.n}</span>
                  <span className="home-step-icon"><Icon size={20} strokeWidth={1.7} aria-hidden="true" /></span>
                </div>
                <h3 className="mt-9 text-lg font-semibold tracking-[-0.02em] text-[#173727]">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-[#647168]">{step.text}</p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
