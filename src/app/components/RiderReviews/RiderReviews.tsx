"use client";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";

type PublicReview = { stars?: number; comment?: string; displayName?: string; city?: string };

export default function RiderReviews() {
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/reviews/public", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (!cancelled && Array.isArray(json.data)) setReviews(json.data);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  if (reviews.length === 0) return null;
  return (
    <section className="home-section bg-white py-14 sm:py-20">
      <div className="mx-auto max-w-[1440px] px-5 sm:px-8 lg:px-12">
        <p className="home-section-kicker">Rider feedback</p>
        <h2 className="home-section-title mt-3">Good rides speak<span>for themselves.</span></h2>
        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {reviews.slice(0, 6).map((review, index) => (
            <motion.blockquote
              key={(review.displayName || "rider") + "-" + index}
              initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}
              className="home-review-card"
            >
              <p className="text-amber-600" aria-label={(review.stars || 0) + " stars"}>
                {"★".repeat(Number(review.stars || 0))}{"☆".repeat(Math.max(0, 5 - Number(review.stars || 0)))}
              </p>
              <p className="mt-3 text-[15px] leading-7 text-[#27362D]">“{review.comment}”</p>
              <footer className="mt-5 text-xs font-semibold uppercase tracking-[0.12em] text-[#176B45]">
                {review.displayName || "EVUDDY rider"}{review.city ? " · " + review.city : ""}
              </footer>
            </motion.blockquote>
          ))}
        </div>
      </div>
    </section>
  );
}
