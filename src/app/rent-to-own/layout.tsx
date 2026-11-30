import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "EVUDDY Rent to Own Booking",
  robots: { index: false, follow: true },
};

export default function RentToOwnLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
