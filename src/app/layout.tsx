import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Manrope, Fraunces } from "next/font/google";
import { SITE_URL } from "@/lib/site";
import "@/app/globals.css";

const bodyFont = Manrope({
  subsets: ["latin"],
  variable: "--font-body",
});

const displayFont = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
});

const description = "Demo of an editorial control center: drafts per channel, an approval gate, a timeline and safe retries.";

// No canonical here: a value in the root layout would be inherited by every page. The two public
// pages set their own, and the ones behind the login are not indexed (app/(app)/layout.tsx).
export const metadata: Metadata = {
  title: { default: "Social Automation Platform", template: "%s · Social Automation Platform" },
  description,
  metadataBase: new URL(SITE_URL),
};

// Runs before the first paint so a saved dark theme does not flash white.
const applySavedTheme = `try{if(localStorage.getItem("sap-theme")==="dark")document.documentElement.classList.add("dark")}catch{}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Social Automation Platform",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description,
  };

  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body className={`${bodyFont.variable} ${displayFont.variable} app-shell antialiased`}>
        <script dangerouslySetInnerHTML={{ __html: applySavedTheme }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
      </body>
    </html>
  );
}
