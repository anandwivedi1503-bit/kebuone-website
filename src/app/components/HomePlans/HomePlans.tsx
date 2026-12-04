"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, BatteryCharging, Check, Clock3, Wrench } from "lucide-react";
import { useHomeCatalog } from "../HomeCatalog/useHomeCatalog";
import { BRAND } from "@/lib/brandMedia";
import { RENTAL_PLAN_TIERS, type RentalTierDuration } from "@/lib/rentalPlans";
import HomeImg from "../HomeMedia/HomeImg";

const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);

const periodOptions: Array<{ id: RentalTierDuration; label: string; unit: string }> = [
  { id: "Daily", label: "Daily", unit: "/ day" },
  { id: "Weekly", label: "Weekly", unit: "/ week" },
  { id: "Monthly", label: "Monthly", unit: "/ month" },
];

const planImages = {
  lite: BRAND.cityCommute,
  plus: BRAND.afterWork,
  pro: BRAND.highway,
  prime: BRAND.houseParked,
} as const;

export default function HomePlans() {
  const { catalog } = useHomeCatalog();
  const { rates } = catalog;
  const [period, setPeriod] = useState<RentalTierDuration>("Daily");
  const activePeriod = periodOptions.find((item) => item.id === period)!;

  return (
    <section id="plans" className="relative scroll-mt-28 bg-[#F7F7F2] py-16 sm:scroll-mt-40 sm:py-24">
      <div className="relative mx-auto max-w-[1440px] px-5 sm:px-8 lg:px-12">
        <div className="flex flex-col justify-between gap-7 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#66736A]">
              Choose your EVUDDY plan
            </p>
            <h2 className="font-display mt-3 text-4xl font-medium tracking-[-0.04em] text-[#151C18] sm:text-5xl">
              The ride that fits <span className="italic text-[#18754B]">your day.</span>
            </h2>
            <p className="mt-4 max-w-xl text-[15px] leading-7 text-[#58635C]">
              Pick a service level, then choose how long you need the scooter. Rental fares include GST.
            </p>
          </div>

          <div className="inline-flex w-full rounded-2xl border border-[#DCE4DC] bg-white p-1 sm:w-auto" aria-label="Rental billing period">
            {periodOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setPeriod(option.id)}
                aria-pressed={period === option.id}
                className={`min-h-11 flex-1 rounded-xl px-4 text-sm font-semibold transition sm:flex-none ${
                  period === option.id
                    ? "bg-[#14271D] text-white shadow-sm"
                    : "text-[#5D6A61] hover:bg-[#F2F6F2]"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-9 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {RENTAL_PLAN_TIERS.map((plan) => (
            <article
              key={plan.id}
              className="group overflow-hidden rounded-[28px] border border-[#E2E8E2] bg-white shadow-[0_10px_30px_rgba(20,39,29,.055)] transition duration-300 hover:-translate-y-1 hover:border-[#B5D1BE] hover:shadow-[0_22px_55px_rgba(20,39,29,.12)]"
            >
              <div className="relative aspect-[16/9] overflow-hidden bg-[#EEF2EC]">
                <HomeImg
                  src={planImages[plan.id]}
                  alt={`${plan.name} rental scooter`}
                  className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.035]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D2118]/60 via-transparent to-transparent" />
                <span className="absolute bottom-4 left-4 rounded-full border border-white/35 bg-[#10241A]/65 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.17em] text-white backdrop-blur">
                  EVUDDY rental
                </span>
              </div>

              <div className="p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-[22px] font-medium tracking-[-0.025em] text-[#17221B]">
                      {plan.name}
                    </h3>
                    <p className="mt-1 text-xs text-[#748078]">{plan.description}</p>
                  </div>
                  {plan.id === "pro" ? (
                    <span className="shrink-0 rounded-full bg-[#E8F5EC] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#176A43]">
                      Unlimited swaps
                    </span>
                  ) : null}
                </div>

                <div className="mt-5 border-b border-[#EDF0EC] pb-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#7A847D]">
                    {activePeriod.label} rental · GST included
                  </p>
                  <p className="font-display mt-1 text-[34px] font-semibold leading-none tracking-[-0.045em] text-[#132119]">
                    {inr(plan.rates[period])}
                    <span className="ml-1.5 text-sm font-medium tracking-normal text-[#77827A]">
                      {activePeriod.unit}
                    </span>
                  </p>
                </div>

                <ul className="mt-4 space-y-3 text-[13px] text-[#4E5B52]">
                  <li className="flex items-start gap-2.5">
                    <BatteryCharging size={16} className="mt-0.5 shrink-0 text-[#16804D]" aria-hidden="true" />
                    <span>{plan.batterySwapLabel}</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Wrench size={15} className="mt-0.5 shrink-0 text-[#16804D]" aria-hidden="true" />
                    <span>{plan.serviceLabel}</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check size={15} className="mt-0.5 shrink-0 text-[#16804D]" aria-hidden="true" />
                    <span>Choose a refundable security deposit at checkout</span>
                  </li>
                </ul>

                <Link
                  href="/ride-options"
                  className="mt-5 inline-flex min-h-11 w-full items-center justify-between rounded-xl bg-[#14271D] px-4 text-[13px] font-semibold text-white transition hover:bg-[#1D5638] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#176A43]"
                >
                  Choose this plan
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            </article>
          ))}
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.5fr]">
          <div className="flex items-center gap-4 rounded-[24px] border border-[#E2E8E2] bg-white p-5 sm:p-6">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#F1F4F0] text-[#1C5136]">
              <Clock3 size={22} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-[#1B261F]">Hourly ride</p>
              <p className="mt-1 text-xs leading-5 text-[#69756D]">Same hourly plan, unchanged · GST included</p>
            </div>
            <p className="ml-auto shrink-0 text-xl font-bold tracking-tight text-[#17251C]">
              {inr(rates.hourly)}<span className="ml-1 text-xs font-medium text-[#77827A]">/ hr</span>
            </p>
          </div>

          <Link
            href="/ride-options"
            className="group flex flex-col justify-between gap-4 overflow-hidden rounded-[24px] bg-[#14271D] px-5 py-5 text-white sm:flex-row sm:items-center sm:px-7"
          >
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/55">
                Rent to Own · {rates.rtoMonths} months
              </p>
              <p className="font-display mt-1 text-2xl font-medium">
                {inr(rates.rtoDaily)}<span className="ml-1.5 text-sm font-normal text-white/60">/ day</span>
              </p>
              <p className="mt-1 text-xs text-white/65">GST included · choose your refundable deposit before payment</p>
            </div>
            <span className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-5 text-[13px] font-semibold text-[#14271D] transition group-hover:bg-[#EAF4EC]">
              Explore Rent to Own <ArrowRight size={16} aria-hidden="true" />
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
}
