const PLATFORMS = [
  { name: "Swiggy", tone: "work-platform-swiggy" },
  { name: "zomato", tone: "work-platform-zomato" },
  { name: "blinkit", tone: "work-platform-blinkit" },
  { name: "Flipkart Minutes", tone: "work-platform-flipkart" },
  { name: "zepto", tone: "work-platform-zepto" },
  { name: "Instamart", tone: "work-platform-instamart" },
];

export default function HomePartners() {
  return (
    <section aria-label="Delivery platforms riders work with" className="home-platforms">
      <div className="mx-auto max-w-[1440px] px-5 py-8 sm:px-8 sm:py-10 lg:px-12">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-sm">
            <p className="home-section-kicker">Made for delivery shifts</p>
            <p className="mt-1 text-sm leading-6 text-[#657169]">
              A practical electric ride for delivery shifts and everyday city miles.
            </p>
          </div>
          <div className="home-platform-list lg:max-w-4xl lg:flex-1" aria-label="Rider delivery platforms">
            {PLATFORMS.map((platform) => (
              <span key={platform.name} className={`home-platform-wordmark ${platform.tone}`}>
                {platform.name}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
