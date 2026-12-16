import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `npm run dev` behind a free tunnel (cloudflared / ngrok / VS Code port forwarding), so roommates
  // anywhere can open the share link while the host stays on localhost.
  allowedDevOrigins: ["*.trycloudflare.com", "*.ngrok-free.app", "*.devtunnels.ms"],
  // Netlify builds set NETLIFY=true. Bake the storage choice into the server
  // bundle there, since netlify.toml env isn't visible to functions at runtime.
  ...(process.env.NETLIFY
    ? { env: { SQUADORDER_STORAGE: process.env.SQUADORDER_STORAGE || "blobs" } }
    : {}),
};

export default nextConfig;
