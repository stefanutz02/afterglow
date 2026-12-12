import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Serif, Geist, Geist_Mono } from "next/font/google";
import { MotionConfig } from "motion/react";
import { LangProvider } from "@/lib/i18n";
import { EventProvider } from "@/lib/event";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { ShotMode } from "@/components/ShotMode";
import "./globals.css";

const bricolage = Bricolage_Grotesque({ subsets: ["latin", "latin-ext"], variable: "--font-bricolage", weight: ["600", "700"] });
const instrument = Instrument_Serif({ subsets: ["latin", "latin-ext"], variable: "--font-instrument", weight: "400", style: "italic" });
const geist = Geist({ subsets: ["latin", "latin-ext"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin", "latin-ext"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: "Afterglow · aftermovie din clipurile de la concert",
  description: "Urci clipurile filmate cu telefonul la concert și primești un kit de promovare pe o săptămână: hype reel pe beat, recap cu voce și texte pentru fiecare rețea.",
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = { themeColor: "#0c0907" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro" className={`${bricolage.variable} ${instrument.variable} ${geist.variable} ${geistMono.variable}`}>
      <body className="flex min-h-dvh flex-col">
        <div className="aura" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <ShotMode />
        <MotionConfig reducedMotion="user">
          <LangProvider>
            <EventProvider>
              <Header />
              <main className="mx-auto w-full max-w-[1320px] flex-1 px-5 sm:px-10">{children}</main>
              <Footer />
            </EventProvider>
          </LangProvider>
        </MotionConfig>
      </body>
    </html>
  );
}
