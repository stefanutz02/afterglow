"use client";

import { Anton, Archivo_Black, Bebas_Neue, Bricolage_Grotesque, Caveat_Brush, Montserrat, Playfair_Display, Space_Grotesk } from "next/font/google";
import { useLang } from "@/lib/i18n";
import { STYLE_OPTIONS, type EditStyle } from "@/lib/api";

// aceleași 8 fonturi ca pe server (backend/fonts), ca previzualizarea să arate ca în video
const anton = Anton({ subsets: ["latin", "latin-ext"], weight: "400" });
const archivo = Archivo_Black({ subsets: ["latin", "latin-ext"], weight: "400" });
const bebas = Bebas_Neue({ subsets: ["latin", "latin-ext"], weight: "400" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin", "latin-ext"], weight: "800" });
const caveat = Caveat_Brush({ subsets: ["latin", "latin-ext"], weight: "400" });
const montserrat = Montserrat({ subsets: ["latin", "latin-ext"], weight: "900" });
const playfair = Playfair_Display({ subsets: ["latin", "latin-ext"], weight: "800", style: "italic" });
const space = Space_Grotesk({ subsets: ["latin", "latin-ext"], weight: "700" });
const FONT_CLASS: Record<string, string> = {
  bricolage: bricolage.className, anton: anton.className, bebas: bebas.className, montserrat: montserrat.className,
  archivo: archivo.className, space: space.className, playfair: playfair.className, caveat: caveat.className,
};

const SWATCH: Record<string, string> = {
  afterglow: "linear-gradient(135deg,#FF5A36,#FFB547)",
  neon: "linear-gradient(135deg,#FF3DCB,#3D7BFF)",
  cinematic: "linear-gradient(180deg,#000 0 16%,#0E6B73 16%,#FF9A3D 84%,#000 84%)",
  film: "linear-gradient(135deg,#6B4F2E,#E3C48F)",
  mono: "linear-gradient(135deg,#111,#EEE)",
  clean: "linear-gradient(135deg,#7FB7FF,#FFD9B0)",
};

type ListKey = "transitions" | "motions" | "fx" | "speeds" | "text";

/** Cum vrea organizatorul editul: descriere liberă, look, font și ce animații are voie să folosească editorul AI. */
export function EditStyleForm({ value, onChange }: { value: EditStyle; onChange: (v: EditStyle) => void }) {
  const { t } = useLang();
  const s = t.style;
  const set = <K extends keyof EditStyle>(k: K, v: EditStyle[K]) => onChange({ ...value, [k]: v });
  const toggle = (k: ListKey, token: string) => {
    const list = value[k] as string[];
    set(k, (list.includes(token) ? list.filter((x) => x !== token) : [...list, token]) as never);
  };

  return (
    <div className="grid gap-7">
      <label className="grid gap-2">
        <span className="text-[0.9rem] text-muted">{s.brief}</span>
        <textarea
          className="field !h-auto min-h-[92px] resize-y py-3 leading-relaxed"
          value={value.brief}
          maxLength={600}
          onChange={(e) => set("brief", e.target.value)}
          placeholder={s.briefPh}
        />
        <span className="flex flex-wrap gap-2">
          {s.examples.map((ex) => (
            <button key={ex} type="button" className="chip hover:text-ink" onClick={() => set("brief", ex)}>
              {ex}
            </button>
          ))}
        </span>
      </label>

      <div className="grid gap-2">
        <span className="text-[0.9rem] text-muted">{s.look}</span>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-7">
          {["auto", ...STYLE_OPTIONS.grades].map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={value.grade === g}
              onClick={() => set("grade", g as EditStyle["grade"])}
              className={`inset-tint grid gap-2 rounded-[14px] p-2 text-left text-[0.82rem] transition ${value.grade === g ? "ring-1 ring-amber/70 text-ink" : "text-muted hover:text-ink"}`}
            >
              <span className="block h-10 rounded-[9px]" style={{ background: g === "auto" ? "conic-gradient(from 90deg,#FF5A36,#FFB547,#3D7BFF,#FF3DCB,#FF5A36)" : SWATCH[g] }} />
              {g === "auto" ? s.auto : s.grades[g]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-2">
        <span className="text-[0.9rem] text-muted">{s.font}</span>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-9">
          {["auto", ...STYLE_OPTIONS.fonts].map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={value.font === f}
              onClick={() => set("font", f as EditStyle["font"])}
              className={`inset-tint grid h-[74px] content-center justify-items-center gap-1 rounded-[14px] px-1 transition ${value.font === f ? "ring-1 ring-amber/70 text-ink" : "text-muted hover:text-ink"}`}
            >
              <span className={`text-[1.35rem] leading-none ${f === "auto" ? "" : FONT_CLASS[f]}`}>{f === "auto" ? "✦" : "Hype"}</span>
              <span className="text-[0.7rem]">{f === "auto" ? s.auto : s.fonts[f]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[0.9rem] text-muted">{s.anims}</span>
          <span className="text-[0.78rem] text-muted">{s.animsHint}</span>
        </div>
        {(Object.keys(STYLE_OPTIONS.lists) as ListKey[]).map((k) => {
          const list = value[k] as string[];
          return (
            <div key={k} className="grid gap-2 sm:grid-cols-[8.5rem_1fr] sm:items-center">
              <span className="kicker">{s.groups[k]}</span>
              <span className="flex flex-wrap gap-2">
                {STYLE_OPTIONS.lists[k].map((token) => {
                  const on = list.includes(token);
                  return (
                    <button
                      key={token}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(k, token)}
                      className={`chip transition ${on ? "chip-hot !bg-amber/10" : list.length ? "opacity-45 hover:opacity-100" : "hover:text-ink"}`}
                    >
                      {s.labels[k][token] ?? token}
                    </button>
                  );
                })}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
