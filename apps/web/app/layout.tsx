import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { AuthProvider } from "@/features/auth/auth-context";
import { ServiceWorkerRegistrar } from "@/components/service-worker";
import { MotionProvider } from "@/components/motion-provider";

// Type chosen for the subject: Barlow comes from public signage (legible at
// distance and at speed); the semi-condensed cut gives headings a transit-
// signage voice, and Plex Mono makes ticket codes read like a printed receipt.
// Files are self-hosted under apps/web/fonts so builds never hit a font CDN.
const barlow = localFont({
  src: [
    { path: "../fonts/barlow-400.woff2", weight: "400", style: "normal" },
    { path: "../fonts/barlow-500.woff2", weight: "500", style: "normal" },
    { path: "../fonts/barlow-600.woff2", weight: "600", style: "normal" },
    { path: "../fonts/barlow-700.woff2", weight: "700", style: "normal" }
  ],
  variable: "--font-barlow",
  display: "swap"
});
const barlowCondensed = localFont({
  src: [
    { path: "../fonts/barlow-condensed-600.woff2", weight: "600", style: "normal" },
    { path: "../fonts/barlow-condensed-700.woff2", weight: "700", style: "normal" }
  ],
  variable: "--font-barlow-condensed",
  display: "swap"
});
const plexMono = localFont({
  src: [
    { path: "../fonts/plex-mono-400.woff2", weight: "400", style: "normal" },
    { path: "../fonts/plex-mono-500.woff2", weight: "500", style: "normal" }
  ],
  variable: "--font-plex-mono",
  display: "swap"
});

export const metadata: Metadata = {
  title: "ROVA — Digital campus transport",
  description:
    "Digital transport tickets for ROVA campus shuttles, with queue visibility and fleet coordination.",
  manifest: "/manifest.webmanifest",
  applicationName: "ROVA",
  appleWebApp: {
    capable: true,
    title: "ROVA",
    statusBarStyle: "default"
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }]
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#176B52"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${barlow.variable} ${barlowCondensed.variable} ${plexMono.variable}`}
    >
      <body>
        <MotionProvider>
          <AuthProvider>{children}</AuthProvider>
        </MotionProvider>
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
