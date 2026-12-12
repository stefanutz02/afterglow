"use client";

import { motion } from "motion/react";

/** Control segmentat cu pastila care alunecă între opțiuni. `id` trebuie să fie unic pe pagină. */
export function Segmented({ id, options, value, onChange, className = "" }: {
  id: string;
  options: readonly string[];
  value: number;
  onChange: (i: number) => void;
  className?: string;
}) {
  return (
    <div className={`grid rounded-full bg-black/25 p-1 shadow-[inset_0_1px_2px_rgb(0_0_0/0.4),0_0_0_1px_rgb(255_240_225/0.07)] ${className}`} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }} role="radiogroup">
      {options.map((o, i) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === i}
          onClick={() => onChange(i)}
          className={`relative h-11 rounded-full text-[0.95rem] transition-colors ${value === i ? "text-ink" : "text-muted hover:text-ink"}`}
        >
          {value === i && (
            <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-full bg-white/[0.1] shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_4px_14px_-6px_rgb(0_0_0/0.6)]" transition={{ type: "spring", bounce: 0, visualDuration: 0.3 }} />
          )}
          <span className="relative">{o}</span>
        </button>
      ))}
    </div>
  );
}
