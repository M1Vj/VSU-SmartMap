import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";
import { ptSans, sourceCodePro } from "@/lib/typography";
import { SkipLink } from "@/components/skip-link";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import { NavigationProgress } from "@/components/navigation-progress";
import { Toaster } from "@/components/ui/sonner";
import { TourNudge } from "@/components/help/tour-nudge";
import { MapStyleProvider } from "@/lib/context/map-style-context";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { SyncProvider } from "@/components/providers/sync-provider";
import { AppLoggingProvider } from "@/components/observability/app-logging-provider";
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/lib/seo";
import "./globals.css";

// metadataBase decides where crawlers fetch og:image from, so a host that does
// not resolve turns every shared link into a blank preview card. Resolved in
// lib/seo so robots.txt and the sitemap cannot claim a different origin.
const defaultUrl = SITE_URL;
const shouldEnableVercelAnalytics = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const supabaseOrigin = (() => {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : null;
  } catch {
    return null;
  }
})();

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#166534" },
    { media: "(prefers-color-scheme: dark)", color: "#121b15" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(defaultUrl),
  title: {
    default: SITE_TITLE,
    template: `%s | ${SITE_TITLE}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_TITLE,
  generator: "Next.js",
  publisher: SITE_TITLE,
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: SITE_TITLE,
  },
  icons: {
    icon: [
      { url: "/favicon.ico?v=20260709", sizes: "any" },
      { url: "/icons/icon-192x192.png?v=20260709", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png?v=20260709", sizes: "1024x1024", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png?v=20260709",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: defaultUrl,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    siteName: SITE_TITLE,
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Campus SmartMap for VSU preview with an unofficial student-led campus map disclaimer",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/og-image.png"],
  },
  verification: {
    google: "QEaVt0p58N8prtIVnsV9aIZV3Ezp_Q1JycBe2A81hR8",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Reading the request CSP nonce forces per-request rendering so Next can
  // stamp the proxy-generated nonce onto its inline bootstrap and flight
  // scripts; prerendered HTML cannot carry a per-request nonce.
  const nonce = await headers()
    .then((requestHeaders) =>
      requestHeaders.get("content-security-policy")?.match(/nonce-([A-Za-z0-9]+)/)?.[1] ?? null,
    );
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {supabaseOrigin && (
          <link rel="preconnect" href={supabaseOrigin} crossOrigin="anonymous" />
        )}
        <link rel="dns-prefetch" href="https://tiles.openfreemap.org" />
        <link rel="dns-prefetch" href="https://server.arcgisonline.com" />
      </head>
      <body className={`${ptSans.variable} ${sourceCodePro.variable} antialiased`} suppressHydrationWarning>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
            nonce={nonce ?? undefined}
          >
          <MapStyleProvider>
            <SyncProvider>
              <NavigationProgress />
              <Toaster />
              <TourNudge />
              <ServiceWorkerRegistration />
              <AppLoggingProvider />
              <SkipLink />
              {children}
            </SyncProvider>
            {shouldEnableVercelAnalytics && <Analytics />}
            {shouldEnableVercelAnalytics && <SpeedInsights />}
          </MapStyleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
