"use client";

import Link from "next/link";
import { useRef } from "react";
import { motion, useInView, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useLang, Rich } from "@/lib/i18n";
import { energy, moments } from "@/lib/demo";
import { EnergyCurve } from "@/components/EnergyCurve";

const ease = [0.22, 1, 0.36, 1] as const;

export default function Landing() {
  const { t, lang } = useLang();
  const reduce = useReducedMotion();

  // Compoziția din dreapta urmărește discret cursorul (adâncime, nu efect de circ).
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 60, damping: 18 });
  const sy = useSpring(my, { stiffness: 60, damping: 18 });
  const far = { x: useTransform(sx, (v) => v * 10), y: useTransform(sy, (v) => v * 10) };
  const near = { x: useTransform(sx, (v) => v * -18), y: useTransform(sy, (v) => v * -14) };

  const onMove = (e: React.PointerEvent) => {
    if (reduce) return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };

  return (
    <>
      <section className="grid min-h-[calc(100dvh-100px)] items-center gap-14 py-14 lg:grid-cols-[1.1fr_0.9fr] lg:py-10" onPointerMove={onMove}>
        <div>
          <motion.p className="kicker" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8 }}>
            {t.landing.kicker}
          </motion.p>

          {/* titlul intră rând cu rând, din spatele unei măști */}
          <h1 key={lang} className="display mt-6 text-[clamp(2.8rem,6vw,5.3rem)]">
            {t.landing.title.map((line, i) => (
              <span key={i} className="block overflow-hidden pb-[0.08em] -mb-[0.08em]">
                <motion.span className="block" initial={{ y: "105%" }} animate={{ y: 0 }} transition={{ duration: 1, ease, delay: 0.1 + i * 0.11 }}>
                  <Rich text={line} />
                </motion.span>
              </span>
            ))}
          </h1>

          <motion.p className="mt-8 max-w-[34rem] text-lg leading-relaxed text-muted sm:text-xl" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease, delay: 0.5 }}>
            {t.landing.lead}
            <span className="text-ink">{t.landing.leadStrong}</span>.
          </motion.p>

          <motion.div className="mt-10 flex flex-wrap gap-4" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease, delay: 0.62 }}>
            <Link href="/eveniment/" className="btn btn-primary !min-h-14 px-7 text-[1.05rem]">
              {t.landing.cta} <span className="arrow">→</span>
            </Link>
            <Link href="/procesare/" className="btn btn-ghost !min-h-14 px-7 text-[1.05rem]">
              <span className="text-[0.8em]">▶</span> {t.landing.demo}
            </Link>
          </motion.div>

          <motion.dl className="mt-16 grid max-w-xl grid-cols-3 gap-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1, delay: 0.85 }}>
            {t.landing.stats.map(([k, v]) => (
              <div key={k}>
                <dt className="num text-[clamp(1.4rem,2.6vw,2.2rem)] text-ink">{k}</dt>
                <dd className="mt-1 text-sm text-muted">{v}</dd>
              </div>
            ))}
          </motion.dl>
        </div>

        <HeroVisual far={far} near={near} />
      </section>

      <How />
    </>
  );
}

