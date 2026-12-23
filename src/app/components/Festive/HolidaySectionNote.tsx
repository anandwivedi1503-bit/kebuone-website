"use client";

import { Sparkles } from "lucide-react";
import { useFestiveLive } from "./FestiveLive";

const notes = {
  christmas: {
    explore: "Explore the Christmas season with EVUDDY",
    plans: "Find a flexible plan for the festive week.",
    hub: "Plan your Christmas pickup at the hub.",
    steps: "Your festive ride starts here.",
    faq: "Christmas travel questions, answered.",
    places: "A festive city, ready to explore.",
  },
  newyear: {
    explore: "Explore EVUDDY for the new year",
    plans: "Choose a rental pace for the year ahead.",
    hub: "Plan your first pickup of the new year.",
    steps: "Start the year with a clear booking journey.",
    faq: "New year booking questions, answered.",
    places: "More city journeys in the year ahead.",
  },
};

export default function HolidaySectionNote({ section }: { section: keyof typeof notes.christmas }) {
  const { campaign } = useFestiveLive();
  if (campaign?.theme !== "christmas" && campaign?.theme !== "newyear") return null;
  return <p className="holiday-section-note"><Sparkles size={14} aria-hidden="true" />{notes[campaign.theme][section]}</p>;
}
