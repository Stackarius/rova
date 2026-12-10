import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/features/auth/auth-context";
import { ServiceWorkerRegistrar } from "@/components/service-worker";

export const metadata: Metadata = {
  title: "OAU Seat — Digital campus transport",
  description:
    "Digital transport tickets for OAU campus shuttles, with queue visibility and fleet coordination.",
  manifest: "/manifest.webmanifest",
  applicationName: "OAU Seat",
  appleWebApp: {
    capable: true,
    title: "OAU Seat",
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
  themeColor: "#FFFFFF"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>{children}</AuthProvider>
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
