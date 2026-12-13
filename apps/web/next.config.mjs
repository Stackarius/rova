/** @type {import('next').NextConfig} */
const apiProxyTarget = process.env.API_PROXY_TARGET || "http://127.0.0.1:8080";

const nextConfig = {
  // Keep dev and production output apart so a concurrent `next build`
  // can never corrupt the running dev server (and vice versa).
  distDir:
    process.env.NEXT_DIST_DIR || (process.env.NODE_ENV === "development" ? ".next-dev" : ".next"),
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    // Tree-shake barrel imports from icon/animation packages.
    optimizePackageImports: ["lucide-react", "framer-motion"]
  },
  eslint: {
    ignoreDuringBuilds: true
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiProxyTarget}/api/:path*`
      }
    ];
  }
};

export default nextConfig;
