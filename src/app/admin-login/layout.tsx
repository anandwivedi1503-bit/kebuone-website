import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Admin Login | EVUDDY",
  robots: { index: false, follow: false },
};

export default function AdminLoginLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
