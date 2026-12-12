"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Logo } from "./Logo";
import { useLang, type Lang } from "@/lib/i18n";

export function Header() {
  const { t, lang, setLang } = useLang();
  const path = usePathname().replace(/\/$/, "") || "/";
  const onLanding = path === "/";

  const appLinks = [
    { href: "/eveniment/", label: t.nav.events, match: ["/eveniment", "/procesare"] },
    { href: "/rezultat/", label: t.nav.results, match: ["/rezultat"] },
    { href: "/kit/", label: t.nav.calendar, match: ["/kit"] },
  ];

  return (
    <header className="mx-auto flex w-full max-w-[1320px] items-center justify-between gap-6 px-5 pt-6 sm:px-10 sm:pt-8">
      <Logo />

      {onLanding ? (
        <nav className="hidden items-center gap-10 text-[0.95rem] text-muted md:flex">
          <a href="#cum" className="transition-colors hover:text-ink">{t.nav.how}</a>
          <Link href="/rezultat/" className="transition-colors hover:text-ink">{t.nav.example}</Link>
        </nav>
      ) : (
        <nav className="hidden items-center gap-1 md:flex">
          {appLinks.map((l) => {
            const active = l.match.includes(path);
            return (
              <Link key={l.href} href={l.href} className={`relative rounded-full px-5 py-2.5 text-[0.95rem] transition-colors ${active ? "text-ink" : "text-muted hover:text-ink"}`}>
                {active && (
                  <motion.span layoutId="nav-pill" className="glass absolute inset-0 rounded-full" transition={{ type: "spring", bounce: 0, visualDuration: 0.35 }} />
                )}
                <span className="relative">{l.label}</span>
              </Link>
            );
          })}
        </nav>
      )}

      <div className="flex items-center gap-3">
        <div className="glass flex rounded-full p-1" role="group" aria-label="Limba / Language">
          {(["ro", "en"] as Lang[]).map((l) => (
            <button
              key={l}
              onClick={() => setLang(l)}
              aria-pressed={lang === l}
              className={`relative h-9 w-11 rounded-full font-mono text-xs uppercase tracking-widest transition-colors ${lang === l ? "text-ink" : "text-muted hover:text-ink"}`}
            >
              {lang === l && (
                <motion.span layoutId="lang-pill" className="absolute inset-0 rounded-full bg-white/10" transition={{ type: "spring", bounce: 0, visualDuration: 0.3 }} />
              )}
              <span className="relative">{l}</span>
            </button>
          ))}
        </div>
        {onLanding && (
          <Link href="/eveniment/" className="btn btn-ghost hidden !min-h-11 sm:inline-flex">
            {t.nav.start}
          </Link>
        )}
      </div>
    </header>
  );
}
