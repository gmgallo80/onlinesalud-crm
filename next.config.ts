import type { NextConfig } from "next";

import { BASE_PATH } from "./src/lib/base-path";

const nextConfig: NextConfig = {
  // Published at https://opcionesdesalud.com.ar/crm (see src/lib/base-path.ts).
  basePath: BASE_PATH,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/**",
      },
    ],
  },
  async redirects() {
    // The old address (crm-onlinesalud.gerardomgallo.com) now lives at opcionesdesalud.com.ar/crm.
    return [
      { source: "/", destination: "https://opcionesdesalud.com.ar/crm", basePath: false, permanent: false },
      { source: "/admin/:path*", destination: "https://opcionesdesalud.com.ar/crm/admin/:path*", basePath: false, permanent: false },
      { source: "/login", destination: "https://opcionesdesalud.com.ar/crm/login", basePath: false, permanent: false },
    ];
  },
  async headers() {
    return [
      {
        // Private fichas: the URL is the secret. Never indexed, never sent as referrer.
        source: "/fichas/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive, noimageindex" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
