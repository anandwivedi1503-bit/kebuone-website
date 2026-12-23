"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ArrowRight, X } from "lucide-react";
import type { FestiveCampaign } from "@/lib/festiveCalendar";

export default function HolidayWelcomePoster({
  campaign, onClose,
}: { campaign: FestiveCampaign; onClose: () => void }) {
  const christmas = campaign.theme === "christmas";
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [onClose]);
  return (
    <div className="holiday-welcome-backdrop" role="dialog" aria-modal="true" aria-labelledby="holiday-welcome-title">
      <div className={`holiday-welcome-card ${christmas ? "holiday-welcome-christmas" : "holiday-welcome-newyear"}`}>
        <button ref={closeRef} type="button" onClick={onClose} className="holiday-welcome-close" aria-label="Close festive poster"><X size={20} /></button>
        <div className="holiday-welcome-art">
          {/* Decorative campaign image with live, accessible typography. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={christmas ? "/brand/christmas-poster-v2.webp" : "/brand/newyear-poster-v2.webp"} alt="" />
          <div className="holiday-welcome-title">
            <p>EVUDDY · FESTIVE EDITION</p>
            <h2 id="holiday-welcome-title">{campaign.welcomeTitle}</h2>
          </div>
        </div>
        <div className="holiday-welcome-bottom">
          <p>{christmas ? "Celebrate the season, ride electric." : "A fresh year of electric rides."}</p>
          <div className="holiday-welcome-actions">
            <Link href="/ride-options" onClick={onClose}>Explore rides <ArrowRight size={16} aria-hidden="true" /></Link>
            <button type="button" onClick={onClose}>Continue to site</button>
          </div>
        </div>
      </div>
    </div>
  );
}
