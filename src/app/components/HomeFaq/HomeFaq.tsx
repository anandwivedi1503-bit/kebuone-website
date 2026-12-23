import HolidaySectionNote from "../Festive/HolidaySectionNote";
import Link from "next/link";
import { ArrowRight, ChevronDown } from "lucide-react";

const QUESTIONS = [
  {
    question: "Which cities can I book in?",
    answer:
      "Bookings are available only in cities with an active EVUDDY pickup hub. The hub section above shows current Lucknow availability and address details.",
  },
  {
    question: "What is included in each rental plan?",
    answer:
      "Daily, weekly and monthly plans show their current rates, service details and battery-swap allowance on the plan cards. Allowances vary by plan, so check the selected plan before booking.",
  },
  {
    question: "How do I collect the scooter?",
    answer:
      "Complete the booking steps and any payment due. The pickup OTP is verified by the hub team before the scooter is handed over.",
  },
  {
    question: "Can I pay cash at the yard?",
    answer:
      "If cash at the yard is offered for your booking, request it in the payment step. The yard manager records the amount collected; the pickup OTP follows once the due amount is confirmed. A cash request alone does not count as payment.",
  },
  {
    question: "When will I see the rent and deposit amounts?",
    answer:
      "The booking summary shows the rental amount, applicable taxes, refundable deposit and payment schedule before you confirm. Review that breakdown before paying.",
  },
];

export default function HomeFaq() {
  return (
    <section className="home-faq-section scroll-mt-28" aria-labelledby="home-faq-title">
      <div className="mx-auto grid max-w-[1280px] gap-10 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[.72fr_1.28fr] lg:gap-16 lg:px-12">
        <div>
          <HolidaySectionNote section="faq" />
            <p className="home-section-kicker">Good to know</p>
          <h2 id="home-faq-title" className="home-section-title mt-3">
            A few clear answers<span>before you book.</span>
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-7 text-[#5F6D64]">
            Check the current plan and booking summary for the details that apply to your ride.
          </p>
          <Link href="/ride-options" className="home-faq-link mt-6 inline-flex items-center gap-2">
            Explore ride options <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        <div className="home-faq-list">
          {QUESTIONS.map((item) => (
            <details key={item.question} className="home-faq-item">
              <summary>
                <span>{item.question}</span>
                <ChevronDown size={18} aria-hidden="true" />
              </summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
