import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The repo root has its own package-lock (the API); this app is self-contained.
  turbopack: { root: path.join(__dirname) },
};

export default nextConfig;
