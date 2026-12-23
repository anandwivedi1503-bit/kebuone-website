import HolidaySectionNote from "../Festive/HolidaySectionNote";
import { BRAND, SCOOTER_FRAME, SCOOTER_IMG } from "@/lib/brandMedia";
import HomeImg from "../HomeMedia/HomeImg";

const places = [
  {
    src: BRAND.cityCommute,
    kicker: "Street",
    title: "City commute",
    alt: "EVUDDY scooter in dense Indian city traffic",
  },
  {
    src: BRAND.afterWork,
    kicker: "Evening",
    title: "After work",
    alt: "Rider coming home after work on an EVUDDY scooter",
  },
  {
    src: BRAND.highway,
    kicker: "On the road",
    title: "Beyond the rush",
    alt: "EVUDDY scooter on an open Indian road",
  },
  {
    src: BRAND.houseParked,
    kicker: "Home",
    title: "Parked at gate",
    alt: "EVUDDY scooter parked at a home courtyard",
  },
];

export default function HomePlaces() {
  return (
    <section className="home-places-section bg-[#1C1917]">
      <div className="mx-auto max-w-[1440px] px-5 py-16 sm:px-8 sm:py-20 lg:px-12">
        <HolidaySectionNote section="places" />
            <p className="home-places-kicker text-[11px] font-medium uppercase tracking-[0.22em] text-white/65">
          Made for the miles in between
        </p>
        <h2 className="font-display mt-3 max-w-xl text-3xl font-medium text-white sm:text-4xl">
          One EV, more ways <span className="italic text-[#A8E6C3]">to move through your day.</span>
        </h2>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4">
        {places.map((place) => (
          <figure key={place.title} className="home-place-card overflow-hidden bg-[#1C1917]">
            <div className={`home-place-image aspect-[3/2] ${SCOOTER_FRAME}`}>
              <HomeImg src={place.src} alt={place.alt} className={SCOOTER_IMG} />
            </div>
            <figcaption className="home-place-caption bg-[#1C1917] px-5 py-5 text-white">
              <p className="text-[11px] uppercase tracking-[0.2em] text-white/70">{place.kicker}</p>
              <p className="font-display mt-1 text-2xl font-medium">{place.title}</p>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
