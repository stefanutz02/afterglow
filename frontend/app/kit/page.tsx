"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useLang, Rich } from "@/lib/i18n";
import { useProject } from "@/lib/useProject";
import { LANGUAGES, TONES } from "@/lib/api";
import { calendar, fmt, posts } from "@/lib/demo";
import { Stagger, Item } from "@/components/Stagger";

export default function KitPage() {
  const { t, lang } = useLang();
  const project = useProject();
  const eventName = project?.name ?? "HACKSTAGE 2026";
  const language = project ? LANGUAGES.indexOf(project.language) : 0;
  const tone = project ? TONES.indexOf(project.tone) : 0;

  const fullText = (p: (typeof posts)[number]) => [p.title?.[lang], p.text[lang], p.tags].filter(Boolean).join("\n\n");

  // Kitul ca fișier text simplu, până vine exportul ZIP din backend (F16)
  function download() {
    const body = [
      `${eventName} · Afterglow`,
      `(${t.ai.generated})`,
      ...posts.map((p) => `\n## ${p.name}\n\n${fullText(p)}`),
      `\n## ${t.kit.calTitle}\n`,
      ...calendar.map((c) => `${c.day[lang]} ${c.date} · ${c.title[lang]} · ${c.tickets ? t.kit.tickets : `${c.where} ${c.time}`}`),
    ].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
    a.download = "afterglow-kit.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="pt-12 pb-6 sm:pt-16">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="kicker">
            {eventName} · {t.kit.kicker(t.event.languages[language], t.event.tones[tone].toLowerCase())}
          </p>
          <h1 className="display mt-4 text-[clamp(2.2rem,4.4vw,3.6rem)]">
            <Rich text={t.kit.title} />
          </h1>
        </div>
        <button onClick={download} className="btn btn-primary !min-h-14 self-start px-8 text-[1.05rem] lg:self-auto">
          ↓ {t.kit.download}
        </button>
      </div>

      <Stagger className="mt-10 grid gap-6 lg:grid-cols-3">
        {posts.map((p) => (
          <Item key={p.id} className="glass flex flex-col rounded-[28px] p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="num inset-tint grid h-10 w-10 place-items-center rounded-[12px] text-xs">{p.short}</span>
                <h2 className="text-lg font-medium">{p.name}</h2>
              </div>
              <CopyButton text={fullText(p)} />
            </div>
            {p.title && <p className="mt-6 text-lg leading-snug font-semibold">{p.title[lang]}</p>}
            <p className={`${p.title ? "mt-3 text-muted" : "mt-6 text-[1.05rem]"} leading-relaxed`}>{p.text[lang]}</p>
            <p className="mt-4 leading-relaxed text-amber/90">{p.tags}</p>
            <div className="num mt-auto grid gap-1 pt-8 text-[0.78rem] text-muted">
              <span>
                {p.source === "reel" ? `Hype reel ${fmt(18)} · ${t.kit.noVoice}` : `Recap ${fmt(38)} · ${t.kit.withVoice}`}
              </span>
              <span>
                {(p.title?.[lang] ?? fullText(p)).length} / {p.limit.toLocaleString(lang)} {t.kit.chars}
              </span>
            </div>
          </Item>
        ))}
      </Stagger>

      <section className="glass mt-6 rounded-[28px] p-6 sm:p-9">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold">{t.kit.calTitle}</h2>
          <p className="text-sm text-muted">{t.kit.calHint}</p>
        </div>
        <Stagger delay={0.25} className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
          {calendar.map((c, i) => (
            <Item key={c.date} className={`zoom rounded-[20px] p-3 transition-transform duration-300 hover:-translate-y-0.5 ${i === 0 ? "border border-coral/50 bg-coral/[0.06]" : "inset-tint"}`}>
              <div className="num flex justify-between px-1 text-[0.8rem]">
                <span>
                  {c.day[lang]} {c.date}
                </span>
                {i === 0 && <span className="text-muted">{t.kit.today}</span>}
              </div>
              <div className="mt-3 aspect-[4/5] overflow-hidden rounded-[14px]">
                <img src={c.img} alt="" className="h-full w-full object-cover" />
              </div>
              <p className="mt-3 px-1 leading-snug">{c.title[lang]}</p>
              <p className={`num mt-1.5 px-1 text-[0.75rem] ${c.tickets ? "tracking-widest text-amber uppercase" : "text-muted"}`}>
                {c.tickets ? `→ ${t.kit.tickets}` : `${c.where} · ${c.time}`}
              </p>
            </Item>
          ))}
        </Stagger>
      </section>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <button
      onClick={copy}
      className={`relative h-10 min-w-24 overflow-hidden rounded-[12px] border px-4 text-sm font-medium transition-colors ${copied ? "border-ok/40 bg-ok/10 text-ok" : "border-white/12 bg-white/[0.04] hover:bg-white/[0.08]"}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={String(copied)} className="block" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.18 }}>
          {copied ? `✓ ${t.kit.copied}` : t.kit.copy}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
