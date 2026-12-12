"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLang, Rich } from "@/lib/i18n";
import { calendar, DURATION, energy, fmt, moments, posts, recapLines } from "@/lib/demo";
import { EnergyCurve, smoothPath } from "@/components/EnergyCurve";
import { Icon } from "@/components/Icon";
import { gsap, ScrollTrigger, useGSAP, still, isShot } from "@/lib/gsap";

const BEAT = 60 / 128; // 128 BPM, ca proiectul demo
const byTime = [...moments].sort((a, b) => a.t - b.t);

export default function Landing() {
  return (
    <>
      <Hero />
      <Pick />
      <Steps />
      <Kit />
      <Close />
    </>
  );
}

/* ---------------------------------------------------------------- hero */

function Hero() {
  const { t, lang } = useLang();
  const scope = useRef<HTMLElement>(null);

  // intrarea: rândurile titlului urcă din spatele unei măști, apoi restul, pe aceeași curbă
  useGSAP(
    () => {
      if (still()) return;
      const tl = gsap.timeline({ defaults: { ease: "glow-out" } });
      tl.from(".h-line", { yPercent: 108, duration: 1.1, stagger: 0.09 }, 0.1)
        .from(".h-fade", { autoAlpha: 0, y: 18, duration: 0.9, stagger: 0.08 }, 0.45)
        .from(".h-phone", { autoAlpha: 0, y: 40, scale: 0.96, duration: 1.2 }, 0.2)
        .from(".h-float", { autoAlpha: 0, y: 24, duration: 1, stagger: 0.12 }, 0.7);
    },
    { scope, dependencies: [lang], revertOnUpdate: true },
  );

  // adâncime: telefonul și cardurile se mișcă puțin, în sensuri opuse, după cursor
  useGSAP(
    () => {
      if (still() || !matchMedia("(pointer: fine)").matches) return;
      const far = scope.current!.querySelector(".h-far");
      const near = scope.current!.querySelectorAll(".h-near");
      const fx = gsap.quickTo(far, "x", { duration: 1.2, ease: "power3" });
      const fy = gsap.quickTo(far, "y", { duration: 1.2, ease: "power3" });
      const nx = gsap.quickTo(near, "x", { duration: 1.2, ease: "power3" });
      const ny = gsap.quickTo(near, "y", { duration: 1.2, ease: "power3" });
      const move = (e: PointerEvent) => {
        const r = scope.current!.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        fx(x * 12);
        fy(y * 10);
        nx(x * -22);
        ny(y * -16);
      };
      scope.current!.addEventListener("pointermove", move);
      return () => scope.current?.removeEventListener("pointermove", move);
    },
    { scope },
  );

  return (
    <section ref={scope} className="grid min-h-[calc(100dvh-88px)] items-center gap-12 pt-12 pb-16 lg:grid-cols-[1.12fr_0.88fr] lg:gap-6 lg:pt-10">
      <div>
        <p className="h-fade kicker kicker-dot">{t.landing.kicker}</p>
        <h1 key={lang} className="display mt-7 text-[clamp(3rem,6.6vw,6.1rem)]">
          {t.landing.title.map((line, i) => (
            <span key={i} className="block overflow-hidden pb-[0.1em] -mb-[0.1em]">
              <span className="h-line block">
                <Rich text={line} />
              </span>
            </span>
          ))}
        </h1>
        <p className="h-fade lead mt-7 max-w-[36rem] sm:text-xl">
          {t.landing.lead}
          <span className="text-ink">{t.landing.leadStrong}</span>.
        </p>
        <div className="h-fade mt-10 flex flex-wrap gap-3">
          <Link href="/eveniment/" className="btn btn-primary !min-h-14 !px-7 text-[1.05rem]">
            {t.landing.cta} <Icon name="arrow" className="arrow" />
          </Link>
          <Link href="/procesare/" className="btn btn-ghost !min-h-14 !px-7 text-[1.05rem]">
            <Icon name="play" size={14} /> {t.landing.demo}
          </Link>
        </div>
        <dl className="h-fade mt-10 grid max-w-xl grid-cols-3 gap-6 border-t border-line pt-6">
          {t.landing.stats.map(([k, v]) => (
            <div key={k}>
              <dt className="num text-[clamp(1.35rem,2.3vw,2rem)] text-ink">{k}</dt>
              <dd className="mt-1.5 text-sm leading-snug text-muted">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <HeroVisual />
    </section>
  );
}

/** Telefonul cu reel-ul: taie între cele mai bune momente la fiecare 4 beat-uri, ca montajul real. */
function HeroVisual() {
  const { t, lang } = useLang();
  const [shot, setShot] = useState(0);
  const [paused, setPaused] = useState(false);
  const shots = [...moments].sort((a, b) => b.score - a.score).slice(0, 4);

  useEffect(() => {
    if (paused || still()) return;
    const id = setInterval(() => setShot((s) => (s + 1) % shots.length), BEAT * 4 * 1000);
    return () => clearInterval(id);
  }, [paused, shots.length]);

  const words = t.landing.caption.join(" ").split(" ");
  const firstLine = t.landing.caption[0].split(" ").length;

  return (
    <div className="relative mx-auto h-[600px] w-full max-w-[540px] lg:h-[660px]">
      <div className="h-far absolute top-0 right-0 sm:right-4">
        <div className="h-phone relative h-[560px] w-[310px] overflow-hidden rounded-[44px] bg-black p-[7px] shadow-[0_0_0_1px_rgb(255_240_225/0.14),0_50px_120px_-30px_rgb(255_90_54/0.45)] lg:h-[610px] lg:w-[336px]">
          <div className="relative h-full w-full overflow-hidden rounded-[37px]">
            {shots.map((m, i) => (
              <img
                key={m.id}
                src={m.img}
                alt=""
                className={`absolute inset-0 h-full w-full object-cover transition-transform ease-out ${i === shot ? "visible scale-[1.12] duration-[1875ms]" : "invisible scale-100 duration-0"}`}
              />
            ))}
            <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/60" />
            <span className="chip absolute top-5 right-5">{t.ai.made}</span>
            <p key={lang} className="display absolute inset-x-6 bottom-[22%] text-center text-[2rem] leading-[1.05] [text-shadow:0_2px_24px_rgb(0_0_0/.7)]">
              {words.map((w, i) => (
                <span key={i} className={`inline-block ${i >= firstLine ? "text-amber" : ""}`}>
                  {w}&nbsp;
                </span>
              ))}
            </p>
            {/* bara de progres pe beat-uri */}
            <div className="absolute inset-x-6 bottom-6 flex gap-1.5">
              {shots.map((m, i) => (
                <span key={m.id} className={`h-[3px] flex-1 rounded-full transition-colors duration-300 ${i <= shot ? "bg-ink/90" : "bg-white/20"}`} />
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? t.result.play : t.result.pause}
              className="chip absolute top-5 left-5 !h-8 !w-8 justify-center !p-0"
            >
              <Icon name={paused ? "play" : "pause"} size={12} />
            </button>
          </div>
        </div>
      </div>

      <div className="h-near absolute top-16 left-0">
        <div className="h-float glass flex items-center gap-4 rounded-[24px] p-3 pr-6">
          <img src="/demo/c1.jpg" alt="" className="h-16 w-16 rounded-[16px] object-cover" />
          <div>
            <p className="num text-3xl leading-none">9.4</p>
            <p className="mt-1.5 text-sm text-muted">{t.landing.scoreMeta}</p>
          </div>
        </div>
      </div>

      <div className="h-near absolute bottom-0 left-0 w-[92%] sm:w-[410px]">
        <div className="h-float glass rounded-[28px] p-6 pb-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="kicker">{t.landing.curve}</span>
            <span className="chip chip-hot">
              {moments.length} {t.landing.moments}
            </span>
          </div>
          <EnergyCurve data={energy} moments={moments.filter((m) => m.score > 8)} height={110} draw delay={1} />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------- semnătura: curba la scroll */

const W = 1000;
const CH = 170;
const cy = (v: number) => 14 + (1 - v) * (CH - 22);
const curveLine = smoothPath(energy.map((v, i) => [(i / (energy.length - 1)) * W, cy(v)]));

/**
 * Secțiunea fixată: pe măsură ce derulezi, curba de energie se analizează de la stânga la dreapta.
 * Când capul de citire trece de un moment, punctul se aprinde și momentul apare în cadru, cu motivul.
 * Pe telefon, la reduced motion și la captură: curba întreagă, momentele se aleg cu click.
 */
function Pick() {
  const { t, lang } = useLang();
  const scope = useRef<HTMLElement>(null);
  const [active, setActive] = useState(byTime.findIndex((m) => m.id === "02"));
  const [passed, setPassed] = useState(byTime.length);
  const m = byTime[active];

  useGSAP(
    () => {
      if (isShot()) return;
      const mm = gsap.matchMedia();
      mm.add("(min-width: 1024px) and (min-height: 720px) and (prefers-reduced-motion: no-preference)", () => {
        const clip = scope.current!.querySelector(".pick-clip");
        const head = scope.current!.querySelector<HTMLElement>(".pick-head");
        const track = scope.current!.querySelector<HTMLElement>(".pick-track")!;
        setPassed(0);
        setActive(0);
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: scope.current,
            start: "top top",
            end: "+=240%",
            pin: true,
            scrub: 0.8,
            invalidateOnRefresh: true,
            onUpdate: (self) => {
              const sec = self.progress * DURATION;
              const n = byTime.filter((x) => x.t <= sec).length;
              setPassed(n);
              setActive(Math.max(0, n - 1));
            },
          },
        });
        tl.fromTo(clip, { attr: { width: 0 } }, { attr: { width: W }, ease: "none" }, 0).fromTo(
          head,
          { x: 0 },
          { x: () => track.offsetWidth, ease: "none" },
          0,
        );
        return () => {
          setPassed(byTime.length);
          setActive(byTime.findIndex((x) => x.id === "02"));
        };
      });
    },
    { scope },
  );

  return (
    <section id="cum" ref={scope} className="scroll-mt-0">
      <div className="flex min-h-dvh flex-col justify-center gap-7 py-24 lg:pt-24 lg:pb-8">
        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-end">
          <div>
            <p className="kicker">{t.landing.pickKicker}</p>
            <h2 className="display mt-5 text-[clamp(2.4rem,4.8vw,4.4rem)]">
              <Rich text={t.landing.pickTitle} />
            </h2>
          </div>
          <div>
            <p className="lead max-w-xl">{t.landing.howLead}</p>
            <p className="kicker mt-5 hidden lg:block">↓ {t.landing.pickHint}</p>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          {/* cadrul: momentul curent */}
          <div className="relative aspect-[16/10] overflow-hidden rounded-[30px] bg-black shadow-[0_0_0_1px_rgb(255_240_225/0.1),0_40px_100px_-40px_rgb(0_0_0/0.8)] lg:aspect-auto lg:h-[min(34vh,400px)]">
            {byTime.map((x, i) => (
              <img
                key={x.id}
                src={x.img}
                alt=""
                className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-700 ease-[var(--ease-out-soft)] ${i === active ? "scale-100 opacity-100" : "scale-[1.06] opacity-0"}`}
              />
            ))}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <div className="num absolute inset-x-6 bottom-5 flex items-end justify-between text-[0.85rem] text-ink/90">
              <span>
                {m.clip} · {m.range}
              </span>
              <span className="text-muted">{fmt(m.t)}</span>
            </div>
          </div>

          {/* motivul */}
          <div className="glass flex flex-col rounded-[30px] p-7 sm:p-9">
            <div className="flex items-baseline justify-between">
              <span className="num text-sm text-muted">
                <span className="text-amber">{m.id}</span> / 0{moments.length}
              </span>
              <span className="chip">{t.ai.generated}</span>
            </div>
            <p className="num mt-6 text-[clamp(3.6rem,6vw,5.4rem)] leading-none tracking-[-0.04em]">
              {m.score.toFixed(1)}
              <span className="ml-3 align-middle text-sm tracking-normal text-muted">{t.landing.pickScore}</span>
            </p>
            <p key={`${m.id}-${lang}`} className="mt-6 text-[1.08rem] leading-relaxed text-ink/90">
              {m.why[lang]}
            </p>
            <div className="mt-auto flex flex-wrap gap-2 pt-6">
              {m.tags.map((x) => (
                <span key={x.en} className="chip chip-hot">
                  {x[lang]}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* curba, cu capul de citire */}
        <div className="glass rounded-[30px] px-6 pt-6 pb-4 sm:px-9">
          <div className="pick-track relative" style={{ height: CH }}>
            <svg viewBox={`0 0 ${W} ${CH}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
              <defs>
                <linearGradient id="pk-s" x1="0" x2="1">
                  <stop offset="0" stopColor="#ffb547" />
                  <stop offset="1" stopColor="#ff5a36" />
                </linearGradient>
                <linearGradient id="pk-f" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor="#ff5a36" stopOpacity=".26" />
                  <stop offset="1" stopColor="#ff5a36" stopOpacity="0" />
                </linearGradient>
                <filter id="pk-g" x="-5%" y="-20%" width="110%" height="140%">
                  <feGaussianBlur stdDeviation="6" />
                </filter>
                <clipPath id="pk-c">
                  <rect className="pick-clip" x="0" y="-40" width={W} height={CH + 80} />
                </clipPath>
              </defs>
              {[0.25, 0.5, 0.75].map((g) => (
                <line key={g} x1="0" x2={W} y1={CH * g} y2={CH * g} stroke="rgb(255 240 225 / .06)" vectorEffect="non-scaling-stroke" />
              ))}
              <path d={curveLine} fill="none" stroke="rgb(255 240 225 / .16)" strokeWidth="1.5" strokeDasharray="1 7" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              <g clipPath="url(#pk-c)">
                <path d={`${curveLine} L${W},${CH} L0,${CH} Z`} fill="url(#pk-f)" />
                <path d={curveLine} fill="none" stroke="url(#pk-s)" strokeWidth="6" opacity=".55" filter="url(#pk-g)" vectorEffect="non-scaling-stroke" />
                <path d={curveLine} fill="none" stroke="url(#pk-s)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
              </g>
            </svg>
            <span className="pick-head absolute top-0 bottom-0 left-0 w-px bg-gradient-to-b from-amber via-amber/50 to-transparent" aria-hidden />
            {byTime.map((x, i) => {
              const lit = i < passed;
              return (
                <button
                  key={x.id}
                  type="button"
                  onClick={() => setActive(i)}
                  onMouseEnter={() => lit && setActive(i)}
                  aria-label={`${x.id} · ${fmt(x.t)} · ${x.score.toFixed(1)}`}
                  aria-pressed={i === active}
                  className="absolute grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center"
                  style={{ left: `${(x.t / DURATION) * 100}%`, top: cy(energy[x.t]) }}
                >
                  <span
                    className={`relative block rounded-full border-[3px] transition-all duration-500 ease-[var(--ease-out-soft)] ${
                      lit ? "h-[15px] w-[15px] border-coral bg-[#ffe9d6] shadow-[0_0_18px_rgb(255_90_54/.9)]" : "h-2 w-2 border-white/20 bg-transparent"
                    } ${i === active && lit ? "scale-[1.45]" : ""}`}
                  />
                  <span className={`num absolute -top-3 text-[0.7rem] transition-opacity duration-300 ${lit ? "text-ink/80 opacity-100" : "opacity-0"}`}>{x.id}</span>
                </button>
              );
            })}
          </div>
          <div className="num relative mt-3 flex justify-between text-[0.72rem] text-muted/80">
            {[0, 60, 120, 180, 240].map((s) => (
              <span key={s}>{fmt(s)}</span>
            ))}
            <span>{fmt(DURATION)}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------- pașii, ca index */

const stepImgs = ["/demo/c2.jpg", "/demo/c5.jpg", "/demo/c3.jpg"];

function Steps() {
  const { t } = useLang();
  return (
    <section className="flex min-h-dvh flex-col justify-center py-24">
      <div className="max-w-[54rem]">
        <p className="kicker">{t.landing.stepsKicker}</p>
        <h2 className="display mt-5 text-[clamp(2.4rem,4.8vw,4.4rem)]">
          <Rich text={t.landing.stepsTitle} />
        </h2>
      </div>
      <ol className="mt-14 border-b border-line">
        {t.landing.steps.map(([title, body], i) => (
          <li key={title} className="group zoom grid items-center gap-5 border-t border-line py-8 sm:grid-cols-[7rem_1fr_auto] lg:grid-cols-[10rem_1fr_1fr_auto] lg:gap-10">
            <span className="num text-[clamp(3rem,5vw,4.6rem)] leading-none tracking-[-0.05em] text-white/15 transition-colors duration-500 group-hover:text-amber">0{i + 1}</span>
            <h3 className="title text-[clamp(1.5rem,2.4vw,2.1rem)]">{title}</h3>
            <p className="max-w-md leading-relaxed text-muted sm:col-start-2 lg:col-start-auto">{body}</p>
            <div className="hidden h-24 w-40 overflow-hidden rounded-[18px] shadow-[0_0_0_1px_rgb(255_240_225/0.1)] sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:block lg:col-start-auto lg:row-auto">
              <img src={stepImgs[i]} alt="" className="h-full w-full object-cover" />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------- kitul, ca bento */

function Kit() {
  const { t, lang } = useLang();
  const k = t.landing.kitItems;
  const video = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const tiktok = posts[0];
  const line = recapLines[lang][0];

  useEffect(() => {
    if (still()) {
      video.current?.pause();
      setPaused(true);
    }
  }, []);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
    setPaused(v.paused);
  };

  return (
    <section id="kit" className="flex min-h-dvh scroll-mt-20 flex-col justify-center py-24">
      <div className="max-w-[54rem]">
        <p className="kicker">{t.landing.kitKicker}</p>
        <h2 className="display mt-5 text-[clamp(2.4rem,4.8vw,4.4rem)]">
          <Rich text={t.landing.kitTitle} />
        </h2>
      </div>

      <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-12 lg:grid-rows-[auto_auto]">
        {/* reel-ul real, randat de Afterglow pe proiectul demo */}
        <article className="glass flex flex-col rounded-[30px] p-4 md:row-span-2 lg:col-span-4">
          <div className="relative aspect-[9/16] overflow-hidden rounded-[22px] bg-black">
            <video ref={video} src="/presets/mainstage.mp4" poster="/presets/mainstage.jpg" autoPlay muted loop playsInline className="absolute inset-0 h-full w-full object-cover" />
            <button type="button" onClick={toggle} aria-label={paused ? t.result.play : t.result.pause} className="chip absolute bottom-4 left-4 !h-9 !w-9 justify-center !p-0">
              <Icon name={paused ? "play" : "pause"} size={13} />
            </button>
          </div>
          <div className="px-3 pt-5 pb-2">
            <h3 className="title text-xl">{k.reel[0]}</h3>
            <p className="mt-1.5 text-[0.95rem] leading-relaxed text-muted">{k.reel[1]}</p>
          </div>
        </article>

        <article className="glass zoom flex flex-col overflow-hidden rounded-[30px] lg:col-span-5">
          <div className="relative h-56 overflow-hidden lg:h-64">
            <img src="/demo/c4.jpg" alt="" className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-b from-transparent to-black/60" />
            <p className="display absolute inset-x-6 bottom-6 text-center text-[1.9rem] leading-[1.05] [text-shadow:0_2px_20px_rgb(0_0_0/.6)]">
              {line[0]} <span className="text-amber">{line[1]}</span>
            </p>
            <span className="chip absolute top-4 right-4">
              {t.ai.made} · {t.ai.voice}
            </span>
          </div>
          <div className="p-7">
            <h3 className="title text-xl">{k.recap[0]}</h3>
            <p className="mt-1.5 text-[0.95rem] leading-relaxed text-muted">{k.recap[1]}</p>
          </div>
        </article>

        <article className="glass flex flex-col rounded-[30px] p-7 lg:col-span-3">
          <div className="flex items-center gap-3">
            <span className="num inset-tint grid h-10 w-10 place-items-center rounded-[12px] text-xs">{tiktok.short}</span>
            <span className="font-medium">{tiktok.name}</span>
          </div>
          <p className="mt-5 leading-relaxed">{tiktok.text[lang]}</p>
          <p className="mt-3 text-[0.92rem] leading-relaxed text-amber/90">{tiktok.tags}</p>
          <div className="mt-auto pt-6">
            <h3 className="title text-xl">{k.texts[0]}</h3>
            <p className="mt-1.5 text-[0.95rem] leading-relaxed text-muted">{k.texts[1]}</p>
          </div>
        </article>

        <article className="glass rounded-[30px] p-7 md:col-span-2 lg:col-span-8">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="title text-xl">{k.cal[0]}</h3>
            <p className="text-[0.95rem] text-muted">{k.cal[1]}</p>
          </div>
          <ol className="mt-5 grid grid-cols-4 gap-3 sm:grid-cols-7">
            {calendar.map((c, i) => (
              <li key={c.date} className={`zoom ${i > 3 ? "hidden sm:block" : ""}`}>
                <div className="aspect-[4/5] overflow-hidden rounded-[14px] shadow-[0_0_0_1px_rgb(255_240_225/0.08)]">
                  <img src={c.img} alt="" className="h-full w-full object-cover" />
                </div>
                <p className="num mt-2 text-[0.75rem] text-muted">
                  {c.day[lang]} {c.date}
                </p>
                <p className={`mt-0.5 text-[0.78rem] leading-snug ${c.tickets ? "text-amber" : ""}`}>{c.tickets ? t.kit.tickets : c.where}</p>
              </li>
            ))}
          </ol>
        </article>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- final */

function Close() {
  const { t } = useLang();
  return (
    <section className="relative flex min-h-[80dvh] flex-col justify-center py-24">
      {/* lumina de final: răsăritul din spatele titlului */}
      <span aria-hidden className="pointer-events-none absolute bottom-0 left-1/2 -z-10 h-[60vh] w-[90vw] -translate-x-1/2 rounded-[100%] bg-[radial-gradient(closest-side,rgb(255_120_60/0.35),rgb(255_90_54/0.08)_60%,transparent)] blur-2xl" />
      <h2 className="display text-[clamp(3rem,8.4vw,8rem)]">
        {t.landing.closeTitle.map((line, i) => (
          <span key={i} className="block">
            <Rich text={line} />
          </span>
        ))}
      </h2>
      <div className="mt-12 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="lead max-w-md">{t.landing.closeLead}</p>
        <Link href="/eveniment/" className="btn btn-primary !min-h-16 !px-9 text-lg">
          {t.landing.cta} <Icon name="arrow" className="arrow" />
        </Link>
      </div>
    </section>
  );
}

// fonturile se încarcă după primul calcul al ScrollTrigger: recalculăm pozițiile
if (typeof window !== "undefined") document.fonts?.ready.then(() => ScrollTrigger.refresh());
