import type { MetadataRoute } from "next";

/** Private CRM: only the legal pages (needed for Meta app review) may be crawled. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/legal/",
      disallow: "/",
    },
  };
}
