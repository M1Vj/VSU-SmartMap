import type { MetadataRoute } from "next";

import { SITE_URL as siteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin/", "/owner/", "/api/", "/offline", "/geo-debug"],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
