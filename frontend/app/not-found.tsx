"use client";

import Link from "next/link";
import { useLang, Rich } from "@/lib/i18n";

export default function NotFound() {
  const { t } = useLang();
  return (
    <div className="grid min-h-[60dvh] place-content-center gap-8 text-center">
      <p className="num text-7xl text-muted/50">404</p>
      <h1 className="display text-[clamp(2.2rem,5vw,4rem)]">
        <Rich text={t.notFound.title} />
      </h1>
      <Link href="/" className="btn btn-ghost mx-auto">
        {t.notFound.back}
      </Link>
    </div>
  );
}
