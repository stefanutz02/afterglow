"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { PageHead } from "@/components/PageHead";
import { useLang } from "@/lib/i18n";
import { useProject } from "@/lib/useProject";
import { DEFAULT_STYLE, getAnalysis, getStatus, isDemo, makeCover, projectFile, reedit, TAG_LABELS, type Analysis, type EditStyle } from "@/lib/api";
import { exportZip, saveBlob } from "@/lib/exportKit";
import { EditStyleForm } from "@/components/EditStyle";
import { BPM, byScore, CANDIDATES, CUTS, DURATION, energy, fmt, moments, recapLines } from "@/lib/demo";
import { EnergyCurve } from "@/components/EnergyCurve";
import { EventContextCard } from "@/components/EventContext";
import { Segmented } from "@/components/Segmented";
import { Stagger, Item } from "@/components/Stagger";

const avg = moments.reduce((s, m) => s + m.score, 0) / moments.length;
const fmtTime = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);

type Why = { id: string; img: string; why: string; meta: string; score: number; used: boolean; bad: boolean; sub?: string; angle?: string };

export default function ResultPage() {
  const { t, lang } = useLang();
  const project = useProject();
  const [tab, setTab] = useState(0);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);

  const load = (id: string) => getAnalysis(id).then(setAnalysis).catch(() => {});
  useEffect(() => {
    if (project) load(project.id);
  }, [project]);
  const [active, setActive] = useState<string | null>(null);
  const demo = !project || isDemo(project.id);
  const eventName = project?.name ?? "HACKSTAGE 2026 · Ziua 1";

  // reel-ul și recap-ul reale; `?v=` schimbă adresa după „Editează din nou”, ca browserul să nu țină varianta veche
  const a = analysis;
  const v = a?.edit?.version ?? 0;
  const file = (f: string) => `${projectFile(project!.id, f)}?v=${v}`;
  const reel = a?.reel ? { src: file(a.reel.file), poster: file(a.reel.poster), length: a.reel.real_duration } : null;
  const recap = a?.recap ? { src: file(a.recap.file), poster: file(a.recap.poster), length: a.recap.real_duration } : null;
  // F13: coperta reală (9:16 / 4:5); proiectele de dinainte de F13 au doar cadrul din reel
  const [coverKind, setCoverKind] = useState<"story" | "feed">("story");
  const coverSrc = a?.cover?.files ? `${projectFile(project!.id, a.cover.files[coverKind])}?v=${a.cover.version}` : (reel?.poster ?? null);
  const [zipping, setZipping] = useState<number | null>(null);
  const [zipError, setZipError] = useState("");
  async function downloadZip() {
    if (!a || !project) return;
    setZipError("");
    setZipping(0);
    try {
      const { blob, name } = await exportZip(project.id, a, eventName, { generated: t.ai.generated, calTitle: t.kit.calTitle }, (f) => setZipping(Math.round(f * 100)));
      saveBlob(blob, name);
    } catch {
      setZipError(t.result.zipFailed);
    }
    setZipping(null);
  }
  // F17: grupurile de clipuri filmate în același timp
  const clipName = (id: string) => a?.preprocess?.clips[id]?.name ?? id;
  const groups = a?.audio?.sync?.groups ?? [];

  // F10: curba și momentele reale; până se încarcă (sau fără server), datele demo scrise de mână
  const real = !!(a?.audio && a.moments);
  const curve = real && a!.audio!.timeline.energy.length > 1 ? a!.audio!.timeline.energy : energy;
  const items = real ? a!.moments!.items : [];
  const used = new Set((a?.reel?.cuts ?? []).map((c) => c.moment).filter(Boolean));
  const markers = real ? items.filter((m) => used.has(m.id) || !used.size).map((m) => ({ id: m.id, t: m.t })) : moments;
  const keptMoments = items.filter((m) => used.has(m.id));
  const realAvg = keptMoments.length ? keptMoments.reduce((s, m) => s + m.hype, 0) / keptMoments.length : avg;
  const cuts = a?.reel?.cuts.filter((c) => c.kind !== "plate").length ?? CUTS;
  const bpm = a?.audio ? Math.round(a.audio.bpm) : BPM;
  const total = a?.timings ? Math.max(...Object.values(a.timings)) : 171;
  const whys: Why[] = real
    ? [...items]
        .sort((x, y) => Number(used.has(y.id)) - Number(used.has(x.id)) || y.hype - x.hype)
        .map((m) => ({
          id: m.id,
          img: projectFile(project!.id, m.frame),
          why: m.reason,
          meta: [m.name, `${m.start.toFixed(1)}–${m.end.toFixed(1)} s`, ...m.tags.map((k) => TAG_LABELS[k]?.[lang] ?? k), ...(m.drop ? [t.result.drop] : [])].join(" · "),
          sub: `${t.result.sound} ${Math.round(m.audio * 100)}% · ${t.result.image} ${Math.round(m.visual * 100)}%`,
          angle: m.angles?.length
            ? m.angles.every((x) => x.hype === null || x.hype <= m.hype)
              ? `${t.result.angleBest(m.angles.length + 1)} (${m.angles.map((x) => x.name).join(", ")})`
              : t.result.angleAlso(m.angles.map((x) => x.name).join(", "))
            : undefined,
          score: m.hype,
          used: used.has(m.id),
          bad: m.bad,
        }))
    : byScore.map((m) => ({ id: m.id, img: m.img, why: m.why[lang], meta: [m.clip, m.range, ...m.tags.map((x) => x[lang])].join(" · "), score: m.score, used: true, bad: false }));

  return (
    <div className="pt-12 pb-6 sm:pt-16">
      <PageHead kicker={`${eventName} · ${t.result.ready(fmtTime(total))}`} title={t.result.title} step={3}>
        <div className="flex flex-wrap items-center gap-3">
          {a?.reel && (
            <button onClick={downloadZip} disabled={zipping !== null} className="btn btn-ghost !min-h-14" title={t.kit.zipHint} data-zip>
              <Icon name="down" size={16} /> {zipping !== null ? t.result.zipBusy(zipping) : t.result.zip}
            </button>
          )}
          <Link href={project ? `/kit/?id=${project.id}` : "/kit/"} className="btn btn-primary !min-h-14 !px-8 text-[1.05rem]">
            {t.result.kit} <Icon name="arrow" className="arrow" />
          </Link>
        </div>
      </PageHead>

      {project && a?.context && (
        <div className="mt-8">
          <EventContextCard projectId={project.id} context={a.context} about={project.about} onChange={(context) => setAnalysis((x) => (x ? { ...x, context } : x))} />
        </div>
      )}

      <Stagger className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.36fr)_minmax(0,1fr)]">
        <Item>
          <Segmented id="result-tab" className="glass !p-1.5" options={t.result.tabs} value={tab} onChange={setTab} />
          {zipError && (
            <p className="mt-3 text-sm text-coral" role="alert">
              {zipError}
            </p>
          )}
          <Player tab={tab} eventName={eventName} reel={tab === 1 ? recap : reel} cover={coverSrc} coverKind={coverKind} />
          {tab === 2 && a?.reel && project && (
            <CoverPanel projectId={project.id} analysis={a} demo={demo} kind={coverKind} setKind={setCoverKind} eventName={eventName} onDone={() => load(project.id)} />
          )}
        </Item>

        <div className="grid content-start gap-6">
          {project && a?.edit && !demo && (
            <Item className="glass flex flex-col gap-4 rounded-[28px] p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7" data-studio-cta>
              <div>
                <p className="kicker">{t.studio.kicker}</p>
                <p className="title mt-2 text-[1.2rem]">{t.studio.open}</p>
                <p className="mt-1 text-sm text-muted">{t.studio.openHint}</p>
              </div>
              <Link href={`/studio/?id=${project.id}`} className="btn btn-primary !min-h-12 shrink-0 !px-6">
                <Icon name="edit" size={16} /> {t.studio.open}
              </Link>
            </Item>
          )}
          {project && a?.edit && !demo && <RedoPanel projectId={project.id} edit={a.edit} initial={project.edit_style} onDone={() => load(project.id)} maxClip={Math.max(0, ...project.clips.map((c) => c.duration))} />}
          {demo && a?.edit && (
            <Item className="glass rounded-[28px] p-6 sm:p-8">
              <p className="kicker">
                {a.edit.preset_name ?? a.edit.preset} · {t.style.grades[a.edit.grade] ?? a.edit.grade}
              </p>
              <p className="mt-3 max-w-[60ch] leading-relaxed">
                <span className="text-muted">{t.style.concept}: </span>
                {a.edit.concept}
              </p>
              <p className="mt-3 text-[0.82rem] text-muted">{t.result.demoRedo}</p>
            </Item>
          )}
          <Item className="glass rounded-[28px] p-6 sm:p-9">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
              <div>
                <p className="kicker">{t.result.curve(fmt(curve.length - 1))}</p>
                <h2 className="title mt-3 text-[1.35rem] sm:text-[1.6rem]">
                  {real ? t.result.keptReal(keptMoments.length || items.length, a!.moments!.candidates) : t.result.kept(moments.length, CANDIDATES)}
                </h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="chip">{bpm} BPM</span>
                <span className="chip">
                  {cuts} {t.result.cuts}
                </span>
                <span className="chip chip-hot">
                  {t.result.avg} {realAvg.toFixed(1)}
                </span>
              </div>
            </div>
            <div className="mt-8">
              <EnergyCurve data={curve} moments={markers} height={240} labels axis draw delay={0.3} active={active} onActive={setActive} />
            </div>
          </Item>

          {groups.length > 0 && (
            <Item className="glass rounded-[28px] p-6 sm:p-8" data-multicam>
              <p className="kicker">{t.result.multicamTitle}</p>
              {groups.map((g) => {
                const ids = Object.keys(g.offsets).sort((x, y) => g.offsets[x] - g.offsets[y]);
                const start = Math.min(...ids.map((x) => g.offsets[x]));
                return (
                  <div key={g.ref} className="mt-4">
                    <p className="leading-relaxed">{t.result.multicam(ids.length, ids.map(clipName).join(", "))}</p>
                    {/* clipurile pe timeline-ul comun: unde se suprapun e același moment, din alt unghi */}
                    <div className="mt-4 grid gap-1.5">
                      {ids.map((id) => {
                        const d = a?.preprocess?.clips[id]?.duration ?? 0;
                        return (
                          <div key={id} className="grid grid-cols-[7.5rem_1fr] items-center gap-3 text-[0.78rem]">
                            <span className="num truncate text-muted">{clipName(id)}</span>
                            <span className="inset-tint relative h-3 rounded-full">
                              <span
                                className="absolute inset-y-0 rounded-full bg-gradient-to-r from-amber to-coral"
                                style={{ left: `${((g.offsets[id] - start) / g.span) * 100}%`, width: `${(d / g.span) * 100}%` }}
                                title={t.result.offset(fmt(g.offsets[id] - start))}
                              />
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              <p className="mt-4 text-[0.82rem] text-muted">{t.result.multicamHint}</p>
            </Item>
          )}

          <Item className="glass rounded-[28px] p-6 sm:p-9">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="title text-[1.35rem]">{t.result.whyTitle}</h2>
              <p className="text-sm text-muted">
                {t.result.whyHint} · <span className="text-amber/90">{t.ai.generated}</span>
              </p>
            </div>
            <ul className="mt-4">
              {whys.map((m) => (
                <li
                  key={m.id}
                  onMouseEnter={() => setActive(m.id)}
                  onMouseLeave={() => setActive(null)}
                  className={`grid grid-cols-[auto_1fr_auto] items-center gap-4 border-t border-line py-5 transition-colors sm:grid-cols-[2.5rem_9rem_1fr_auto] sm:gap-6 ${active === m.id ? "bg-white/[0.025]" : ""} ${m.used ? "" : "opacity-60"}`}
                >
                  <span className="num hidden text-sm text-amber sm:block">{m.id}</span>
                  <div className="zoom aspect-[16/10] w-24 overflow-hidden rounded-[12px] bg-black sm:w-36">
                    <img src={m.img} alt="" loading="lazy" className="h-full w-full object-cover" />
                  </div>
                  <div className="min-w-0">
                    <p className="leading-snug">{m.why}</p>
                    <p className="num mt-2 truncate text-[0.8rem] text-muted">{m.meta}</p>
                    {(m.sub || m.used || m.bad) && real && (
                      <p className="num mt-1 text-[0.74rem] text-muted">
                        {m.used && <span className="text-ok">{t.result.inReel}</span>}
                        {m.bad && <span className="text-coral">{t.result.avoided}</span>}
                        {m.sub && <span> · {m.sub}</span>}
                      </p>
                    )}
                    {m.angle && <p className="num mt-1 text-[0.74rem] text-amber/90">◎ {m.angle}</p>}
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
function RedoPanel({ projectId, edit, initial, onDone, maxClip }: { projectId: string; edit: NonNullable<Analysis["edit"]>; initial?: EditStyle; onDone: () => void; maxClip?: number }) {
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
            maxClip={maxClip}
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
function Player({ tab, eventName, reel, cover, coverKind = "story" }: { tab: number; eventName: string; reel: { src: string; poster: string; length: number } | null; cover: string | null; coverKind?: "story" | "feed" }) {
  const { t, lang } = useLang();
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const length = reel?.length ?? [18, 38, 0][tab];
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

  if (tab === 2 && cover)
    return (
      <div className={`relative mt-4 w-full overflow-hidden rounded-[30px] border border-white/10 bg-black shadow-[0_40px_100px_-30px_rgb(255_90_54/.3)] lg:max-h-[700px] ${coverKind === "feed" ? "aspect-[4/5]" : "aspect-[9/16]"}`}>
        <img src={cover} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <a href={cover} download={`afterglow-coperta-${coverKind === "feed" ? "4x5" : "9x16"}.jpg`} className="chip absolute right-4 bottom-4 !text-[0.8rem]">
          <Icon name="down" size={14} /> {t.result.downloadCover}
        </a>
      </div>
    );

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

/** F13: coperta. Formatul (story / feed), alt cadru dintre cele mai bune momente și alt titlu; ~1 s pe server. */
function CoverPanel({ projectId, analysis, demo, kind, setKind, eventName, onDone }: {
  projectId: string; analysis: Analysis; demo: boolean; kind: "story" | "feed"; setKind: (k: "story" | "feed") => void; eventName: string; onDone: () => void;
}) {
  const { t } = useLang();
  const c = analysis.cover;
  const items = analysis.moments?.items ?? [];
  const choices = (c?.choices?.length ? c.choices : items.slice(0, 8).map((m) => m.id)).map((id) => items.find((m) => m.id === id)).filter((m) => !!m);
  const [pick, setPick] = useState<string | null>(c && !c.auto ? c.moment : null);
  const [title, setTitle] = useState(c && c.title !== eventName ? c.title : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function redo() {
    setBusy(true);
    setError("");
    try {
      await makeCover(projectId, pick, title.trim() || null);
      onDone();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t.result.coverFailed);
    }
    setBusy(false);
  }

  return (
    <div className="glass mt-4 grid gap-4 rounded-[24px] p-5" data-cover>
      {c?.files && <Segmented id="cover-kind" className="inset-tint !p-1" options={[t.result.coverStory, t.result.coverFeed]} value={kind === "story" ? 0 : 1} onChange={(i) => setKind(i ? "feed" : "story")} />}
      {!c?.files && <p className="text-[0.82rem] text-muted">{t.result.coverMissing}</p>}
      {c?.files && <p className="text-[0.82rem] text-muted">{c.auto ? t.result.coverAuto : c.reason}</p>}
      {!demo && (
        <>
          <div className="grid gap-2">
            <span className="text-[0.82rem] text-muted">{t.result.coverPick}</span>
            <div className="grid grid-cols-4 gap-2">
              {choices.map((m) => {
                const on = (pick ?? c?.moment) === m.id;
                return (
                  <button key={m.id} type="button" aria-pressed={on} onClick={() => setPick(m.id)} className={`aspect-[3/4] overflow-hidden rounded-[10px] bg-black transition ${on ? "ring-2 ring-amber" : "opacity-70 hover:opacity-100"}`}>
                    <img src={projectFile(projectId, m.frame)} alt="" className="h-full w-full object-cover" />
                  </button>
                );
              })}
            </div>
          </div>
          <label className="grid gap-2">
            <span className="text-[0.82rem] text-muted">{t.result.coverTitle}</span>
            <input className="field" value={title} maxLength={60} placeholder={eventName} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <button type="button" className="btn btn-ghost justify-self-start" disabled={busy} onClick={redo}>
            <Icon name="retry" size={16} /> {busy ? t.result.coverBusy : t.result.coverRedo}
          </button>
        </>
      )}
      {error && (
        <p className="text-sm text-coral" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
