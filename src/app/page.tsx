import type { Metadata } from "next";
import Navbar from "./Navbar/Navbar";
import AnchorScroll from "./components/AnchorScroll/AnchorScroll";
import Hero from "./components/Hero/Hero";
import HomeExplore from "./components/HomeExplore/HomeExplore";
import HomePartners from "./components/HomePartners/HomePartners";
import HomeTrustBar from "./components/HomeTrustBar/HomeTrustBar";
import HomePlans from "./components/HomePlans/HomePlans";
import HomePlaces from "./components/HomePlaces/HomePlaces";
import HomeHub from "./components/HomeHub/HomeHub";
import HowItWorks from "./components/HowItWorks/HowItWorks";
import HomeFaq from "./components/HomeFaq/HomeFaq";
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
      <HomeExplore />
      <HomePartners />
      <HomeTrustBar />
      <HomePlans />
      <HomePlaces />
      <HomeHub />
      <HowItWorks />
      <HomeFaq />
      <PartnerSpotlight />
      <RiderReviews />
      <Footer />
    </main>
  );
}
