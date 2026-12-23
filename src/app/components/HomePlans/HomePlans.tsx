"use client";

import HolidaySectionNote from "../Festive/HolidaySectionNote";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, BatteryCharging, Check, Clock3, Wrench, Zap } from "lucide-react";
import { useHomeCatalog } from "../HomeCatalog/useHomeCatalog";
import type { RentalTierDuration } from "@/lib/rentalPlans";

const inr = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);

const durations: Array<{ id: RentalTierDuration; label: string; unit: string }> = [
  { id: "Daily", label: "Daily", unit: "/ day" },
  { id: "Weekly", label: "Weekly", unit: "/ week" },
  { id: "Monthly", label: "Monthly", unit: "/ month" },
];

const toneByPlan = {
  lite: "home-plan-card-lite",
  plus: "home-plan-card-plus",
  pro: "home-plan-card-pro",
  prime: "home-plan-card-prime",
} as const;

const finishByPlan = {
  lite: "Bronze finish",
  plus: "Silver finish",
  pro: "Gold finish",
  prime: "Platinum finish",
} as const;

export default function HomePlans() {
  const { catalog } = useHomeCatalog();
  const { rates } = catalog;
  const [duration, setDuration] = useState<RentalTierDuration>("Daily");
  const selectedDuration = durations.find((item) => item.id === duration)!;

  return (
    <section id="plans" className="home-section home-plans-section scroll-mt-28">
      <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
        <div className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <HolidaySectionNote section="plans" />
            <p className="home-section-kicker">Choose your pace</p>
            <h2 className="home-section-title mt-3">Four plans.<span>One easy ride.</span></h2>
            <p className="mt-4 max-w-xl text-[15px] leading-7 text-[#5A665E]">
              Compare battery swaps and support, then pick the rental period that fits.
              Rates include GST.
            </p>
          </div>
          <div className="home-duration-switch" aria-label="Rental period" role="group">
            {durations.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setDuration(option.id)}
                aria-pressed={duration === option.id}
                className={duration === option.id ? "is-active" : ""}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-9 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {catalog.rentalPlans.map((plan, index) => (
            <article
              key={plan.id}
              className={"home-plan-card " + toneByPlan[plan.id]}
              style={{ animationDelay: index * 80 + "ms" }}
            >
              <div className="home-plan-card-top">
                <span className="home-plan-glyph" aria-hidden="true">
                  {plan.id === "pro" ? <Zap size={21} /> : <span>{String(index + 1).padStart(2, "0")}</span>}
                </span>
                <span className="home-plan-tier">{finishByPlan[plan.id]}</span>
                {plan.id === "pro" ? <span className="home-plan-badge">Priority</span> : null}
                {plan.id === "prime" ? <span className="home-plan-badge">Best value</span> : null}
              </div>

              <h3 className="mt-6 text-xl font-semibold tracking-[-0.025em] text-[#14251B]">
                {plan.name}
              </h3>
              <p className="mt-1 min-h-10 text-sm leading-5 text-[#647168]">{plan.description}</p>

              <div className="mt-5 border-t border-[#1D3D2B]/10 pt-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#68756D]">
                  {selectedDuration.label} rate · GST included
                </p>
                <p className="mt-1 whitespace-nowrap text-[2rem] font-semibold leading-tight tracking-[-0.055em] text-[#12241A]">
                  {inr(plan.rates[duration])}
                  <span className="ml-1.5 text-xs font-medium tracking-normal text-[#6F7A72]">
                    {selectedDuration.unit}
                  </span>
                </p>
              </div>

              <ul className="mt-5 space-y-3 border-t border-[#1D3D2B]/10 pt-4 text-[13px] leading-5 text-[#44534A]">
                <li className="flex items-start gap-2.5">
                  <BatteryCharging size={16} className="mt-0.5 shrink-0 text-[#16744A]" aria-hidden="true" />
                  <span>{plan.batterySwapLabel}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Wrench size={15} className="mt-0.5 shrink-0 text-[#16744A]" aria-hidden="true" />
                  <span>{plan.serviceLabel}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check size={15} className="mt-0.5 shrink-0 text-[#16744A]" aria-hidden="true" />
                  <span>₹2,500 refundable security deposit</span>
                </li>
              </ul>

              <Link
                href="/ride-options"
                className="home-plan-link mt-6 inline-flex min-h-12 w-full items-center justify-between rounded-full px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#176B45]"
              >
                Choose {plan.name.replace("EVUDDY ", "")}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>

        <p className="mt-5 text-xs leading-5 text-[#68756D]">
          On your first eligible daily, weekly or monthly booking, one day’s rental is waived.
          Hourly and Rent to Own plans are not included in this offer.
        </p>

        <div className={`mt-5 grid gap-4 ${catalog.features?.showRentToOwnPromo === false ? "lg:grid-cols-1" : "lg:grid-cols-[0.8fr_1.2fr]"}`}>
          <Link href="/ride-options" className="home-hourly-card">
            <span className="home-inline-icon"><Clock3 size={19} aria-hidden="true" /></span>
            <span className="min-w-0">
              <strong>Hourly ride</strong>
              <small>Short trips, billed by the hour</small>
            </span>
            <span className="ml-auto whitespace-nowrap text-lg font-semibold text-[#14251B]">
              {inr(rates.hourly)}<small className="ml-1 text-xs font-medium text-[#69766D]">/ hr</small>
            </span>
          </Link>

          {catalog.features?.showRentToOwnPromo === false ? null : <Link href="/rent-to-own" className="home-rto-card">
            <span className="home-inline-icon home-inline-icon-dark"><Zap size={19} aria-hidden="true" /></span>
            <span className="min-w-0">
              <small>RENT TO OWN · {rates.rtoMonths} MONTHS</small>
              <strong>{inr(rates.rtoDaily)} <span>/ day</span></strong>
              <em>₹2,500 refundable security deposit</em>
            </span>
            <span className="home-rto-arrow" aria-hidden="true"><ArrowRight size={19} /></span>
          </Link>}
        </div>
      </div>
    </section>
  );
}
