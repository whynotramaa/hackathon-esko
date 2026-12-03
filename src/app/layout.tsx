import type { Metadata } from "next";
import localFont from "next/font/local";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { Providers } from "@/components/providers";
import { AppShell } from "@/components/app-shell";

const matter = localFont({ src: "./fonts/Matter-VF.ttf", variable: "--font-matter", weight: "100 900", display: "swap" });
const season = localFont({ src: "./fonts/SeasonMix-VF.ttf", variable: "--font-season", weight: "300 900", display: "swap" });

export const metadata: Metadata = {
  title: "Revision Brief",
  description: "Turn an artwork change request into a revision brief for the design agency.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${matter.variable} ${season.variable} ${GeistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
