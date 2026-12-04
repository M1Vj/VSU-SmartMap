import type { MetadataRoute } from "next";

import { SITE_URL as siteUrl } from "@/lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  // Sitemap generation time is not a verified page modification date.
  return [
    "",
    "/schedule",
    "/boarding-houses",
    "/directory",
    "/events",
    "/chat",
    "/info",
  ].map((path) => ({
    url: `${siteUrl}${path}`,
    changeFrequency: "weekly",
    priority: path === "" ? 1 : 0.7,
  }));
}
