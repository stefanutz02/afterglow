"use client";

import { useId } from "react";
import { motion, useReducedMotion } from "motion/react";
import { fmt } from "@/lib/demo";

const W = 1000;

/** Catmull-Rom -> Bézier: o curbă lină prin toate punctele. */
export function smoothPath(pts: [number, number][]) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1] ?? pts[i];
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const [x3, y3] = pts[i + 2] ?? pts[i + 1];
    d += ` C${x1 + (x2 - x0) / 6},${y1 + (y2 - y0) / 6} ${x2 - (x3 - x1) / 6},${y2 - (y3 - y1) / 6} ${x2},${y2}`;
  }
  return d;
}

type Props = {
  data: number[];
  moments: { id: string; t: number }[];
  height?: number;
  /** 0–1: cât din curbă e deja analizat (ecranul de procesare). Lipsă = toată. */
  progress?: number;
  labels?: boolean;
  axis?: boolean;
  /** desenează curba de la stânga la dreapta la montare */
  draw?: boolean;
  delay?: number;
  active?: string | null;
  onActive?: (id: string | null) => void;
};

export function EnergyCurve({ data, moments, height = 240, progress, labels, axis, draw, delay = 0, active, onActive }: Props) {
  const uid = useId().replace(/:/g, "");
  const reduce = useReducedMotion();
  const duration = data.length - 1;
  const pad = 22; // loc pentru etichetele de deasupra vârfurilor
  const y = (v: number) => pad + (1 - v) * (height - pad - 8);

  // momentele reale au secunde fracționare: valoarea curbei se interpolează
  const at = (t: number) => {
    const i = Math.max(0, Math.min(duration, Math.floor(t)));
    const f = Math.min(1, Math.max(0, t - i));
    return (data[i] ?? 0) * (1 - f) + (data[Math.min(duration, i + 1)] ?? 0) * f;
  };
  const line = smoothPath(data.map((v, i) => [(i / duration) * W, y(v)]));
  const area = `${line} L${W},${height} L0,${height} Z`;

  const live = progress !== undefined;
  const shown = live ? progress : 1;
  const drawTime = reduce ? 0 : 1.8;
  const animateDraw = draw && !live && !reduce;

  return (
    <div className="relative select-none">
      <div className="relative" style={{ height }}>
        <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={`s${uid}`} x1="0" x2="1">
              <stop offset="0" stopColor="#ffb547" />
              <stop offset="1" stopColor="#ff5a36" />
            </linearGradient>
            <linearGradient id={`f${uid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#ff5a36" stopOpacity=".22" />
              <stop offset="1" stopColor="#ff5a36" stopOpacity="0" />
            </linearGradient>
            <clipPath id={`c${uid}`}>
              <motion.rect
                x="0" y="-40" height={height + 80}
                initial={{ width: animateDraw ? 0 : shown * W }}
                animate={{ width: shown * W }}
                transition={animateDraw ? { duration: drawTime, delay, ease: [0.45, 0, 0.2, 1] } : { duration: 0.9, ease: "linear" }}
              />
            </clipPath>
            <filter id={`g${uid}`} x="-5%" y="-20%" width="110%" height="140%">
              <feGaussianBlur stdDeviation="6" />
            </filter>
          </defs>

          {/* grila fină */}
          {[0.25, 0.5, 0.75].map((g) => (
            <line key={g} x1="0" x2={W} y1={height * g} y2={height * g} stroke="rgb(255 240 225 / .06)" vectorEffect="non-scaling-stroke" />
          ))}

          {/* ce urmează să fie analizat: punctat, abia vizibil */}
          {live && <path d={line} fill="none" stroke="rgb(255 240 225 / .14)" strokeWidth="1.5" strokeDasharray="1 7" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}

          <g clipPath={`url(#c${uid})`}>
            <path d={area} fill={`url(#f${uid})`} />
            <path d={line} fill="none" stroke={`url(#s${uid})`} strokeWidth="5" opacity=".55" filter={`url(#g${uid})`} vectorEffect="non-scaling-stroke" />
            <path d={line} fill="none" stroke={`url(#s${uid})`} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>

        {/* cursorul de analiză */}
        {live && progress < 1 && (
          <motion.div className="absolute top-0 bottom-0 w-px bg-gradient-to-b from-amber via-amber/60 to-transparent" animate={{ left: `${progress * 100}%` }} transition={{ duration: 0.9, ease: "linear" }} />
        )}

        {/* momentele alese, ca puncte aprinse (HTML, ca să rămână rotunde) */}
        {moments.map((m) => {
          const x = m.t / duration;
          const visible = x <= shown;
          const isActive = active === m.id;
          return (
            <motion.button
              key={m.id}
              type="button"
              tabIndex={onActive ? 0 : -1}
              aria-label={`${m.id} · ${fmt(m.t)}`}
              onMouseEnter={() => onActive?.(m.id)}
              onMouseLeave={() => onActive?.(null)}
              onFocus={() => onActive?.(m.id)}
              onBlur={() => onActive?.(null)}
              className="absolute -translate-x-1/2 -translate-y-1/2 cursor-default"
              style={{ left: `${x * 100}%`, top: y(at(m.t)) }}
              initial={{ scale: 0, opacity: 0 }}
              animate={visible ? { scale: isActive ? 1.35 : 1, opacity: 1 } : { scale: 0, opacity: 0 }}
              transition={{ type: "spring", bounce: 0.3, visualDuration: 0.45, delay: animateDraw ? delay + x * drawTime : 0 }}
            >
              <span className="glow-pulse absolute -inset-3 rounded-full bg-coral/50 blur-[6px]" />
              <span className="relative block h-[15px] w-[15px] rounded-full border-[3px] border-coral bg-[#ffe9d6] shadow-[0_0_18px_rgb(255_90_54/.9)]" />
              {labels && <span className="num absolute -top-6 left-1/2 -translate-x-1/2 text-[0.7rem] text-ink/80">{m.id}</span>}
            </motion.button>
          );
        })}
      </div>

      {axis && (
        <div className="num relative mt-4 h-4 text-[0.72rem] text-muted/80">
          {[0, 60, 120, 180, 240].filter((s) => s < duration - 25).map((s) => (
            <span key={s} className="absolute" style={{ left: `${(s / duration) * 100}%` }}>{fmt(s)}</span>
          ))}
          <span className="absolute right-0">{fmt(duration)}</span>
        </div>
      )}
    </div>
  );
}
