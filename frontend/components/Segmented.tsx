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
    <div className={`inset-tint grid rounded-[14px] p-1 ${className}`} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }} role="radiogroup">
      {options.map((o, i) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === i}
          onClick={() => onChange(i)}
          className={`relative h-11 rounded-[10px] text-[0.95rem] transition-colors ${value === i ? "text-ink" : "text-muted hover:text-ink"}`}
        >
          {value === i && (
            <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-[10px] bg-white/[0.09] shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]" transition={{ type: "spring", bounce: 0, visualDuration: 0.3 }} />
          )}
          <span className="relative">{o}</span>
        </button>
      ))}
    </div>
  );
}
