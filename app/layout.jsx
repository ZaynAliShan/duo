import "./globals.css";
import "./app-extra.css";
import NavProgress from "@/components/NavProgress";

// what WhatsApp, iMessage etc. show for a shared link: a title, a line and the picture in public/og.png (Zain, 7 Dec).
// The picture is a plain file, so a link preview never has to sign in to fetch it.
const SITE = process.env.NEXT_PUBLIC_APP_URL || "https://the-duo.vercel.app";
const DESC = "A cozy little world for two: our days, our money, our plans and the small moments in between.";
export const metadata = {
  metadataBase: new URL(SITE),
  title: "Duo 💛",
  description: DESC,
  openGraph: {
    type: "website", siteName: "Duo", title: "Duo 💛 · a little world for two", description: DESC, url: "/",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Duo, a little world for two" }],
  },
  twitter: { card: "summary_large_image", title: "Duo 💛 · a little world for two", description: DESC, images: ["/og.png"] },
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "Duo", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFF7EA" },
    { media: "(prefers-color-scheme: dark)", color: "#2B2119" },
  ],
};

// dev only: an old production service worker (serwist, cacheOnNavigation) would keep serving stale pages
const devSwKill = process.env.NODE_ENV === "development"
  ? `if("serviceWorker"in navigator){navigator.serviceWorker.getRegistrations().then(function(rs){var had=rs.length;rs.forEach(function(r){r.unregister()});if(window.caches){caches.keys().then(function(ks){ks.forEach(function(k){caches.delete(k)})})}if(had&&!sessionStorage.getItem("duo-sw-reloaded")){sessionStorage.setItem("duo-sw-reloaded","1");location.reload()}});}`
  : "";
const themeScript = `try{document.documentElement.dataset.theme=localStorage.getItem("duo-theme")==="dark"?"dark":"light";}catch(e){document.documentElement.dataset.theme="light";}`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {devSwKill && <script dangerouslySetInnerHTML={{ __html: devSwKill }} />}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400..900&family=Caveat:wght@500;700&display=swap" rel="stylesheet" />
      </head>
      <body><NavProgress />{children}</body>
    </html>
  );
}
