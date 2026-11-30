import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Rider Registration | EVUDDY",
  robots: { index: false, follow: true },
};

export default function RegistrationLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
