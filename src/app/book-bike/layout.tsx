import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Book an EVUDDY Scooter",
  robots: { index: false, follow: true },
};

export default function BookBikeLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
