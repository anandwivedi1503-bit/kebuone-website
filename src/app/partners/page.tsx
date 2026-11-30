import type { Metadata } from "next";

import Navbar from "../Navbar/Navbar";
import AnchorScroll from "../components/AnchorScroll/AnchorScroll";
import FleetPartnerInvestment from "../components/FleetPartnerInvestment/FleetPartnerInvestment";
import PartnerForm from "../components/PartnerForm/PartnerForm";
import Footer from "../components/Footer/Footer";

export const metadata: Metadata = {
  title: "EVUDDY Fleet Partner Investment",
  description: "Explore the EVUDDY fleet partner program and apply to invest in electric scooter operations.",
  alternates: { canonical: "/partners" },
};

export default function PartnersPage() {
  return (
    <main>
      <AnchorScroll />
      <Navbar />
      <div className="page-under-nav">
        <FleetPartnerInvestment />
        <PartnerForm />
      </div>
      <Footer />
    </main>
  );
}
