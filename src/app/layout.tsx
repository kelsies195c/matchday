import type { Metadata, Viewport } from "next";
import { Barlow, Big_Shoulders } from "next/font/google";
import "./globals.css";

const display = Big_Shoulders({ subsets: ["latin", "latin-ext"], weight: "variable", axes: ["opsz"], variable: "--font-display" });
const body = Barlow({ subsets: ["latin", "latin-ext"], weight: ["400", "500", "600", "700"], variable: "--font-body" });

export const metadata: Metadata = {
  title: "Matchday",
  description: "Ask about European football and get the screen for that question, with live scores, tables and fixtures.",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0c1511" },
    { media: "(prefers-color-scheme: light)", color: "#f2f4f1" },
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
