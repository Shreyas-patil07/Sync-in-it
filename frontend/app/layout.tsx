// SPDX-License-Identifier: Apache-2.0
import type { Metadata, Viewport } from "next";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { SITE_NAME, SITE_URL, SITE_DESCRIPTION } from "@/lib/site-config";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: SITE_URL,
  title: {
    default: "Sync In It — Listen together.",
    template: "%s | Sync In It",
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  alternates: { canonical: "/" },
  icons: {
    icon: [{ url: "/images/sync_in_it.svg", type: "image/svg+xml" }],
    // Apple touch icons use the PNG fallback for broad device compatibility.
    apple: [{ url: "/images/sync_in_it.png", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: "Sync In It — Listen together.",
    description: SITE_DESCRIPTION,
    url: "/",
    images: [{
      url: "/opengraph-image",
      width: 1200,
      height: 630,
      alt: "Sync In It — one source, many listeners",
    }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Sync In It — Listen together.",
    description: SITE_DESCRIPTION,
    images: ["/opengraph-image"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
};

export const viewport: Viewport = {
  themeColor: "#111315",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <div className="app-shell">
          <SiteHeader />
          {children}
          <SiteFooter />
        </div>
      </body>
    </html>
  );
}
