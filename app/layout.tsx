import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import ServiceWorker from "@/components/ServiceWorker";

export const metadata: Metadata = {
  title: "ViaVia · de mooiste route",
  description: "ViaVia plant de mooiste route naar je bestemming: langs water, groen, uitzichtpunten en fijne plekken onderweg. Beautiful routes, planned with care.",
  applicationName: "ViaVia",
  appleWebApp: {
    capable: true,
    title: "ViaVia",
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
    { media: "(prefers-color-scheme: light)", color: "#eef0ed" },
    { media: "(prefers-color-scheme: dark)", color: "#141614" },
  ],
};

// Zet het thema vóór de eerste paint, zodat er geen witte flits is.
const themeScript = `(function(){try{var t=localStorage.getItem('dsr-theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}if(t==='dark')document.documentElement.classList.add('dark')}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <I18nProvider>{children}</I18nProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}
