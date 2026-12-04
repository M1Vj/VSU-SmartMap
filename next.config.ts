import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
let supabaseHost: string | undefined;
let supabaseProtocol: "http" | "https" = "https";
let supabasePort: string | undefined;

if (supabaseUrl && typeof supabaseUrl === "string") {
  try {
    const parsedSupabaseUrl = new URL(supabaseUrl);
    supabaseHost = parsedSupabaseUrl.hostname;
    if (
      parsedSupabaseUrl.protocol === "http:" &&
      (supabaseHost === "127.0.0.1" || supabaseHost === "localhost")
    ) {
      supabaseProtocol = "http";
      supabasePort = parsedSupabaseUrl.port || undefined;
    }
  } catch (error) {
    console.warn("Invalid NEXT_PUBLIC_SUPABASE_URL format. Expected a valid URL, got:", supabaseUrl, error);
  }
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: {
    root: __dirname,
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "12mb",
    },
  },
  images: {
    remotePatterns: supabaseHost
      ? [
        {
          protocol: supabaseProtocol,
          hostname: supabaseHost,
          ...(supabasePort ? { port: supabasePort } : {}),
        },
      ]
      : [],
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Service-Worker-Allowed",
            value: "/",
          },
        ],
      },
    ];
  },
};

export default withBundleAnalyzer(nextConfig);
