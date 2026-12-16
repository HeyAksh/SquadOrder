import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Netlify builds set NETLIFY=true. Bake the storage choice into the server
  // bundle there, since netlify.toml env isn't visible to functions at runtime.
  ...(process.env.NETLIFY
    ? { env: { SQUADORDER_STORAGE: process.env.SQUADORDER_STORAGE || "blobs" } }
    : {}),
};

export default nextConfig;
