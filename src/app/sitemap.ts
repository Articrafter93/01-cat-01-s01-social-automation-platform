import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Only the pages that open without a session. The rest redirect to the login.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/login`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.3 },
  ];
}
