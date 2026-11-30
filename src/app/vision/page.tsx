import type { Metadata } from "next";

import Navbar from "../Navbar/Navbar";
import VisionMission from "../components/VisionMission/VisionMission";
import Footer from "../components/Footer/Footer";

export const metadata: Metadata = {
  title: "Vision | EVUDDY",
  description:
    "EVUDDY's mission is affordable, accessible, asset-building electric mobility. Our vision is a future where every ride can lead to ownership.",
  alternates: { canonical: "/vision" },
};

export default function Page() {
  return (
    <main>
      <Navbar />
      <div className="page-under-nav">
        <VisionMission />
      </div>
      <Footer />
    </main>
  );
}