function HeroVisual({ far, near }: { far: object; near: object }) {
  const { t, lang } = useLang();
  const words = t.landing.caption.join(" ").split(" ");
  const firstLine = t.landing.caption[0].split(" ").length;

  return (
    <div className="relative mx-auto h-[620px] w-full max-w-[520px] lg:h-[680px]">
      {/* telefonul cu reel-ul */}
      <motion.div style={far} className="absolute top-0 right-0 h-[560px] w-[310px] sm:right-4 lg:h-[600px] lg:w-[330px]">
        <motion.div
          className="relative h-full w-full overflow-hidden rounded-[34px] border border-white/10 shadow-[0_40px_120px_-30px_rgb(255_90_54/.35)]"
          initial={{ opacity: 0, y: 30, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 1.1, ease, delay: 0.25 }}
        >
          <motion.img
            src="/demo/c4.jpg"
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
            initial={{ scale: 1.15 }}
            animate={{ scale: [1.15, 1.28, 1.15] }}
            transition={{ duration: 24, ease: "easeInOut", repeat: Infinity }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/50" />
          <span className="chip absolute top-5 right-5">{t.ai.made}</span>

          {/* subtitrări cuvânt cu cuvânt, ca în recap */}
          <p key={lang} className="display absolute inset-x-6 bottom-[30%] text-center text-[1.9rem] leading-[1.1] [text-shadow:0_2px_20px_rgb(0_0_0/.6)]">
            {words.map((w, i) => (
              <motion.span
                key={i}
                className={`inline-block ${i >= firstLine ? "text-amber" : ""}`}
                initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.4, delay: 1.2 + i * 0.16, ease }}
              >
                {w}&nbsp;
              </motion.span>
            ))}
          </p>
        </motion.div>
      </motion.div>

      {/* scorul momentului */}
      <motion.div style={near} className="absolute top-14 left-0 sm:left-2">
        <motion.div
          className="glass flex items-center gap-4 rounded-[22px] p-3 pr-6"
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.9, ease, delay: 0.8 }}
        >
          <img src="/demo/c1.jpg" alt="" className="h-16 w-16 rounded-[14px] object-cover" />
          <div>
            <p className="num text-3xl leading-none">9.4</p>
            <p className="mt-1.5 text-sm text-muted">{t.landing.scoreMeta}</p>
          </div>
        </motion.div>
      </motion.div>

      {/* curba de energie */}
      <motion.div style={near} className="absolute bottom-0 left-0 w-[92%] sm:w-[400px]">
        <motion.div
          className="glass rounded-[26px] p-6 pb-4"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease, delay: 0.55 }}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="kicker">{t.landing.curve}</span>
            <span className="chip chip-hot">
              {moments.length} {t.landing.moments}
            </span>
          </div>
          <EnergyCurve data={energy} moments={moments.filter((m) => m.score > 8)} height={110} draw delay={0.9} />
        </motion.div>
      </motion.div>
    </div>
  );
}

function How() {
  const { t } = useLang();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-120px" });

  return (
    <section id="cum" className="scroll-mt-10 py-24">
      <div ref={ref} className="grid gap-10 lg:grid-cols-[1fr_1.2fr] lg:items-end">
        <div>
          <p className="kicker">{t.landing.howKicker}</p>
          <h2 className="display mt-5 text-[clamp(2.2rem,4.6vw,4rem)]">
            <Rich text={t.landing.howTitle} />
          </h2>
        </div>
        <p className="max-w-xl text-lg leading-relaxed text-muted">{t.landing.howLead}</p>
      </div>

      <div className="glass mt-14 rounded-[28px] p-6 sm:p-10">
        <div className="h-[160px]">{inView && <EnergyCurve data={energy} moments={moments} height={160} draw labels />}</div>
        <ol className="mt-10 grid gap-8 border-t border-line pt-8 md:grid-cols-3 md:gap-12">
          {t.landing.steps.map(([title, body], i) => (
            <motion.li
              key={title}
              initial={{ opacity: 0, y: 12 }}
              animate={inView ? { opacity: 1, y: 0 } : {}}
              transition={{ duration: 0.7, ease, delay: 0.5 + i * 0.25 }}
            >
              <span className="num text-sm text-amber">0{i + 1}</span>
              <h3 className="mt-3 font-[family-name:var(--font-display)] text-2xl font-semibold tracking-[-0.02em]">{title}</h3>
              <p className="mt-2 leading-relaxed text-muted">{body}</p>
            </motion.li>
          ))}
        </ol>
      </div>

      <div className="mt-14 flex justify-center">
        <Link href="/eveniment/" className="btn btn-primary !min-h-14 px-8 text-[1.05rem]">
          {t.landing.cta} <span className="arrow">→</span>
        </Link>
      </div>
    </section>
  );
}
