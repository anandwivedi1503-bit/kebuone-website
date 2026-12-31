import Link from "next/link";
import { ArrowRight, MapPin, Sparkles } from "lucide-react";
import type { FestivePresentation } from "@/lib/festiveCalendar";

export default function HolidayHero({ campaign }: { campaign: FestivePresentation }) {
  const christmas = campaign.theme === "christmas";
  return (
    <section id="home" className={`holiday-hero ${christmas ? "holiday-christmas" : "holiday-newyear"}`}>
      <div className="holiday-hero-inner">
        <div className="holiday-poster">
          <div className="holiday-poster-copy">
            <div className="holiday-poster-kicker"><Sparkles size={16} aria-hidden="true" /> EVUDDY FESTIVE EDITION</div>
            <h1>{campaign.welcomeTitle}</h1>
            <p className="holiday-poster-body">{campaign.welcomeBody}</p>
            <div className="holiday-poster-actions">
              <Link href="/ride-options" className="holiday-poster-action">Explore rides <ArrowRight size={18} aria-hidden="true" /></Link>
              <span className="holiday-poster-location"><MapPin size={16} aria-hidden="true" /> Vishesh Khand Hub</span>
            </div>
          </div>
          <div className="holiday-poster-art">
            {/* Campaign artwork is shared with the EVUDDY app. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={campaign.heroImage} alt={christmas ? "EVUDDY scooter in a Christmas city scene" : "EVUDDY scooter under New Year fireworks"} />
          </div>
        </div>
      </div>
    </section>
  );
}
