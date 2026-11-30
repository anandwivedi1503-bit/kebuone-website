import type { MetadataRoute } from "next";

const siteUrl = "https://www.evuddy.com";
const publicPaths = [
  "/",
  "/about",
  "/vision",
  "/Leadership",
  "/careers",
  "/contact",
  "/partners",
  "/partners/dealer",
  "/partners/distributor",
  "/ride-options",
  "/privacy-policy",
  "/refund-policy",
  "/terms-and-conditions",
];

export default function sitemap(): MetadataRoute.Sitemap {
  return publicPaths.map((path) => ({
    url: new URL(path, siteUrl).toString(),
  }));
}
