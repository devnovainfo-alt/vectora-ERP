import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/common/ThemeProvider";
import { ThemeSwitcherModal } from "@/components/common/ThemeSwitcherModal";
import { ThemeFloatingButton } from "@/components/common/ThemeFloatingButton";
import { OfflineProvider } from "@/components/offline/OfflineProvider";
import { DesktopBridge } from "@/components/offline/DesktopBridge";
import { MobileUpdateWatcher } from "@/components/mobile/MobileUpdateWatcher";
import { MobileAgendaHost } from "@/components/mobile/MobileAgendaHost";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "VECTORA DIGITAL — ERP & CRM",
  description: "Plateforme unifiée ERP, CRM, Opérations, Finance & RH pour Vectora Digital",
  applicationName: "VECTORA DIGITAL",
  appleWebApp: {
    capable: true,
    title: "VECTORA DIGITAL",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: "/apple-icon.png",
  },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f6fc" },
    { media: "(prefers-color-scheme: dark)", color: "#080b11" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fr"
      className={`${geistSans.variable} ${geistMono.variable} glass light h-full antialiased`}
      data-theme="glass"
      data-theme-mode="light"
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="apple-touch-icon" href="/apple-icon.png" />
        <link rel="manifest" href="/manifest.json" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  try {
                    var scale = Number(localStorage.getItem('vectora-ui-scale'));
                    if (scale >= 70 && scale <= 130 && scale !== 100) {
                      document.documentElement.style.setProperty('--erp-scale', String(Math.round(scale) / 100));
                      document.documentElement.setAttribute('data-erp-scale', scale > 100 ? 'enlarged' : 'custom');
                    }
                  } catch(e) {}
                  var migrated = localStorage.getItem('boostera-theme-soft');
                  var saved = localStorage.getItem('boostera-theme') || 'glass';
                  if (!migrated) {
                    saved = 'glass';
                    localStorage.setItem('boostera-theme-soft', '1');
                    localStorage.setItem('boostera-theme', 'glass');
                  }
                  if (saved !== 'light' && saved !== 'dark' && saved !== 'glass') {
                    saved = 'glass';
                  }
                  var mode = saved === 'dark' ? 'dark' : 'light';
                  document.documentElement.setAttribute('data-theme', saved);
                  document.documentElement.setAttribute('data-theme-mode', mode);
                  document.documentElement.classList.remove('light', 'dark', 'glass');
                  document.documentElement.classList.add(saved === 'glass' ? 'glass' : mode);
                  if (saved === 'glass') document.documentElement.classList.add('light');
                  if (mode === 'light') {
                    document.documentElement.classList.remove('dark');
                    document.documentElement.style.colorScheme = 'light';
                  } else {
                    document.documentElement.classList.add('dark');
                    document.documentElement.style.colorScheme = 'dark';
                  }
                } catch(e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="min-h-full bg-transparent text-neutral-100 font-sans theme-transition">
        <ThemeProvider>
          <ThemeSwitcherModal />
          <ThemeFloatingButton />
          <OfflineProvider>
            <MobileUpdateWatcher />
            <MobileAgendaHost />
            <DesktopBridge />
            {children}
          </OfflineProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

