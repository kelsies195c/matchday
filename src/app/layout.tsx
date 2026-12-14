import type { Metadata, Viewport } from "next";
import { Barlow, Big_Shoulders } from "next/font/google";
import "./globals.css";

const display = Big_Shoulders({ subsets: ["latin", "latin-ext"], weight: "variable", axes: ["opsz"], variable: "--font-display" });
const body = Barlow({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "600", "700"], variable: "--font-body" });

export const metadata: Metadata = {
  title: "Matchday",
  description: "Ask about European football and get the screen for that question, with live scores, tables and fixtures.",
  applicationName: "Matchday",
  appleWebApp: { capable: true, title: "Matchday", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#103724" },
    { media: "(prefers-color-scheme: light)", color: "#0b5d3b" },
  ],
};

// Applies a saved light/dark choice before paint, so there is no flash.
const THEME = `try{var t=localStorage.getItem("matchday.theme");if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
