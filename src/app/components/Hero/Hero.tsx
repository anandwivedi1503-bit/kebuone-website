"use client";

import { BRAND } from "@/lib/brandMedia";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { googleMapsUrl } from "../EvuddyNetwork/maps";
import { useHomeCatalog } from "../HomeCatalog/useHomeCatalog";
import HomeImg from "../HomeMedia/HomeImg";
import FestiveHomeMast from "../Festive/FestiveHomeMast";
import { useFestiveLive } from "../Festive/FestiveLive";

const SLIDES = [
  { src: BRAND.cityCommute, kicker: "City commute", title: "Ride the city" },
  { src: BRAND.afterWork, kicker: "After work", title: "Home in minutes" },
  { src: BRAND.yard, kicker: "Flagship hub", title: "OTP at the yard" },
  { src: BRAND.range, kicker: "Range", title: "120 km on one ride" },
];

type LiveHub = {
  hubName?: string;
  hubCode?: string;
  hubLocation?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
};

export default function Hero() {
  const { catalog } = useHomeCatalog();
  const { ready, campaign } = useFestiveLive();
  const festive = ready ? campaign : null;
  const [slide, setSlide] = useState(0);
  const [hubs, setHubs] = useState<LiveHub[]>([]);

  useEffect(() => {
    fetch("/api/hubs")
      .then((res) => res.json())
      .then((json) => setHubs(Array.isArray(json.data) ? json.data : []))
      .catch(() => setHubs([]));
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSlide((current) => (current + 1) % SLIDES.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, []);

  const liveHubs = hubs.filter((hub) => {
    const lat = Number(hub.latitude);
    const lng = Number(hub.longitude);
    return Number.isFinite(lat) && Number.isFinite(lng);
  });
  const currentYard =
    liveHubs.find((hub) => hub.hubCode === "01") ||
    liveHubs.find((hub) =>
      /lucknow/i.test(`${hub.city || ""} ${hub.hubLocation || ""}`)
    );
  const startHub = currentYard;
  const endHub = currentYard;
  const startLat = Number(startHub?.latitude) || 26.86581;
  const startLng = Number(startHub?.longitude) || 81.014562;
  const endLat = Number(endHub?.latitude) || 26.86581;
  const endLng = Number(endHub?.longitude) || 81.014562;
  const startLabel = startHub?.hubName || "M.N. Energy & Irfaan Pvt Ltd";
  const endLabel = endHub?.hubName || "M.N. Energy & Irfaan Pvt Ltd";
  const cityLine = currentYard?.city || "Lucknow";
  const active = SLIDES[slide];

  return (
    <section id="home" className="relative overflow-x-hidden scroll-mt-28 bg-[#F7F4EE] sm:scroll-mt-40">
      <style>{`
        @keyframes evuddy-draw {
          0% { stroke-dashoffset: 900; }
          100% { stroke-dashoffset: 0; }
        }
        @keyframes evuddy-dash {
          to { stroke-dashoffset: -48; }
        }
        .evuddy-draw { stroke-dasharray: 900; animation: evuddy-draw 3.2s ease forwards; }
        .evuddy-dash { stroke-dasharray: 6 10; animation: evuddy-dash 1.4s linear infinite; }
        @media (prefers-reduced-motion: reduce) {
          .evuddy-draw, .evuddy-dash { animation: none !important; }
        }
      `}</style>

      <div className="page-under-nav home-hero-shell">
        <FestiveHomeMast />
        <div className="mx-auto grid max-w-[1440px] items-center gap-6 px-4 pb-0 sm:px-8 lg:grid-cols-[0.88fr_1.12fr] lg:gap-10 lg:px-12">
        <div className="flex flex-col justify-center py-7 pr-0 lg:py-12 lg:pr-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#5F6B63] sm:text-[11px] sm:tracking-[0.28em]">
            {festive ? festive.welcomeTitle : "India's smart EV rental"}
          </p>
          <h1 className="font-display mt-3 text-[clamp(2.25rem,9vw,4.6rem)] font-medium leading-[1.02] tracking-[-0.035em] text-[#1C1917] sm:mt-5">
            Ride the city.
            <span className="mt-1 block italic text-[#1F6B4A]">Own the journey.</span>
          </h1>
          <p className="mt-4 max-w-md text-[15px] leading-[1.65] text-[#5C635E] sm:mt-6 sm:text-base sm:leading-8">
            Book an EVUDDY scooter from a live hub — hourly to monthly, or Rent to Own.
            <span className="mt-2 block text-[#1F6B4A]">
              {festive ? festive.welcomeBody : "Book in minutes. Ride the city. Make the ride yours."}
            </span>
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:mt-8 sm:flex-row sm:items-center sm:gap-3">
            <Link href="/ride-options" className="block w-full rounded-[14px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F6B4A] sm:w-auto">
              <span className="home-primary-cta inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#1F6B4A] px-8 text-sm font-semibold tracking-[0.04em] text-white transition hover:bg-[#18573c] sm:w-auto">
                Book an EV
                <ArrowRight className="h-4 w-4" />
              </span>
            </Link>
            <Link href="/ride-options" className="block w-full rounded-[14px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F6B4A] sm:w-auto">
              <span className="inline-flex min-h-11 w-full items-center justify-center rounded-[14px] px-4 text-sm font-medium text-[#1C1917] transition hover:text-[#1F6B4A] sm:w-auto sm:border sm:border-[#1C1917]/15 sm:px-6">
                Rent to Own ₹300/day
              </span>
            </Link>
          </div>
        </div>

        <div className="home-hero-media relative aspect-[1.45/1] min-h-[230px] overflow-hidden rounded-[1.25rem] bg-[#EDE8DE] shadow-[0_14px_36px_rgba(22,32,25,0.10)] sm:aspect-[1.6/1] sm:min-h-0 lg:aspect-[1.1/1]">
          {SLIDES.map((item, index) => {
            const prev = (slide + SLIDES.length - 1) % SLIDES.length;
            const visible = index === slide || (slide !== 0 && index === prev);
            if (!visible) return null;
            return (
              <HomeImg
                key={item.src}
                src={item.src}
                alt={item.title}
                priority={index === 0 && slide === 0}
                className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-500 ${
                  index === slide ? "opacity-100" : "opacity-0"
                }`}
              />
            );
          })}
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-[#1C1917]/70 to-transparent px-5 py-4">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-white">{active.kicker}</p>
            <div className="flex gap-2">
              {SLIDES.map((item, index) => (
                <button
                  key={item.src}
                  type="button"
                  aria-label={item.title}
                  onClick={() => setSlide(index)}
                  className={`h-1.5 w-6 transition ${index === slide ? "bg-white" : "bg-white/35"}`}
                />
              ))}
            </div>
          </div>
        </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] px-4 pb-12 pt-2 sm:px-8 lg:px-12">
        <div className="rounded-[1.5rem] border border-[#E9E6DE] bg-white p-4 shadow-[0_12px_32px_rgba(22,32,25,0.06)] sm:p-7">
          <div className="mb-4 flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#50625A]">
              Ride map
            </p>
            <p className="min-w-0 max-w-full truncate text-left text-[11px] leading-4 tracking-[0.06em] text-[#1F6B4A] sm:max-w-[55%] sm:text-right sm:tracking-[0.08em]">
              {cityLine} · Example route
            </p>
          </div>
          <div className="relative h-[220px] overflow-hidden rounded-[1.25rem] bg-[#F2F4EF] sm:h-[300px]">
            <svg viewBox="0 0 960 440" preserveAspectRatio="xMidYMid meet" className="h-full w-full" fill="none" aria-label="Illustrative scooter route from hub to yard">
              <defs>
                <pattern id="gps-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#E4DDD2" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width="960" height="440" fill="url(#gps-grid)" />
              <path
                d="M80 286 C 220 146, 340 378, 500 242 S 760 380, 880 246"
                stroke="#E4DDD2"
                strokeWidth="14"
                strokeLinecap="round"
              />
              <path
                id="evuddy-route"
                className="evuddy-draw"
                d="M80 286 C 220 146, 340 378, 500 242 S 760 380, 880 246"
                stroke="#1F6B4A"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <path
                className="evuddy-dash"
                d="M80 286 C 220 146, 340 378, 500 242 S 760 380, 880 246"
                stroke="#1C1917"
                strokeWidth="1"
                strokeLinecap="round"
                opacity="0.28"
              />
              <a href={googleMapsUrl(startLat, startLng, `EVUDDY ${startLabel}`)} target="_blank" rel="noreferrer">
                <circle cx="80" cy="286" r="9" fill="#1F6B4A" />
                <text x="80" y="320" textAnchor="middle" fill="#5F6B63" fontSize="13" letterSpacing="1.5">
                  HUB
                </text>
              </a>
              <a href={googleMapsUrl(endLat, endLng, `EVUDDY ${endLabel}`)} target="_blank" rel="noreferrer">
                <circle cx="880" cy="246" r="9" fill="#1C1917" />
                <text x="880" y="280" textAnchor="middle" fill="#5F6B63" fontSize="13" letterSpacing="1.5">
                  YARD
                </text>
              </a>
              <g>
                <animateMotion dur="14s" repeatCount="indefinite" rotate="auto">
                  <mpath href="#evuddy-route" />
                </animateMotion>
                <image
                  href="/brand/evuddy-scooter-marker.png"
                  x="-140"
                  y="-100"
                  width="280"
                  height="200"
                  preserveAspectRatio="xMidYMid meet"
                />
              </g>
            </svg>
          </div>
        </div>
      </div>
    </section>
  );
}
