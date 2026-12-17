import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page here is per-user and dynamic, so the Cache Components model isn't used.
  cacheComponents: false,
  images: { remotePatterns: [{ protocol: "https", hostname: "public.getcollectr.com" }] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
