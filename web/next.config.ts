import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  async rewrites() {
    const backend = process.env.RUSH_API_URL ?? "http://127.0.0.1:8000";
    return [
      { source: "/engine/:path*", destination: `${backend}/api/:path*` },
      { source: "/benchmarks/:path*", destination: `${backend}/api/artifacts/:path*` },
    ];
  },
};

export default config;
