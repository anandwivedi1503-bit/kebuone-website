"use client";

import HolidaySectionNote from "../Festive/HolidaySectionNote";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, Clock3, MapPin, Navigation, Scooter } from "lucide-react";

type Hub = {
  _id?: string; hubName?: string; hubCode?: string; hubLocation?: string; city?: string;
  latitude?: number; longitude?: number; availableBikes?: number;
  openingTime?: string; closingTime?: string;
};

export default function HomeHub() {
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/hubs?city=Lucknow", { cache: "no-store" })
      .then((response) => response.json())
      .then((json) => {
        if (cancelled) return;
        const liveHubs = Array.isArray(json?.data)
          ? json.data.filter((hub: Hub) => String(hub.city || "").toLowerCase() === "lucknow")
          : [];
        setHubs(liveHubs);
        setLoaded(true);
      })
      .catch(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, []);

  return (
    <section id="network" className="home-section home-hub-section scroll-mt-28">
      <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
        <div className="home-hub-heading">
          <div className="max-w-2xl">
            <HolidaySectionNote section="hub" />
            <p className="home-section-kicker">Pickup, made clear</p>
            <h2 className="home-section-title mt-3">A real hub.<span>A confident start.</span></h2>
            <p className="mt-4 text-[15px] leading-7 text-[#657169]">
              See the active Lucknow pickup location, check availability and meet the yard team for your verified OTP handover.
            </p>
          </div>
        </div>
        <div className="home-hub-layout mt-9">
          <div className="home-hub-visual">
            <Image
              src="/brand/evuddy-hub-pickup.jpg"
              alt="EVUDDY scooter pickup hub"
              fill
              sizes="(max-width: 900px) 100vw, 42vw"
              className="home-hub-photo"
            />
            <div className="home-hub-visual-shade" aria-hidden="true" />
            <div className="home-hub-live-pill">
              <span className="home-hub-live-dot" aria-hidden="true" />
              {loaded ? `${hubs.length} active pickup ${hubs.length === 1 ? "hub" : "hubs"}` : "Checking live hubs"}
            </div>
            <div className="home-hub-visual-caption">
              <p>EVUDDY · LUCKNOW</p>
              <h3>Meet us at the yard.</h3>
              <span>People, scooters and a clear handover.</span>
            </div>
            <div className="home-hub-photo-stamp" aria-hidden="true"><MapPin size={16} /> VISHESH KHAND</div>
          </div>
          <div className="home-hub-list">
            {!loaded ? (
              <div className="home-hub-state" role="status">Checking active pickup hubs…</div>
            ) : hubs.length === 0 ? (
              <div className="home-hub-state">Pickup availability is temporarily unavailable. Open Book EV to check again.</div>
            ) : hubs.map((hub) => {
              const lat = Number(hub.latitude);
              const lng = Number(hub.longitude);
              const hasCoordinates = Number.isFinite(lat) && Number.isFinite(lng);
              const mapsHref = hasCoordinates
                ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(lat + "," + lng)
                : null;
              return (
                <article key={hub._id || hub.hubCode || hub.hubName} className="home-hub-card">
                  <div className="home-hub-pin" aria-hidden="true"><MapPin size={23} /></div>
                  <div className="min-w-0 flex-1">
                    <p className="home-hub-city">{hub.city || "Lucknow"} · PICKUP HUB</p>
                    <h3 className="mt-1 text-xl font-semibold tracking-[-0.025em] text-[#173727]">
                      {hub.hubName || "EVUDDY pickup hub"}
                    </h3>
                    <p className="mt-2 max-w-2xl text-sm leading-6 text-[#657169]">
                      {hub.hubLocation || "Address available in Book EV"}
                    </p>
                    <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-[#536158]">
                      <span className="inline-flex items-center gap-1.5">
                        <Scooter size={15} className="text-[#176B45]" aria-hidden="true" />
                        {Number(hub.availableBikes || 0)} scooters available
                      </span>
                      {hub.openingTime && hub.closingTime ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Clock3 size={15} className="text-[#176B45]" aria-hidden="true" />
                          {hub.openingTime} – {hub.closingTime}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="home-hub-actions">
                    {mapsHref ? (
                      <a href={mapsHref} target="_blank" rel="noreferrer" className="home-hub-map-link">
                        Directions <ArrowUpRight size={16} aria-hidden="true" />
                      </a>
                    ) : null}
                    <Link href="/ride-options" className="home-hub-book-link">
                      Book here <Navigation size={15} aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
