import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Geist, Geist_Mono, Noto_Sans_Devanagari } from "next/font/google";
import { presentFestiveToday } from "@/lib/festiveCalendar";
import "./globals.css";
import EvuddyAssistantGate from "./components/EvuddyAssistant/EvuddyAssistantGate";
import FestiveCelebrationGate from "./components/Festive/FestiveCelebrationGate";
import FestiveLiveProvider from "./components/Festive/FestiveLive";
import "./components/Festive/festive-themes.css";
import "./components/Festive/festive-site.css";
import "./components/Festive/festive-landing.css";

const display = Cormorant_Garamond({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const notoDeva = Noto_Sans_Devanagari({
  variable: "--font-noto-deva",
  subsets: ["devanagari"],
  weight: ["400", "600", "700"],
});


export const metadata: Metadata = {
  metadataBase: new URL("https://www.evuddy.com"),
  applicationName: "EVUDDY",
  title: "EVUDDY | Electric Scooter Rentals",
  description:
    "Book EVUDDY electric scooters in minutes. Flexible rentals and Rent to Own, with live tracking across Indian cities.",
  verification: {
    google: "p_vF69h8Tf42bdkYn55Q2Pup0QAMwisuiV63Jt8K_qA",
  },
};


export function generateViewport(): Viewport {
  const campaign = presentFestiveToday();
  return {
    width: "device-width",
    initialScale: 1,
    maximumScale: 5,
    viewportFit: "cover",
    themeColor: campaign?.logoAccent ?? "#F4C400",
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
  lang="en"
  data-scroll-behavior="smooth"
  className={`${display.variable} ${geistSans.variable} ${geistMono.variable} ${notoDeva.variable} h-full antialiased`}
>
      <body className={`${display.variable} ${geistSans.variable} ${geistMono.variable} ${notoDeva.variable} min-h-full flex flex-col font-sans`}>
        <FestiveLiveProvider>
          {children}
          <FestiveCelebrationGate />
          <EvuddyAssistantGate />
        </FestiveLiveProvider>
      </body>
    </html>
  );
}
