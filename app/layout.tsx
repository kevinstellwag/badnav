import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "De Slechtste Route",
  description: "Navigatie, maar dan expres verkeerd. Omwegen, ponten en rotondes met liefde samengesteld.",
  applicationName: "De Slechtste Route",
  appleWebApp: {
    capable: true,
    title: "Slechtste Route",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef0f3" },
    { media: "(prefers-color-scheme: dark)", color: "#161a21" },
  ],
};

// Zet het thema vóór de eerste paint, zodat er geen witte flits is.
const themeScript = `(function(){try{var t=localStorage.getItem('dsr-theme');if(!t){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}if(t==='dark')document.documentElement.classList.add('dark')}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
