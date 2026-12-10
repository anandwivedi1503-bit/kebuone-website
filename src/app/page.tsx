import type { Metadata } from "next";
import Navbar from "./Navbar/Navbar";
import AnchorScroll from "./components/AnchorScroll/AnchorScroll";
import Hero from "./components/Hero/Hero";
import HomePartners from "./components/HomePartners/HomePartners";
import HomePlans from "./components/HomePlans/HomePlans";
import HomeHub from "./components/HomeHub/HomeHub";
import HowItWorks from "./components/HowItWorks/HowItWorks";
import PartnerSpotlight from "./components/PartnerSpotlight/PartnerSpotlight";
import RiderReviews from "./components/RiderReviews/RiderReviews";
import Footer from "./components/Footer/Footer";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return (
    <main className="evuddy-home">
      <AnchorScroll />
      <Navbar />
      <Hero />
      <HomePartners />
      <HomePlans />
      <HomeHub />
      <HowItWorks />
      <PartnerSpotlight />
      <RiderReviews />
      <Footer />
    </main>
  );
}
