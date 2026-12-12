"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Logo } from "./Logo";
import { Icon } from "./Icon";
import { useLang, type Lang } from "@/lib/i18n";

/** Bara de sus: o capsulă de sticlă care plutește peste pagină și se strânge când derulezi. */
export function Header() {
  const { t, lang, setLang } = useLang();
  const path = usePathname().replace(/\/$/, "") || "/";
  const onLanding = path === "/";
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(scrollY > 24);
    on();
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, []);

  const appLinks = [
    { href: "/eveniment/", label: t.nav.events, match: ["/eveniment", "/procesare"] },
    { href: "/festival/", label: t.nav.festival, match: ["/festival", "/incarca"] },
    { href: "/rezultat/", label: t.nav.results, match: ["/rezultat"] },
    { href: "/kit/", label: t.nav.calendar, match: ["/kit"] },
  ];

  return (
    <header className="sticky top-0 z-50 px-3 pt-3 sm:px-6 sm:pt-5">
      <div
        className={`glass glass-lens mx-auto flex w-full items-center justify-between gap-4 rounded-full py-2 pr-2 pl-5 transition-[max-width,background-color] duration-700 ease-[var(--ease-out-soft)] ${
          scrolled ? "glass-thick max-w-[1040px]" : "max-w-[1280px]"
        }`}
      >
        <Logo />

        {onLanding ? (
          <nav className="hidden items-center gap-1 text-[0.92rem] text-muted md:flex">
            <a href="#cum" className="rounded-full px-4 py-2 transition-colors hover:bg-white/[0.06] hover:text-ink">{t.nav.how}</a>
            <a href="#kit" className="rounded-full px-4 py-2 transition-colors hover:bg-white/[0.06] hover:text-ink">{t.nav.kit}</a>
            <Link href="/rezultat/" className="rounded-full px-4 py-2 transition-colors hover:bg-white/[0.06] hover:text-ink">{t.nav.example}</Link>
          </nav>
        ) : (
          <nav className="hidden items-center gap-1 md:flex">
            {appLinks.map((l) => {
              const active = l.match.includes(path);
              return (
                <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined} className={`relative rounded-full px-5 py-2.5 text-[0.92rem] transition-colors ${active ? "text-ink" : "text-muted hover:text-ink"}`}>
                  {active && (
                    <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-white/[0.08] shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]" transition={{ type: "spring", bounce: 0, visualDuration: 0.35 }} />
                  )}
                  <span className="relative">{l.label}</span>
                </Link>
              );
            })}
          </nav>
        )}

        <div className="flex items-center gap-2">
          <div className="flex rounded-full bg-black/25 p-1 shadow-[inset_0_1px_2px_rgb(0_0_0/0.35)]" role="group" aria-label="Limba / Language">
            {(["ro", "en"] as Lang[]).map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                aria-pressed={lang === l}
                className={`relative h-9 w-11 rounded-full font-mono text-xs uppercase tracking-widest transition-colors ${lang === l ? "text-ink" : "text-muted hover:text-ink"}`}
              >
                {lang === l && (
                  <motion.span layoutId="lang-pill" className="absolute inset-0 rounded-full bg-white/[0.12] shadow-[inset_0_1px_0_rgb(255_255_255/0.15)]" transition={{ type: "spring", bounce: 0, visualDuration: 0.3 }} />
                )}
                <span className="relative">{l}</span>
              </button>
            ))}
          </div>
          {onLanding && (
            <Link href="/eveniment/" className="btn btn-primary hidden !min-h-11 !px-5 text-[0.92rem] sm:inline-flex">
              {t.nav.start} <Icon name="arrow" size={16} className="arrow" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
