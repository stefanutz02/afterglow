"use client";

import { motion } from "motion/react";
import { useLang, Rich } from "@/lib/i18n";
import { Icon } from "./Icon";

const ease = [0.23, 1, 0.32, 1] as const;

/** Capul paginilor din aplicație: kicker, titlul care urcă din mască, pasul din flux și o acțiune. */
export function PageHead({ kicker, title, step, children }: { kicker: React.ReactNode; title: string; step: number; children?: React.ReactNode }) {
  const { t, lang } = useLang();
  return (
    <div className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {flow()}
        <p className="kicker mt-8">{kicker}</p>
        <h1 key={lang} className="display mt-4 text-[clamp(2.4rem,4.8vw,4rem)]">
          <span className="block overflow-hidden pb-[0.1em] -mb-[0.1em]">
            <motion.span className="block" initial={{ y: "105%" }} animate={{ y: 0 }} transition={{ duration: 1, ease, delay: 0.05 }}>
              <Rich text={title} />
            </motion.span>
          </span>
        </h1>
      </div>
      {children && (
        <motion.div className="shrink-0" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease, delay: 0.3 }}>
          {children}
        </motion.div>
      )}
    </div>
  );

  function flow() {
    return (
      <ol className="num flex items-center gap-1.5 text-[0.72rem] sm:gap-2 tracking-[0.14em] uppercase" aria-label={t.event.kicker}>
        {t.event.steps.map((s, i) => (
          <li key={s} className="flex shrink-0 items-center gap-1.5 sm:gap-2" aria-current={i === step ? "step" : undefined}>
            {i > 0 && <span className={`h-px w-3 sm:w-8 ${i <= step ? "bg-amber/50" : "bg-line"}`} />}
            <span
              className={`flex h-8 items-center gap-2 rounded-full px-2 sm:px-3 ${
                i === step ? "bg-white/[0.08] text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_0_0_1px_rgb(255_181_71/0.35)]" : i < step ? "text-amber/80" : "text-muted/70"
              }`}
            >
              {i < step ? <Icon name="check" size={13} /> : <span>0{i + 1}</span>}
              <span className={i === step ? "" : "hidden sm:inline"}>{s}</span>
            </span>
          </li>
        ))}
      </ol>
    );
  }
}
