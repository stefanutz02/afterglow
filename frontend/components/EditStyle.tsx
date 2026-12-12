"use client";

import { Anton, Archivo_Black, Bebas_Neue, Bricolage_Grotesque, Caveat_Brush, Inter, Montserrat, Playfair_Display, Space_Grotesk } from "next/font/google";
import { useLang } from "@/lib/i18n";
import { FONT_IDS, GRADE_IDS, PRESET_IDS, PRESET_NAMES, type EditStyle, type PresetId } from "@/lib/api";

// aceleași 9 fonturi ca pe server (backend/fonts), ca previzualizarea să arate ca în video
const anton = Anton({ subsets: ["latin", "latin-ext"], weight: "400" });
const archivo = Archivo_Black({ subsets: ["latin", "latin-ext"], weight: "400" });
const bebas = Bebas_Neue({ subsets: ["latin", "latin-ext"], weight: "400" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin", "latin-ext"], weight: "800" });
const caveat = Caveat_Brush({ subsets: ["latin", "latin-ext"], weight: "400" });
const inter = Inter({ subsets: ["latin", "latin-ext"], weight: "700" });
const montserrat = Montserrat({ subsets: ["latin", "latin-ext"], weight: "900" });
const playfair = Playfair_Display({ subsets: ["latin", "latin-ext"], weight: "800", style: "italic" });
const space = Space_Grotesk({ subsets: ["latin", "latin-ext"], weight: "700" });
export const FONT_CLASS: Record<string, string> = {
  bricolage: bricolage.className, anton: anton.className, bebas: bebas.className, montserrat: montserrat.className,
  archivo: archivo.className, space: space.className, playfair: playfair.className, caveat: caveat.className, inter: inter.className,
};

export const SWATCH: Record<string, string> = {
  golden: "linear-gradient(135deg,#8A5A22,#F2C46B)",
  cold_mono: "linear-gradient(135deg,#0E0E0E,#D9D9D9)",
  pastel: "linear-gradient(135deg,#E9B8A0,#F6E2C4)",
  punchy: "linear-gradient(135deg,#B3122E,#FF8A3D)",
  teal_orange: "linear-gradient(135deg,#0E5A63,#F09A52)",
  natural: "linear-gradient(135deg,#55606B,#C9B9A6)",
};

// presetul → look-ul și fontul lui (ca în backend/presets.py), pentru card și pentru „Din preset”
export const PRESET_LOOK: Record<PresetId, { grade: string; font: string }> = {
  mainstage: { grade: "golden", font: "anton" },
  warehouse: { grade: "cold_mono", font: "space" },
  sunset: { grade: "pastel", font: "caveat" },
  velocity: { grade: "punchy", font: "montserrat" },
  cinematic: { grade: "teal_orange", font: "playfair" },
  pov: { grade: "natural", font: "inter" },
};

const AUTO_BG = "conic-gradient(from 90deg,#FF5A36,#FFB547,#5BD69A,#7FB7FF,#FF5A36)";

/** Stilul editului: presetul decide stilul; descrierea, culoarea și fontul sunt opționale. */
export function EditStyleForm({ value, onChange }: { value: EditStyle; onChange: (v: EditStyle) => void }) {
  const { t } = useLang();
  const s = t.style;
  const ov = value.overrides ?? {};
  const setOverride = (k: "grade" | "font", v: string | undefined) => {
    const next = { ...ov };
    if (v) next[k] = v as never;
    else delete next[k];
    onChange({ ...value, overrides: next });
  };
  const base = value.preset === "auto" ? null : PRESET_LOOK[value.preset];

  return (
    <div className="grid gap-7">
      <div className="grid gap-2">
        <span className="text-[0.9rem] text-muted">{s.preset}</span>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          {(["auto", ...PRESET_IDS] as const).map((id) => {
            const on = value.preset === id;
            const look = id === "auto" ? null : PRESET_LOOK[id];
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                data-preset={id}
                onClick={() => onChange({ ...value, preset: id })}
                className={`inset-tint grid content-start gap-2 rounded-[16px] p-2.5 text-left transition ${on ? "ring-1 ring-amber/70" : "opacity-80 hover:opacity-100"}`}
              >
                <span className="grid h-16 place-items-center rounded-[11px] text-[1.15rem] text-white" style={{ background: look ? SWATCH[look.grade] : AUTO_BG }}>
                  <span className={look ? FONT_CLASS[look.font] : ""} style={{ textShadow: "0 1px 6px rgba(0,0,0,.55)" }}>
                    {id === "auto" ? "✦" : PRESET_NAMES[id]}
                  </span>
                </span>
                <span className="text-[0.92rem] font-semibold text-ink">{id === "auto" ? s.auto : PRESET_NAMES[id]}</span>
                <span className="text-[0.76rem] leading-snug text-muted">{id === "auto" ? s.autoDesc : s.presets[id].desc}</span>
                {id !== "auto" && (
                  <span className="flex flex-wrap gap-1">
                    {s.presets[id].tags.map((tag) => (
                      <span key={tag} className="rounded-full border border-white/10 px-2 py-0.5 text-[0.66rem] text-muted">
                        {tag}
                      </span>
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <label className="grid gap-2">
        <span className="text-[0.9rem] text-muted">{s.brief}</span>
        <textarea
          className="field !h-auto min-h-[80px] resize-y py-3 leading-relaxed"
          value={value.brief}
          maxLength={600}
          onChange={(e) => onChange({ ...value, brief: e.target.value })}
          placeholder={s.briefPh}
        />
        <span className="flex flex-wrap gap-2">
          {s.examples.map((ex) => (
            <button key={ex} type="button" className="chip hover:text-ink" onClick={() => onChange({ ...value, brief: ex })}>
              {ex}
            </button>
          ))}
        </span>
        <span className="text-[0.78rem] text-muted">{s.briefHint}</span>
      </label>

      <div className="grid gap-2">
        <span className="text-[0.9rem] text-muted">{s.look}</span>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {([undefined, ...GRADE_IDS] as const).map((g) => {
            const on = ov.grade === g;
            const shown = g ?? base?.grade;
            return (
              <button
                key={g ?? "preset"}
                type="button"
                aria-pressed={on}
                onClick={() => setOverride("grade", g)}
                className={`inset-tint grid gap-2 rounded-[14px] p-2 text-left text-[0.8rem] transition ${on ? "ring-1 ring-amber/70 text-ink" : "text-muted hover:text-ink"}`}
              >
                <span className="block h-9 rounded-[9px]" style={{ background: shown ? SWATCH[shown] : AUTO_BG }} />
                {g ? s.grades[g] : s.fromPreset}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-2">
        <span className="text-[0.9rem] text-muted">{s.font}</span>
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
          {([undefined, ...FONT_IDS] as const).map((f) => {
            const on = ov.font === f;
            const shown = f ?? base?.font;
            return (
              <button
                key={f ?? "preset"}
                type="button"
                aria-pressed={on}
                onClick={() => setOverride("font", f)}
                className={`inset-tint grid h-[70px] content-center justify-items-center gap-1 rounded-[14px] px-1 transition ${on ? "ring-1 ring-amber/70 text-ink" : "text-muted hover:text-ink"}`}
              >
                <span className={`text-[1.25rem] leading-none ${shown ? FONT_CLASS[shown] : ""}`}>{shown ? "Aa" : "✦"}</span>
                <span className="text-[0.68rem]">{f ? s.fonts[f] : s.fromPreset}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
