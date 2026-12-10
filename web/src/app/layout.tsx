import type { Metadata } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/800.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./globals.css";
import { LanguageProvider } from "@/components/LanguageProvider";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { getMetadata } from "@/lib/data";
import { withBasePath } from "@/lib/basePath";

const _layoutMeta = getMetadata();

export const metadata: Metadata = {
  title: "AI Claims Radar — US & China AI Claims & Predictions Tracker (2022–2026)",
  description: `Evidence-first intelligence tracker verifying public AI predictions, structural theses, and safety commitments across ${_layoutMeta.total_persons} US & China AI leaders and ${_layoutMeta.total_official_labs} frontier labs.`,
  icons: {
    icon: [
      { url: withBasePath("/favicon.svg"), type: "image/svg+xml" },
      { url: withBasePath("/logo-512.png"), sizes: "512x512", type: "image/png" },
    ],
    apple: [
      {
        url: withBasePath("/apple-touch-icon.png"),
        sizes: "180x180",
        type: "image/png",
      },
    ],
    shortcut: [withBasePath("/favicon.svg")],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const datasetMeta = getMetadata();

  return (
    <html lang="en">
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased">
        <LanguageProvider>
          <div className="flex min-h-screen flex-col">
            <SiteHeader metadata={datasetMeta} />
            <main className="flex-1">{children}</main>
            <SiteFooter metadata={datasetMeta} />
          </div>
        </LanguageProvider>
      </body>
    </html>
  );
}
