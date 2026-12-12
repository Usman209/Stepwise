import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // pnpm workspace: dependencies resolve through the repo root's node_modules/.pnpm store.
  turbopack: { root: path.join(__dirname, "..", "..") },
};

export default nextConfig;
