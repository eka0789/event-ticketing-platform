import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* cacheComponents disabled: organizer/admin/orders pages are dynamic (force-dynamic) */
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
