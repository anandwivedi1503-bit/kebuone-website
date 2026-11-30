import type { Metadata } from "next";

import Navbar from "../Navbar/Navbar";
import ContactUs from "../components/ContactUs/ContactUs";
import Footer from "../components/Footer/Footer";

export const metadata: Metadata = {
  title: "Contact EVUDDY | Electric Scooter Rentals",
  description: "Contact EVUDDY for electric scooter rentals, fleet partnerships, and customer support.",
  alternates: { canonical: "/contact" },
};

export default function Page() {
  return (
    <main>
      <Navbar />
      <div className="page-under-nav">
        <ContactUs />
      </div>
      <Footer />
    </main>
  );
}
