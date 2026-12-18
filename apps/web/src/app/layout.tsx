import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { BRAND } from "@/lib/brand";
import { ToastProvider } from "@/components/app/ui";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL || "http://localhost:3000"),
  title: { default: `${BRAND.product} — ${BRAND.name}`, template: `%s · ${BRAND.name}` },
  description: BRAND.positioning,
  applicationName: BRAND.product,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    title: BRAND.product,
    description: BRAND.tagline,
    images: [{ url: "/brand/og-image.png", width: 1200, height: 630, alt: BRAND.product }],
    type: "website",
  },
  twitter: { card: "summary_large_image", title: BRAND.product, description: BRAND.tagline, images: ["/brand/og-image.png"] },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: BRAND.colors.ink,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
      </head>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
