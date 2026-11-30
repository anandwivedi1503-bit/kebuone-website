import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "EVUDDY Scooter Rental Plans",
  description: "Compare EVUDDY hourly, daily, weekly, and monthly electric scooter rental plans.",
  alternates: { canonical: "/ride-options" },
};

export default function RideOptionsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
