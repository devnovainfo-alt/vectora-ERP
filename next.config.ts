import type { NextConfig } from "next";

const securityHeaders = [
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["web-push"],
  outputFileTracingIncludes: {
    "/presentation-vectora-digital.pdf": ["./assets/presentation-vectora-digital.pdf"],
    "/api/desktop/download": ["./desktop/windows/VectoraAgenda.exe", "./desktop/erp/VectoraERP.exe"],
    "/api/desktop/update": ["./desktop/erp/VectoraERP.exe"],
    "/api/mobile/download": ["./mobile/releases/Vectora-ERP.apk"],
  },
  experimental: {
    useOffline: true,
    serverActions: {
      allowedOrigins: ["erp.boostera.digital", "boostera.digital", "www.boostera.digital", "zidane-dev.dz", "www.zidane-dev.dz", "vectora-erp-taupe.vercel.app"],
      bodySizeLimit: "8mb",
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
