import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Serif, Geist, Geist_Mono } from "next/font/google";
import { MotionConfig } from "motion/react";
import { LangProvider } from "@/lib/i18n";
import { EventProvider } from "@/lib/event";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { ShotMode } from "@/components/ShotMode";
import { Spotlight } from "@/components/Spotlight";
import "./globals.css";

// variabil: axa opsz strânge desenul pe titlurile mari, wdth îl îngustează puțin
const bricolage = Bricolage_Grotesque({ subsets: ["latin", "latin-ext"], variable: "--font-bricolage", axes: ["opsz", "wdth"] });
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
        <a href="#main" className="btn btn-ghost fixed top-3 left-3 z-[60] -translate-y-24 focus-visible:translate-y-0">Sari la conținut</a>
        <div className="aura" aria-hidden>
          <span />
          <span />
          <span />
          <span className="spot" />
        </div>
        {/* lentila pentru .glass-lens: fundalul se îndoaie ușor, ca prin sticlă udă */}
        <svg width="0" height="0" className="absolute" aria-hidden>
          <filter id="lens" x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.006 0.014" numOctaves="2" seed="7" result="noise" />
            <feGaussianBlur in="noise" stdDeviation="2" result="soft" />
            <feDisplacementMap in="SourceGraphic" in2="soft" scale="16" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
        <ShotMode />
        <Spotlight />
        <MotionConfig reducedMotion="user">
          <LangProvider>
            <EventProvider>
              <Header />
              <main id="main" className="mx-auto w-full max-w-[1320px] flex-1 px-5 sm:px-10">{children}</main>
              <Footer />
            </EventProvider>
          </LangProvider>
        </MotionConfig>
      </body>
    </html>
  );
}
