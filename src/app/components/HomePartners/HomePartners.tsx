const WORK_TYPES = [
  "Food delivery",
  "Grocery & quick commerce",
  "Parcel and courier",
  "Daily commute",
];

export default function HomePartners() {
  return (
    <section aria-label="Everyday ride use cases" className="home-platforms">
      <div className="mx-auto max-w-[1440px] px-5 py-8 sm:px-8 sm:py-10 lg:px-12">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-sm">
            <p className="home-section-kicker">Made for the working day</p>
            <p className="mt-1 text-sm leading-6 text-[#657169]">
              One scooter for shifts, errands and getting across Lucknow.
            </p>
          </div>
          <div className="home-use-cases lg:max-w-3xl lg:flex-1">
            {WORK_TYPES.map((workType) => (
              <span key={workType} className="home-use-case">
                {workType}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
