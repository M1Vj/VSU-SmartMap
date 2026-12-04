import type { MetadataRoute } from "next";

import { SITE_URL as siteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Keep /geo-debug crawlable so search engines can fetch the page and
      // observe its `noindex, nofollow` directive instead of blocking it here.
      disallow: ["/admin/", "/owner/", "/api/", "/offline"],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
