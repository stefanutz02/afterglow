"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { PageHead } from "@/components/PageHead";
import { useLang } from "@/lib/i18n";
import { useProject } from "@/lib/useProject";
import { DEFAULT_STYLE, getAnalysis, getStatus, projectFile, reedit, type Analysis, type EditStyle } from "@/lib/api";
import { EditStyleForm } from "@/components/EditStyle";
import { BPM, byScore, CANDIDATES, CUTS, DURATION, energy, fmt, moments, recapLines } from "@/lib/demo";
import { EnergyCurve } from "@/components/EnergyCurve";
import { Segmented } from "@/components/Segmented";
import { Stagger, Item } from "@/components/Stagger";

const LENGTHS = [18, 38, 0]; // durata reel / recap; coperta e o imagine
const avg = moments.reduce((s, m) => s + m.score, 0) / moments.length;

export default function ResultPage() {
  const { t, lang } = useLang();
  const project = useProject();
  const [tab, setTab] = useState(1);
  const [reel, setReel] = useState<{ src: string; poster: string } | null>(null);
  const [recap, setRecap] = useState<{ src: string; poster: string } | null>(null);

  const [edit, setEdit] = useState<Analysis["edit"] | null>(null);

  // reel-ul și recap-ul reale; `?v=` schimbă adresa după „Editează din nou”, ca browserul să nu țină varianta veche
  const load = (id: string) =>
    getAnalysis(id)
      .then((a) => {
        const v = a.edit?.version ?? 0;
        const file = (f: string) => `${projectFile(id, f)}?v=${v}`;
        setEdit(a.edit ?? null);
        if (a.recap) setRecap({ src: file(a.recap.file), poster: file(a.recap.poster) });
        if (!a.reel) return;
        setReel({ src: file(a.reel.file), poster: file(a.reel.poster) });
      })
      .catch(() => {});
  useEffect(() => {
    if (!project) return;
    load(project.id).then(() => setTab(0));
  }, [project]);
  const [active, setActive] = useState<string | null>(null);
  const eventName = project?.name ?? "HACKSTAGE 2026 · Ziua 1";

  return (
    <div className="pt-12 pb-6 sm:pt-16">
      <PageHead kicker={`${eventName} · ${t.result.ready("2 min 51 s")}`} title={t.result.title} step={3}>
        <Link href={project ? `/kit/?id=${project.id}` : "/kit/"} className="btn btn-primary !min-h-14 !px-8 text-[1.05rem]">
          {t.result.kit} <Icon name="arrow" className="arrow" />
        </Link>
      </PageHead>

      <Stagger className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.36fr)_minmax(0,1fr)]">
        <Item>
          <Segmented
            id="result-tab"
            className="glass !p-1.5"
            options={t.result.tabs}
            value={tab}
            onChange={setTab}
          />
          <Player tab={tab} eventName={eventName} reel={tab === 1 ? recap : reel} />
        </Item>

        <div className="grid content-start gap-6">
          {project && edit && <RedoPanel projectId={project.id} edit={edit} initial={project.edit_style} onDone={() => load(project.id)} />}
          <Item className="glass rounded-[28px] p-6 sm:p-9">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
              <div>
                <p className="kicker">{t.result.curve(fmt(DURATION))}</p>
                <h2 className="title mt-3 text-[1.35rem] sm:text-[1.6rem]">{t.result.kept(moments.length, CANDIDATES)}</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="chip">{BPM} BPM</span>
                <span className="chip">
                  {CUTS} {t.result.cuts}
                </span>
                <span className="chip chip-hot">
                  {t.result.avg} {avg.toFixed(1)}
                </span>
              </div>
            </div>
            <div className="mt-8">
              <EnergyCurve data={energy} moments={moments} height={240} labels axis draw delay={0.3} active={active} onActive={setActive} />
            </div>
          </Item>

          <Item className="glass rounded-[28px] p-6 sm:p-9">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="title text-[1.35rem]">{t.result.whyTitle}</h2>
              <p className="text-sm text-muted">
                {t.result.whyHint} · <span className="text-amber/90">{t.ai.generated}</span>
              </p>
            </div>
            <ul className="mt-4">
              {byScore.map((m) => (
                <li
                  key={m.id}
                  onMouseEnter={() => setActive(m.id)}
                  onMouseLeave={() => setActive(null)}
                  className={`grid grid-cols-[auto_1fr_auto] items-center gap-4 border-t border-line py-5 transition-colors sm:grid-cols-[2.5rem_9rem_1fr_auto] sm:gap-6 ${active === m.id ? "bg-white/[0.025]" : ""}`}
                >
                  <span className="num hidden text-sm text-amber sm:block">{m.id}</span>
                  <div className="zoom aspect-[16/10] w-24 overflow-hidden rounded-[12px] sm:w-36">
                    <img src={m.img} alt="" className="h-full w-full object-cover" />
                  </div>
                  <div className="min-w-0">
                    <p className="leading-snug">{m.why[lang]}</p>
                    <p className="num mt-2 truncate text-[0.8rem] text-muted">
                      {m.clip} · {m.range} · {m.tags.map((x) => x[lang]).join(" · ")}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="num text-2xl sm:text-3xl">{m.score.toFixed(1)}</p>
                    <p className="num text-[0.7rem] text-muted">{t.result.score}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Item>
        </div>
      </Stagger>
    </div>
  );
}

/** Ideea editorului AI și „Editează din nou”: alt stil, același material, fără reanaliză. */
function RedoPanel({ projectId, edit, initial, onDone }: { projectId: string; edit: NonNullable<Analysis["edit"]>; initial?: EditStyle; onDone: () => void }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  // stilul salvat (formă nouă: preset + overrides); proiectele vechi pornesc de la „AI alege”
  const saved = edit.style && "preset" in edit.style ? edit.style : initial && "preset" in initial ? initial : DEFAULT_STYLE;
  const [style, setStyle] = useState<EditStyle>({ ...DEFAULT_STYLE, ...saved, overrides: { ...(saved.overrides ?? {}) } });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function redo() {
    setError("");
    setBusy(t.style.redoing);
    try {
      let s = await reedit(projectId, style);
      while (s.status === "queued" || s.status === "processing") {
        setBusy(`${t.style.redoing} ${s.step === "edit" ? "" : s.step === "reel" ? "· reel" : "· recap"} ${Math.round(s.progress * 100)}%`);
        await new Promise((r) => setTimeout(r, 1000));
        s = await getStatus(projectId);
      }
      onDone(); // și la eroare: reel-ul nou poate fi deja gata (eroarea poate fi doar la recap)
      if (s.status === "error") throw new Error(s.error);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t.style.redoFailed);
    }
    setBusy(null);
  }

  return (
    <Item className="glass rounded-[28px] p-6 sm:p-9">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="kicker">
            {edit.preset_name ?? edit.preset ?? ""}
            {edit.choice === "auto" ? ` (${t.style.auto})` : ""} · {t.style.grades[edit.grade] ?? edit.grade} · {t.style.fonts[edit.font] ?? edit.font}
            {edit.source !== "gemini" && ` · ${t.style.algo}`}
          </p>
          <p className="mt-3 max-w-[60ch] text-[1.02rem] leading-relaxed">
            <span className="text-muted">{t.style.concept}: </span>
            {edit.concept}
          </p>
          <p className="mt-2 text-[0.82rem] text-muted">
            {edit.cuts.length} {t.result.cuts} · {edit.texts.length} text · {t.ai.generated}
          </p>
        </div>
        <button type="button" className="btn btn-ghost shrink-0" onClick={() => setOpen(!open)} disabled={!!busy}>
          {t.style.redo} <Icon name="chevron" size={16} className={`transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      {open && (
        <div className="mt-7">
          <EditStyleForm
            value={style}
            onChange={setStyle}
            projectId={projectId}
            currentTexts={{ texts: edit.texts.map((x) => x.text), endLine: edit.card?.line ?? "" }}
          />
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            <button type="button" className="btn btn-primary" onClick={redo} disabled={!!busy}>
              {busy ?? t.style.redo} {!busy && <Icon name="arrow" className="arrow" />}
            </button>
            <span className="text-[0.82rem] text-muted">{t.style.redoHint}</span>
          </div>
        </div>
      )}
      {busy && !open && <p className="mt-4 text-sm text-amber">{busy}</p>}
      {error && (
        <p className="mt-4 text-sm text-coral" role="alert">
          {error}
        </p>
      )}
    </Item>
  );
}

/** Previzualizare: până la randarea reală, trece prin momentele alese pe ritmul reel-ului. */
function Player({ tab, eventName, reel }: { tab: number; eventName: string; reel: { src: string; poster: string } | null }) {
  const { t, lang } = useLang();
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const length = LENGTHS[tab];
  const isCover = tab === 2;

  useEffect(() => {
    setTime(0);
    setPlaying(false);
  }, [tab]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setTime((v) => (v + 0.1 >= length ? 0 : v + 0.1)), 100);
    return () => clearInterval(id);
  }, [playing, length]);

  // reel-ul taie la fiecare 4 beat-uri (128 BPM ≈ 1.9 s), recap-ul mai rar, sub voce
  const shot = isCover ? 0 : Math.floor(time / (tab === 0 ? 1.875 : 3.75)) % byScore.length;
  const lines = recapLines[lang];
  const line = lines[Math.floor(time / (length / lines.length)) % lines.length];

  if (tab < 2 && reel)
    return (
      <div className="relative mt-4 aspect-[9/16] w-full overflow-hidden rounded-[30px] border border-white/10 bg-black shadow-[0_40px_100px_-30px_rgb(255_90_54/.3)] lg:max-h-[700px]">
        <video key={reel.src} src={reel.src} poster={reel.poster} controls playsInline preload="metadata" className="absolute inset-0 h-full w-full object-cover" />
        <a href={`${reel.src}${reel.src.includes("?") ? "&" : "?"}download=1`} className="chip absolute top-4 right-4 !text-[0.8rem]">
          <Icon name="down" size={14} /> {t.result.download}
        </a>
      </div>
    );

  return (
    <div className="relative mt-4 aspect-[9/16] w-full overflow-hidden rounded-[30px] border border-white/10 bg-black shadow-[0_40px_100px_-30px_rgb(255_90_54/.3)] lg:max-h-[700px]">
      <AnimatePresence initial={false}>
        <motion.img
          key={`${tab}-${shot}`}
          src={byScore[shot].img}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          initial={{ opacity: 0, scale: 1.12 }}
          animate={{ opacity: 1, scale: 1.02 }}
          exit={{ opacity: 0 }}
          transition={{ opacity: { duration: tab === 0 ? 0.12 : 0.5 }, scale: { duration: 4, ease: "linear" } }}
        />
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/70" />

      {!isCover && (
        <div className="num absolute inset-x-6 top-5 flex justify-between text-[0.8rem] text-ink/85">
          <span>9:16 · 720p</span>
          <span>
            {fmt(time)} / {fmt(length)}
          </span>
        </div>
      )}

      {isCover ? (
        <div className="absolute inset-x-6 bottom-24">
          <p className="kicker !text-ink/80">Aftermovie</p>
          <p className="display mt-3 text-[2.6rem] leading-[0.95]">{eventName}</p>
        </div>
      ) : (
        tab === 1 && (
          <AnimatePresence mode="wait">
            <motion.p
              key={line.join()}
              className="display absolute inset-x-6 bottom-[26%] text-center text-[clamp(1.6rem,2.6vw,2.2rem)] leading-[1.08] [text-shadow:0_2px_20px_rgb(0_0_0/.6)]"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.3 }}
            >
              {line[0]} <span className="text-amber">{line[1]}</span>
            </motion.p>
          </AnimatePresence>
        )
      )}

      {!isCover && (
        <button
          onClick={() => setPlaying((v) => !v)}
          aria-label={playing ? t.result.pause : t.result.play}
          className={`absolute top-1/2 left-1/2 grid h-20 w-20 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/25 bg-white/10 shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_20px_40px_-10px_rgb(0_0_0/0.5)] backdrop-blur-xl backdrop-saturate-150 transition-all duration-300 hover:scale-105 ${playing ? "opacity-0 hover:opacity-100" : ""}`}
        >
          <Icon name={playing ? "pause" : "play"} size={26} />
        </button>
      )}

      <div className="absolute inset-x-6 bottom-5">
        <span className="chip">
          {t.ai.made}
          {tab === 1 && ` · ${t.ai.voice}`}
        </span>
        {!isCover && (
          <div className="mt-4 h-[3px] overflow-hidden rounded-full bg-white/15">
            <div className="h-full origin-left bg-gradient-to-r from-amber to-coral" style={{ transform: `scaleX(${time / length})` }} />
          </div>
        )}
      </div>
    </div>
  );
}
