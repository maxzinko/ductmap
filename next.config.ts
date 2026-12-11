import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-hosting: `next build` emits a minimal server in .next/standalone for the Docker image.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // The admin opens on the requests inbox.
  async redirects() {
    return [{ source: "/admin", destination: "/admin/requests", permanent: false }];
  },
};

export default nextConfig;
