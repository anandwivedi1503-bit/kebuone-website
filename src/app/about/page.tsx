import type { Metadata } from "next";

import Navbar from "../Navbar/Navbar";
import AboutUs from "../components/AboutUs/AboutUs";
import Footer from "../components/Footer/Footer";

export const metadata: Metadata = {
  title: "About Us | EVUDDY",
  description:
    "EVUDDY is building India's next-generation EV mobility ecosystem through B2B, B2C and Rent-to-Own solutions.",
  alternates: { canonical: "/about" },
};

export default function Page() {
  return (
    <main>
      <Navbar />
      <div className="page-under-nav">
        <AboutUs />
      </div>
      <Footer />
    </main>
  );
}
