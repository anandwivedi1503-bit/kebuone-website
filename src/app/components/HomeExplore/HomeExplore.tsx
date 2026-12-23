import HolidaySectionNote from "../Festive/HolidaySectionNote";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

const destinations = [
  { title: "Rental plans", detail: "Daily, weekly and monthly", href: "#plans", image: "/brand/scene-city-16x9.png", tone: "mint" },
  { title: "Rent to Own", detail: "Explore the ownership plan", href: "/rent-to-own", image: "/brand/scene-dealer-showroom.png", tone: "gold" },
  { title: "Pickup hubs", detail: "Find your handover location", href: "#network", image: "/brand/evuddy-hub-pickup.jpg", tone: "sky" },
];

export default function HomeExplore() {
  return (
    <section className="home-explore" aria-label="Explore EVUDDY">
      <div className="home-explore-inner">
        <div className="home-explore-heading">
          <p className="home-section-kicker">Explore EVUDDY</p>
          <HolidaySectionNote section="explore" />
            <h2>What would you like to do?</h2>
        </div>
        <div className="home-explore-grid">
          {destinations.map((item) => (
            <Link key={item.title} href={item.href} className={`home-explore-card home-explore-${item.tone}`}>
              <div className="home-explore-copy">
                <h3>{item.title}</h3>
                <p>{item.detail}</p>
                <span className="home-explore-arrow" aria-hidden="true"><ArrowUpRight size={17} /></span>
              </div>
              <div className="home-explore-image">
                <Image src={item.image} alt="" fill sizes="(max-width: 640px) 90px, 150px" />
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
