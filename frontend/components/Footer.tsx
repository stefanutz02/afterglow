"use client";

import Link from "next/link";
import { useLang } from "@/lib/i18n";

export function Footer() {
  const { t } = useLang();
  return (
    <footer className="mx-auto mt-24 flex w-full max-w-[1320px] flex-col gap-3 border-t border-line px-5 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-10">
      <p>
        {t.footer.madeBy}{" "}
        <a href="https://erainnovations.ro" target="_blank" rel="noopener" className="font-medium text-ink underline decoration-amber/50 underline-offset-4 transition-colors hover:decoration-amber">
          Era Innovations
        </a>{" "}
        {t.footer.at}
      </p>
      <p className="flex flex-wrap items-center gap-4 font-mono text-xs">
        <span>{t.footer.credits}</span>
        <Link href="/diagnostic/" className="underline decoration-white/20 underline-offset-4 transition-colors hover:text-ink">
          {t.footer.diagnostics}
        </Link>
        <span className="text-muted/70">v{process.env.NEXT_PUBLIC_VERSION}</span>
      </p>
    </footer>
  );
}
