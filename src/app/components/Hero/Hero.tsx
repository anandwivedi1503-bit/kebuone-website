"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, BatteryCharging, MapPin, Sparkles } from "lucide-react";
import { BRAND } from "@/lib/brandMedia";
import { useHomeCatalog } from "../HomeCatalog/useHomeCatalog";
import { useFestiveLive } from "../Festive/FestiveLive";
import HolidayHero from "./HolidayHero";

export default function Hero() {
  const frameRef = useRef<HTMLDivElement>(null);
  const [playVideo, setPlayVideo] = useState(false);
  const { catalog, loaded } = useHomeCatalog();
  const { campaign } = useFestiveLive();
  const city = catalog.cities.find((item) => item.cityName.toLowerCase() === "lucknow")?.cityName || "Lucknow";
  const availableCount = Number(catalog.product.availableCount || 0);

  useEffect(() => {
    const motionAllowed =
      window.matchMedia("(prefers-reduced-motion: no-preference)").matches &&
      window.matchMedia("(min-width: 768px)").matches;
    if (!motionAllowed) return;
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new IntersectionObserver(
      ([entry]) => setPlayVideo(Boolean(entry?.isIntersecting)),
      { rootMargin: "120px" }
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  if (campaign?.heroImage && (campaign.theme === "christmas" || campaign.theme === "newyear")) {
    return <HolidayHero campaign={campaign} />;
  }

  return (
    <section id="home" className="home-hero relative overflow-hidden scroll-mt-24">
      <div className="home-hero-glow home-hero-glow-one" aria-hidden="true" />
      <div className="home-hero-glow home-hero-glow-two" aria-hidden="true" />
      <div className="page-under-nav relative z-10">
        <div className="home-hero-layout mx-auto grid max-w-[1440px] items-center gap-9 px-5 pb-10 pt-8 sm:px-8 sm:pb-14 sm:pt-12 lg:min-h-[calc(100svh-5.25rem)] lg:grid-cols-[0.88fr_1.12fr] lg:gap-12 lg:px-12 lg:py-12">
          <div className="home-hero-copy max-w-2xl">
            {campaign ? (
              <div className="home-campaign-label" role="status">
                <Sparkles size={16} aria-hidden="true" /> {campaign.welcomeTitle}
              </div>
            ) : null}
            <p className="home-eyebrow">
              <span className="home-eyebrow-mark" aria-hidden="true" />
              {loaded ? "Electric rides · " + city : "Electric scooter rentals"}
            </p>
            <h1 className="home-hero-title mt-5">
              Ride farther.
              <span>Work on your terms.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-[#59655E] sm:mt-6 sm:text-lg sm:leading-8">
              A better way to move through Lucknow. Book an hourly ride, choose a flexible rental plan, collect your scooter at the yard and get on with your day.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:mt-8 sm:flex-row">
              <Link
                href="/ride-options"
                className="home-button-primary inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-[#176B45] px-7 text-sm font-semibold text-white transition hover:bg-[#105638] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#176B45]"
              >
                Find your ride <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <Link
                href="/rent-to-own"
                className="home-button-secondary inline-flex min-h-14 items-center justify-center gap-2 rounded-full border border-[#1E3D2D]/15 bg-white/70 px-7 text-sm font-semibold text-[#173727] transition hover:border-[#176B45]/40 hover:bg-white"
              >
                Rent to Own <ArrowDown size={16} aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-[#163D2A]/10 pt-5 text-sm text-[#526057] sm:mt-10 sm:pt-6">
              <span className="inline-flex items-center gap-2">
                <MapPin size={16} className="text-[#177349]" aria-hidden="true" />
                Pickup at Vishesh Khand Hub
              </span>
              <span className="inline-flex items-center gap-2">
                <BatteryCharging size={16} className="text-[#B9850C]" aria-hidden="true" />
                Swap allowance depends on your plan
              </span>
              <span className="inline-flex items-center gap-2">
                <Sparkles size={16} className="text-[#B9850C]" aria-hidden="true" />
                One free rental day on eligible first plans
              </span>
            </div>
          </div>

          <div ref={frameRef} className="home-hero-visual-wrap">
            <div className="home-hero-visual">
              {campaign?.heroImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={campaign.heroImage} alt={`${campaign.welcomeTitle} EVUDDY campaign`} className="home-hero-video absolute inset-0 h-full w-full object-cover" />
              ) : playVideo ? (
                <video
                  key="evuddy-hero-video"
                  src={BRAND.film}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="none"
                  poster={BRAND.filmPoster}
                  className="home-hero-video"
                  aria-hidden="true"
                />
              ) : (
                <Image
                  src={BRAND.filmPoster}
                  alt="EVUDDY electric scooter on a Lucknow city ride"
                  fill
                  sizes="(max-width: 767px) 100vw, 55vw"
                  className="home-hero-video"
                  priority
                />
              )}
              <div className="home-hero-image-shade" aria-hidden="true" />
              <div className="home-hero-label">
                <span className="home-hero-label-dot" aria-hidden="true" />
                EVUDDY · LUCKNOW
              </div>
              <div className="home-hero-caption">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/75">
                  Built around your workday
                </p>
                <p className="mt-2 max-w-md font-display text-3xl font-medium leading-tight tracking-[-0.03em] text-white sm:text-4xl">
                  {campaign?.heroImage ? campaign.welcomeTitle : "More city. More possibilities."}
                </p>
              </div>
              <div className="home-hero-float-card" aria-hidden="true">
                <span className="home-hero-float-icon"><BatteryCharging size={18} /></span>
                <span><strong>Choose your pace</strong><small>Hourly · daily · weekly · monthly</small></span>
              </div>
              {loaded && availableCount > 0 ? (
                <div className="home-hero-fleet-chip" aria-live="polite">
                  <span className="home-fleet-chip-dot" aria-hidden="true" />
                  <span><strong>{availableCount}</strong> scooters ready to book</span>
                </div>
              ) : null}
            </div>
            <div className="home-hero-visual-foot">
              <span>Yard pickup · verified handover</span>
              <span>Lucknow, India</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
