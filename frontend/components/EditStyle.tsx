"use client";

import { Icon } from "./Icon";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Anton, Archivo_Black, Bebas_Neue, Bricolage_Grotesque, Caveat_Brush, Inter, Montserrat, Playfair_Display, Space_Grotesk } from "next/font/google";
import { useLang } from "@/lib/i18n";
import { FONT_IDS, GRADE_IDS, LENGTH_OPTIONS, PRESET_IDS, PRESET_NAMES, projectFile, quickPreview, SUBTITLE_STYLES, type SubtitleStyle, type EditStyle, type PresetId, type QuickPreview, type StyleOverrides } from "@/lib/api";
import { PRESET_SPECS, type StyleSpec } from "@/lib/presets";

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

const AUTO_BG = "conic-gradient(from 90deg,#FF5A36,#FFB547,#5BD69A,#7FB7FF,#FF5A36)";
const MINE_KEY = "afterglow.mypreset";
type Mine = { preset: PresetId; overrides: StyleOverrides };

function readMine(): Mine | null {
  try {
    const m = JSON.parse(localStorage.getItem(MINE_KEY) || "null");
    return m && PRESET_IDS.includes(m.preset) ? m : null;
  } catch {
    return null;
  }
}

/** Cardul unui preset: o previzualizare reală (6 s, randată cu pipeline-ul nostru), pornește la hover sau la atingere. */
function PresetCard({ id, on, onPick, title, desc, tags, badge }: { id: PresetId | "auto"; on: boolean; onPick: () => void; title: string; desc: string; tags?: string[]; badge?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const play = () => video.current?.play().catch(() => {});
  const stop = () => {
    if (!video.current) return;
    video.current.pause();
    video.current.currentTime = 0;
  };
  return (
    <button
      type="button"
      aria-pressed={on}
      data-preset={id}
      onMouseEnter={play}
      onMouseLeave={stop}
      onFocus={play}
      onBlur={stop}
      onClick={() => {
        onPick();
        play();
      }}
      className={`inset-tint group grid min-w-0 content-start gap-2 rounded-[16px] p-2 text-left transition ${on ? "ring-1 ring-amber/80" : "opacity-85 hover:opacity-100"}`}
    >
      <span className="relative block aspect-[9/14] overflow-hidden rounded-[11px]" style={{ background: id === "auto" ? AUTO_BG : "#000" }}>
        {id === "auto" ? (
          <span className="absolute inset-0 grid place-items-center text-3xl text-white">✦</span>
        ) : (
          <video ref={video} src={`/presets/${id}.mp4`} poster={`/presets/${id}.jpg`} muted loop playsInline preload="none" className="absolute inset-0 h-full w-full object-cover" />
        )}
        {badge && <span className="absolute top-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[0.62rem] text-amber backdrop-blur">{badge}</span>}
      </span>
      <span className="px-0.5 text-[0.92rem] font-semibold text-ink">{title}</span>
      <span className="px-0.5 text-[0.74rem] leading-snug text-muted">{desc}</span>
      {tags && (
        <span className="flex flex-wrap gap-1 px-0.5 pb-0.5">
          {tags.map((tag) => (
            <span key={tag} className="rounded-full border border-white/10 px-2 py-0.5 text-[0.64rem] text-muted">
              {tag}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

/** F15: cum arată fiecare stil de subtitrare, ca în video (aceleași fonturi și culori ca în backend/recap.py). */
function SubtitleSample({ mode }: { mode: SubtitleStyle }) {
  const stroke = (w: number) => ({ WebkitTextStroke: `${w}px #000`, paintOrder: "stroke fill" }) as const;
  if (mode === "bold")
    return (
      <span className={`${montserrat.className} text-[1.05rem] leading-none text-[#FFD700] uppercase`} style={{ ...stroke(3), textShadow: "0 2px 0 rgb(0 0 0/.5)" }}>
        în noaptea
      </span>
    );
  if (mode === "minimal")
    return <span className={`${inter.className} text-[0.72rem] text-white [text-shadow:0_1px_3px_rgb(0_0_0/.9)]`}>a fost seara noastră</span>;
  if (mode === "karaoke")
    return (
      <span className={`${bricolage.className} text-[0.9rem] text-white`} style={stroke(2)}>
        <span className="text-amber">a fost</span> seara noastră
      </span>
    );
  return (
    <span className={`${bricolage.className} text-[0.9rem] text-white`} style={stroke(2)}>
      a <span className="inline-block scale-110 text-amber">fost</span> seara
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[11rem_1fr] sm:items-center">
      <span className="text-[0.84rem] text-muted">{label}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`chip normal-case tracking-normal transition ${on ? "chip-hot !bg-amber/10" : "hover:text-ink"}`}>
      {children}
    </button>
  );
}

function Slider({ value, min, max, step, onChange, left, right }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; left?: string; right?: string }) {
  return (
    <span className="flex w-full max-w-[26rem] items-center gap-3 text-[0.78rem] text-muted">
      {left && <span>{left}</span>}
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[#FFB547]" />
      {right && <span>{right}</span>}
    </span>
  );
}

/** „Personalizează”: toate setările presetului, grupate. Fiecare schimbare devine un override peste preset. */
function Customize({ value, onChange, currentTexts }: { value: EditStyle; onChange: (v: EditStyle) => void; currentTexts?: { texts: string[]; endLine: string } }) {
  const { t } = useLang();
  const s = t.style;
  const k = s.k;
  const base = PRESET_SPECS[value.preset === "auto" ? "mainstage" : value.preset] as unknown as StyleSpec;
  const ov = value.overrides ?? {};
  const cur = { ...base, ...ov } as StyleSpec;
  const set = (patch: StyleOverrides) => onChange({ ...value, overrides: { ...ov, ...patch } });
  const toggleIn = (key: "transitions" | "fx", token: string) => {
    const list = [...cur[key]];
    set({ [key]: list.includes(token) ? list.filter((x) => x !== token) : [...list, token] } as StyleOverrides);
  };
  const texts = [...(cur.texts ?? [])];
  const setText = (i: number, v: string) => {
    const next = [texts[0] ?? "", texts[1] ?? ""];
    next[i] = v;
    set({ texts: next[1] ? next : next[0] ? [next[0]] : [] });
  };
  const [saved, setSaved] = useState(false);

  return (
    <div className="grid gap-6 rounded-[20px] border border-white/10 p-5 sm:p-6" data-customize>
      <p className="text-[0.82rem] text-muted">{value.preset === "auto" ? s.customizeAuto : s.customizeHint}</p>

      <section className="grid gap-3">
        <p className="kicker">{s.groups.rhythm}</p>
        <Row label={`${s.k.slow} ↔ ${s.k.fast}`}>
          <Slider value={cur.pace} min={-1} max={1} step={0.25} onChange={(v) => set({ pace: v })} left={k.slow} right={k.fast} />
        </Row>
        <Row label={k.fasterOnDrop}>
          <Chip on={cur.faster_on_drop} onClick={() => set({ faster_on_drop: !cur.faster_on_drop })}>{cur.faster_on_drop ? "✓" : "—"}</Chip>
        </Row>
      </section>

      <section className="grid gap-3">
        <p className="kicker">{s.groups.transitions}</p>
        <Row label={k.allowed}>
          {(["whip", "flash", "strobe", "zoom_punch"] as const).map((x) => (
            <Chip key={x} on={cur.transitions.includes(x)} onClick={() => toggleIn("transitions", x)}>{k.trans[x]}</Chip>
          ))}
        </Row>
        <Row label={k.rate}>
          {(["rare", "normal", "often"] as const).map((x) => (
            <Chip key={x} on={cur.transition_rate === x} onClick={() => set({ transition_rate: x })}>{k.rates[x]}</Chip>
          ))}
        </Row>
        <p className="text-[0.76rem] text-muted sm:pl-[11.5rem]">{k.cutsNote}</p>
      </section>

      <section className="grid gap-3">
        <p className="kicker">{s.groups.motion}</p>
        <Row label={k.camera}>
          {(["static", "push_in", "slow_push"] as const).map((x) => (
            <Chip key={x} on={cur.motion === x} onClick={() => set({ motion: x })}>{k.motions[x]}</Chip>
          ))}
        </Row>
        <Row label={k.slowIntro}>
          {[1, 0.75, 0.5].map((x) => (
            <Chip key={x} on={cur.slow_intro === x} onClick={() => set({ slow_intro: x })}>{x === 1 ? "—" : `${x}×`}</Chip>
          ))}
        </Row>
        <Row label={`${k.speedRamp} · ${k.punch}`}>
          <Chip on={cur.speed_ramp} onClick={() => set({ speed_ramp: !cur.speed_ramp })}>{k.speedRamp}</Chip>
          <Chip on={cur.punch_on_drop} onClick={() => set({ punch_on_drop: !cur.punch_on_drop })}>{k.punch}</Chip>
        </Row>
      </section>

      <section className="grid gap-3">
        <p className="kicker">{s.groups.effects}</p>
        <Row label={k.allowed}>
          {(["rgb_split", "shake", "glitch", "freeze"] as const).map((x) => (
            <Chip key={x} on={cur.fx.includes(x)} onClick={() => toggleIn("fx", x)}>{k.fx[x]}</Chip>
          ))}
        </Row>
        <Row label={k.intensity}>
          <Slider value={cur.fx_intensity} min={0.2} max={1.5} step={0.1} onChange={(v) => set({ fx_intensity: v })} />
        </Row>
        <Row label={k.dropOnly}>
          <Chip on={cur.fx_drop_only} onClick={() => set({ fx_drop_only: !cur.fx_drop_only })}>{cur.fx_drop_only ? "✓" : "—"}</Chip>
        </Row>
      </section>

      <section className="grid gap-3">
        <p className="kicker">{s.groups.colour}</p>
        <Row label={s.look}>
          {GRADE_IDS.map((g) => (
            <button key={g} type="button" aria-pressed={cur.grade === g} onClick={() => set({ grade: g })} className={`flex items-center gap-2 rounded-full border px-2.5 py-1 text-[0.78rem] transition ${cur.grade === g ? "border-amber/70 text-ink" : "border-white/10 text-muted hover:text-ink"}`}>
              <span className="h-3.5 w-3.5 rounded-full" style={{ background: SWATCH[g] }} />
              {s.grades[g]}
            </button>
          ))}
        </Row>
        <Row label={k.lookStrength}>
          <Slider value={cur.grade_intensity} min={0} max={1} step={0.1} onChange={(v) => set({ grade_intensity: v })} left="0%" right={`${Math.round(cur.grade_intensity * 100)}%`} />
        </Row>
        <Row label={k.grain}>
          <Slider value={cur.grain} min={0} max={1} step={0.1} onChange={(v) => set({ grain: v })} left="0" right={`${Math.round(cur.grain * 100)}%`} />
        </Row>
      </section>

      <section className="grid gap-3">
        <p className="kicker">{s.groups.text}</p>
        <Row label={s.font}>
          {FONT_IDS.map((f) => (
            <button key={f} type="button" aria-pressed={cur.font === f} onClick={() => set({ font: f })} className={`rounded-[10px] border px-2.5 py-1 text-[0.95rem] transition ${FONT_CLASS[f]} ${cur.font === f ? "border-amber/70 text-ink" : "border-white/10 text-muted hover:text-ink"}`}>
              {s.fonts[f]}
            </button>
          ))}
        </Row>
        <Row label={k.size}>
          {(["s", "m", "l", "xl"] as const).map((x) => (
            <Chip key={x} on={cur.text_size === x} onClick={() => set({ text_size: x })}>{k.sizes[x]}</Chip>
          ))}
          <Chip on={cur.uppercase} onClick={() => set({ uppercase: !cur.uppercase })}>{k.upper}</Chip>
        </Row>
        <Row label={k.position}>
          {(["top", "center", "lower", "lower_left"] as const).map((x) => (
            <Chip key={x} on={cur.text_position === x} onClick={() => set({ text_position: x })}>{k.positions[x]}</Chip>
          ))}
        </Row>
        <Row label={k.animation}>
          {(["fade", "cut", "slide_up", "typewriter", "word_by_word", "pop"] as const).map((x) => (
            <Chip key={x} on={cur.text_animation === x} onClick={() => set({ text_animation: x })}>{k.anims[x]}</Chip>
          ))}
        </Row>
        <Row label={k.accent}>
          <input type="color" value={cur.accent || "#FFB547"} onChange={(e) => set({ accent: e.target.value })} className="h-8 w-12 cursor-pointer rounded border border-white/10 bg-transparent" aria-label={k.accent} />
          <Chip on={!cur.accent} onClick={() => set({ accent: "" })}>{k.accentAuto}</Chip>
        </Row>
        <Row label={k.howMany}>
          {[0, 1, 2].map((x) => (
            <Chip key={x} on={cur.max_texts === x} onClick={() => set({ max_texts: x })}>{x === 0 ? k.none : x}</Chip>
          ))}
        </Row>
        {cur.max_texts >= 1 && (
          <Row label={k.text1}>
            <input className="field max-w-[26rem]" value={texts[0] ?? ""} maxLength={60} onChange={(e) => setText(0, e.target.value)} placeholder={currentTexts?.texts[0] || k.textAuto} />
          </Row>
        )}
        {cur.max_texts >= 2 && (
          <Row label={k.text2}>
            <input className="field max-w-[26rem]" value={texts[1] ?? ""} maxLength={60} onChange={(e) => setText(1, e.target.value)} placeholder={currentTexts?.texts[1] || k.textAuto} />
          </Row>
        )}
      </section>

      <section className="grid gap-3">
        <p className="kicker">{s.groups.final}</p>
        <Row label={k.card}>
          <Chip on={cur.card} onClick={() => set({ card: !cur.card })}>{cur.card ? "✓" : "—"}</Chip>
        </Row>
        {cur.card && (
          <Row label={k.endLine}>
            <input className="field max-w-[26rem]" value={cur.end_line} maxLength={60} onChange={(e) => set({ end_line: e.target.value })} placeholder={currentTexts?.endLine || k.endLinePh} />
          </Row>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-ghost" onClick={() => onChange({ ...value, overrides: {} })}>
          {s.reset}
        </button>
        {value.preset !== "auto" && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              localStorage.setItem(MINE_KEY, JSON.stringify({ preset: value.preset, overrides: ov }));
              setSaved(true);
            }}
          >
            {s.saveMine}
          </button>
        )}
        {saved && <span className="text-[0.8rem] text-ok">{s.mineSaved}</span>}
      </div>
    </div>
  );
}

/** „Previzualizare rapidă”: primele 6 s la 360p, pe clipurile proiectului, înainte de randarea finală. */
function Preview({ projectId, style }: { projectId: string; style: EditStyle }) {
  const { t } = useLang();
  const s = t.style;
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(QuickPreview & { v: number }) | null>(null);
  const [error, setError] = useState("");
  async function run() {
    setBusy(true);
    setError("");
    try {
      const r = await quickPreview(projectId, style);
      setResult({ ...r, v: Date.now() });
    } catch {
      setError(s.previewFailed);
    }
    setBusy(false);
  }
  return (
    <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-start sm:gap-6" data-quick-preview>
      <div className="grid gap-2">
        <button type="button" className="btn btn-ghost" onClick={run} disabled={busy}>
          {busy ? s.previewing : s.previewBtn}
        </button>
        <span className="max-w-[16rem] text-[0.78rem] text-muted">{s.previewHint}</span>
      </div>
      {result && (
        <div className="flex flex-wrap items-start gap-4">
          <video key={result.v} src={`${projectFile(projectId, result.file)}?v=${result.v}`} controls autoPlay playsInline className="aspect-[9/16] w-[180px] rounded-[12px] bg-black" />
          <p className="max-w-[22rem] text-[0.82rem] leading-relaxed text-muted" data-preview-info>
            <span className="text-ink">{result.preset_name}</span> · {s.previewDone(result.seconds, result.reused_content)}
            {result.texts.length > 0 && <> · {result.texts.map((x) => `„${x}”`).join(", ")}</>}
          </p>
        </div>
      )}
      {error && <p className="text-sm text-coral" role="alert">{error}</p>}
    </div>
  );
}

/** Stilul editului: galeria de preseturi (cu previzualizări reale), descrierea pentru conținut, „Personalizează”,
 *  iar pe un proiect deja analizat și „Previzualizare rapidă”. */
export function EditStyleForm({ value, onChange, projectId, currentTexts, maxClip }: {
  value: EditStyle;
  onChange: (v: EditStyle) => void;
  projectId?: string;
  currentTexts?: { texts: string[]; endLine: string };
  /** durata celui mai lung clip: reel-ul nu poate fi mai lung (o singură pistă audio) */
  maxClip?: number;
}) {
  const { t } = useLang();
  const s = t.style;
  const [mine, setMine] = useState<Mine | null>(null);
  const [open, setOpen] = useState(Object.keys(value.overrides ?? {}).length > 0);
  useEffect(() => setMine(readMine()), [open]);

  return (
    <div className="grid gap-7">
      <div className="grid gap-2">
        <span className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[0.9rem] text-muted">{s.preset}</span>
          <span className="text-[0.74rem] text-muted">{s.hover}</span>
        </span>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-3">
          <PresetCard id="auto" on={value.preset === "auto"} onPick={() => onChange({ ...value, preset: "auto" })} title={s.auto} desc={s.autoDesc} />
          {mine && (
            <PresetCard
              id={mine.preset}
              on={false}
              onPick={() => {
                onChange({ ...value, preset: mine.preset, overrides: mine.overrides });
                setOpen(true);
              }}
              title={s.mine}
              desc={`${PRESET_NAMES[mine.preset]} · ${s.mineDesc}`}
              badge="★"
            />
          )}
          {PRESET_IDS.map((id) => (
            <PresetCard key={id} id={id} on={value.preset === id} onPick={() => onChange({ ...value, preset: id })} title={PRESET_NAMES[id]} desc={s.presets[id].desc} tags={s.presets[id].tags} />
          ))}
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
        <span className="text-[0.9rem] text-muted">{s.length}</span>
        <span className="flex flex-wrap gap-2">
          {LENGTH_OPTIONS.map((n) => {
            const tooLong = !!maxClip && n > 0 && n > Math.ceil(maxClip) + 0.5;
            return (
              <Chip key={n} on={(value.length ?? 0) === n} onClick={() => !tooLong && onChange({ ...value, length: n })}>
                <span className={tooLong ? "opacity-40" : ""}>{n ? `${n} s` : s.lengthAuto}</span>
              </Chip>
            );
          })}
        </span>
        <span className="text-[0.78rem] text-muted">{maxClip ? s.lengthHint(Math.floor(maxClip)) : s.lengthHintNoClips}</span>
      </div>

      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 accent-[#FFB547]"
          checked={value.ai_label !== false}
          onChange={(e) => onChange({ ...value, ai_label: e.target.checked })}
        />
        <span className="grid gap-0.5">
          <span className="text-[0.92rem]">{s.label}</span>
          <span className="text-[0.78rem] text-muted">{s.labelHint}</span>
        </span>
      </label>

      <div className="grid gap-2" data-subtitles>
        <span className="text-[0.9rem] text-muted">{s.subtitles}</span>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {SUBTITLE_STYLES.map((m) => {
            const on = (value.subtitles ?? "pop") === m;
            return (
              <button
                key={m}
                type="button"
                aria-pressed={on}
                data-subtitle={m}
                onClick={() => onChange({ ...value, subtitles: m })}
                className={`inset-tint grid gap-2 rounded-[16px] p-2 text-left transition ${on ? "ring-1 ring-amber/80" : "opacity-85 hover:opacity-100"}`}
              >
                <span className="grid h-16 place-items-center overflow-hidden rounded-[11px] bg-[linear-gradient(160deg,#3a2a20,#120c09)] px-2 text-center">
                  <SubtitleSample mode={m} />
                </span>
                <span className="px-0.5 text-[0.88rem] font-semibold text-ink">{s.subtitleStyles[m][0]}</span>
                <span className="px-0.5 pb-0.5 text-[0.72rem] leading-snug text-muted">{s.subtitleStyles[m][1]}</span>
              </button>
            );
          })}
        </div>
        <span className="text-[0.78rem] text-muted">{s.subtitlesHint}</span>
      </div>

      <div className="grid gap-4">
        <button type="button" className="btn btn-ghost justify-self-start" aria-expanded={open} onClick={() => setOpen(!open)} data-customize-toggle>
          {s.customize} <Icon name="chevron" size={16} className={`transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
        </button>
        {open && <Customize value={value} onChange={onChange} currentTexts={currentTexts} />}
      </div>

      {projectId && <Preview projectId={projectId} style={value} />}
    </div>
  );
}
