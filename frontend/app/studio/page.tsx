"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { Segmented } from "@/components/Segmented";
import { Rich, useLang } from "@/lib/i18n";
import { ApiError, getAnalysis, getProject, getStatus, isDemo, projectFile, SUBTITLE_STYLES, TAG_LABELS, type Analysis, type Moment, type PreparedClip, type Project } from "@/lib/api";
import { getMusic, VIBES, type Track } from "@/lib/crowd";
import {
  FONT_CSS, FX, GRADE_CSS, MOTIONS, SPEEDS, TEXT_SIZE, TEXT_Y, TRANSITIONS, cutAt, loadDraft, nearestBeat, recompute, saveDraft, studioChat,
  studioCheck, studioPreview, studioRender, studioReset, twoLines, videoEnd, type ChatTurn, type Plan, type PlanCut, type PlanText,
} from "@/lib/studio";

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
const errText = (e: unknown, fallback: string) => (e instanceof ApiError && e.detail ? e.detail : fallback);
const SWAP_KEYS = ["moment", "clip", "src", "tags", "name", "kind", "speed", "motion", "fx", "hype"] as const;

export default function StudioPage() {
  return (
    <Suspense>
      <Studio />
    </Suspense>
  );
}

function Studio() {
  const { t } = useLang();
  const s = t.studio;
  const router = useRouter();
  const id = useSearchParams().get("id") || "";
  const [project, setProject] = useState<Project | null>(null);
  const [a, setA] = useState<Analysis | null>(null);
  const [error, setError] = useState("");
  const [plan, setPlanRaw] = useState<Plan | null>(null);
  const [past, setPast] = useState<Plan[]>([]);
  const [future, setFuture] = useState<Plan[]>([]);
  const [dirty, setDirty] = useState(false);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tab, setTab] = useState(0);
  const [sel, setSel] = useState(0);
  const [selText, setSelText] = useState(0);
  const [preview, setPreview] = useState<{ url: string; start: number } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [render, setRender] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const seekRef = useRef<(t: number) => void>(() => {});

  // încărcare: proiectul, analiza, ciorna din browser (dacă e pe aceeași versiune)
  useEffect(() => {
    if (!id || isDemo(id)) return setError(s.demo);
    Promise.all([getProject(id), getAnalysis(id)])
      .then(([p, an]) => {
        setProject(p);
        setA(an);
        if (!an.edit || !an.preprocess) return setError(s.notReady);
        const draft = loadDraft(id, an.edit.version ?? 0);
        setPlanRaw(recompute((draft ?? an.edit) as Plan));
        setDirty(!!draft);
      })
      .catch((e) => setError(errText(e, s.failed)));
    getMusic().then((m) => setTracks(m.tracks)).catch(() => {});
  }, [id, s.demo, s.notReady, s.failed]);

  // ciorna se salvează la fiecare modificare
  useEffect(() => {
    if (plan && dirty && a?.edit) saveDraft(id, a.edit.version ?? 0, plan);
  }, [plan, dirty, id, a]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty && render === null) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty, render]);

  /** O modificare: intră în istoric (anulează / refă). */
  const change = useCallback(
    (fn: (p: Plan) => Plan, history = true) => {
      setPlanRaw((cur) => {
        if (!cur) return cur;
        if (history) {
          setPast((h) => [...h.slice(-49), cur]);
          setFuture([]);
        }
        return fn(cur);
      });
      setDirty(true);
    },
    [],
  );
  const undo = () => {
    if (!past.length || !plan) return;
    setFuture((f) => [plan, ...f]);
    setPlanRaw(past[past.length - 1]);
    setPast((h) => h.slice(0, -1));
  };
  const redo = () => {
    if (!future.length || !plan) return;
    setPast((h) => [...h, plan]);
    setPlanRaw(future[0]);
    setFuture((f) => f.slice(1));
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key === " ") {
        e.preventDefault();
        setPlaying((x) => !x);
      }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  /** Validarea pe server: beat-urile noi după o schimbare de muzică, granițele lipite de beat. */
  const check = useCallback(
    async (p: Plan) => {
      try {
        const fixed = await studioCheck(id, p);
        setPlanRaw(recompute(fixed));
      } catch (e) {
        setNote(errText(e, s.failed));
      }
    },
    [id, s.failed],
  );

  async function realPreview(at = time) {
    if (!plan) return;
    setPlaying(false);
    setPreviewBusy(true);
    setNote("");
    try {
      const r = await studioPreview(id, plan, Math.max(0, at - 0.5));
      setPreview({ url: `${projectFile(id, r.file)}?v=${r.version}`, start: r.start });
    } catch (e) {
      setNote(errText(e, s.failed));
    } finally {
      setPreviewBusy(false);
    }
  }

  async function startRender(reset = false) {
    if (!plan) return;
    setPlaying(false);
    setNote("");
    try {
      let st = reset ? await studioReset(id) : await studioRender(id, plan);
      setRender(0);
      while (st.status === "queued" || st.status === "processing") {
        await new Promise((r) => setTimeout(r, 1000));
        st = await getStatus(id);
        const part = st.step === "recap" ? 0.45 + 0.55 * st.progress : 0.45 * st.progress;
        setRender(Math.round(part * 100));
      }
      if (st.status === "error") throw new ApiError(500, st.error);
      saveDraft(id, 0, null);
      localStorage.removeItem(`afterglow.studio.${id}`);
      setDirty(false);
      router.push(`/rezultat/?id=${id}&v=${Date.now()}`);
    } catch (e) {
      setRender(null);
      setNote(errText(e, s.failed));
    }
  }

  if (error)
    return (
      <div className="glass mx-auto mt-16 max-w-xl rounded-[28px] p-9 text-center">
        <p className="title text-xl">{error}</p>
        <Link href={id && !isDemo(id) ? `/rezultat/?id=${id}` : "/eveniment/"} className="btn btn-ghost mt-6">
          {id && !isDemo(id) ? s.back : t.nav.start}
        </Link>
      </div>
    );
  if (!plan || !a?.preprocess || !project) return <div className="h-[70vh]" />;

  const prepared = a.preprocess.clips;
  const moments = a.moments?.items ?? [];
  const track = tracks.find((x) => x.id === plan.music?.track);
  const hasAuto = !!(a as Analysis & { edit_auto?: unknown }).edit_auto;

  return (
    <div className="pt-10 pb-6 sm:pt-14">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link href={`/rezultat/?id=${id}`} className="text-sm text-muted hover:text-ink">← {s.back}</Link>
          <p className="kicker mt-5">{s.kicker} · {project.name}</p>
          <h1 className="display mt-3 text-[clamp(2.1rem,4vw,3.2rem)]">
            <Rich text={s.title} />
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-ghost !min-h-11 !px-4" onClick={undo} disabled={!past.length} title={`${s.undo} (⌘Z)`}>
            <Icon name="retry" size={15} className="-scale-x-100" /> {s.undo}
          </button>
          <button type="button" className="btn btn-ghost !min-h-11 !px-4" onClick={redo} disabled={!future.length} title={`${s.redo} (⇧⌘Z)`}>
            {s.redo}
          </button>
          <button type="button" className="btn btn-ghost !min-h-11 !px-4" onClick={() => realPreview()} disabled={previewBusy || render !== null} data-real-preview>
            <Icon name="play" size={14} /> {previewBusy ? s.rendering : s.realPreview}
          </button>
          <button type="button" className="btn btn-primary !min-h-11 !px-5" onClick={() => startRender()} disabled={render !== null || !dirty} title={s.renderHint} data-studio-render>
            {render !== null ? s.renderBusy(render) : s.render} <Icon name="arrow" size={16} className="arrow" />
          </button>
        </div>
      </div>
      <p className={`mt-3 text-sm ${dirty ? "text-amber" : "text-muted"}`} data-dirty={dirty}>
        {dirty ? s.unsaved : s.saved}
        {dirty && (
          <button
            type="button"
            className="ml-3 underline underline-offset-4 hover:text-ink"
            onClick={() => {
              saveDraft(id, 0, null);
              localStorage.removeItem(`afterglow.studio.${id}`);
              setPlanRaw(recompute(a.edit as Plan));
              setPast([]);
              setFuture([]);
              setDirty(false);
            }}
          >
            {s.discard}
          </button>
        )}
        {hasAuto && !dirty && (
          <button type="button" className="ml-3 underline underline-offset-4 hover:text-ink" title={s.resetHint} onClick={() => startRender(true)} disabled={render !== null}>
            {s.reset}
          </button>
        )}
      </p>
      {note && <p className="mt-2 text-sm text-coral" role="alert">{note}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="min-w-0">
          <LivePlayer
            id={id}
            plan={plan}
            prepared={prepared}
            track={track}
            playing={playing}
            setPlaying={setPlaying}
            onTime={setTime}
            seekRef={seekRef}
            eventName={project.name}
            words={tab === 4 ? a.recap?.words ?? [] : null}
            selText={tab === 2 ? selText : -1}
            onTextY={(i, y, done) => change((p) => ({ ...p, texts: p.texts.map((x, k) => (k === i ? { ...x, y } : x)) }), done)}
            onSubY={(y, done) => change((p) => ({ ...p, sub_y: y }), done)}
            onPickText={(i) => {
              setSelText(i);
              setTab(2);
            }}
          />
          <AnimatePresence>
            {preview && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="glass mt-4 rounded-[22px] p-3" data-studio-preview>
                <div className="flex items-center justify-between px-1 pb-2 text-sm">
                  <span>{s.realReady(preview.start)}</span>
                  <button type="button" className="text-muted hover:text-ink" onClick={() => setPreview(null)}>{s.close}</button>
                </div>
                <video src={preview.url} controls autoPlay playsInline className="mx-auto aspect-[9/16] max-h-[420px] rounded-xl bg-black" />
              </motion.div>
            )}
          </AnimatePresence>
          <p className="mt-3 text-[0.78rem] text-muted">{s.liveHint}</p>
        </div>

        <div className="min-w-0">
          <Segmented id="studio-tab" className="glass !p-1.5" options={s.tabs} value={tab} onChange={setTab} />
          <div className="glass mt-4 rounded-[24px] p-5 sm:p-6">
            {tab === 0 && <Chat id={id} plan={plan} onPlan={(p) => change(() => recompute(p))} onPreview={(at) => realPreview(at)} seek={(x) => seekRef.current(x)} />}
            {tab === 1 && (
              <CutPanel
                plan={plan}
                sel={sel}
                moments={moments}
                prepared={prepared}
                id={id}
                time={time}
                change={change}
                setSel={setSel}
                seek={(x) => seekRef.current(x)}
              />
            )}
            {tab === 2 && <TextPanel plan={plan} sel={selText} setSel={setSelText} time={time} change={change} />}
            {tab === 3 && <MusicPanel plan={plan} tracks={tracks} prepared={prepared} change={change} check={check} />}
            {tab === 4 && <SubsPanel plan={plan} change={change} hasRecap={!!a.recap} />}
            {tab === 5 && <StylePanel plan={plan} change={change} />}
          </div>
        </div>
      </div>

      <Timeline
        id={id}
        plan={plan}
        moments={moments}
        time={time}
        sel={tab === 2 ? -1 : sel}
        selText={tab === 2 ? selText : -1}
        seek={(x) => seekRef.current(x)}
        onSelect={(i) => {
          setSel(i);
          if (tab !== 1) setTab(1);
        }}
        onSelectText={(i) => {
          setSelText(i);
          setTab(2);
        }}
        change={change}
      />
    </div>
  );
}

// ---------- previzualizarea live: clipurile pregătite, sincronizate pe muzică ----------

function LivePlayer({
  id, plan, prepared, track, playing, setPlaying, onTime, seekRef, eventName, words, selText, onTextY, onSubY, onPickText,
}: {
  id: string;
  plan: Plan;
  prepared: Record<string, PreparedClip>;
  track?: Track;
  playing: boolean;
  setPlaying: (x: boolean | ((y: boolean) => boolean)) => void;
  onTime: (t: number) => void;
  seekRef: React.MutableRefObject<(t: number) => void>;
  eventName: string;
  words: { text: string; start: number; end: number }[] | null;
  selText: number;
  onTextY: (i: number, y: number, done: boolean) => void;
  onSubY: (y: number, done: boolean) => void;
  onPickText: (i: number) => void;
}) {
  const { t } = useLang();
  const box = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const videos = useRef<Record<string, HTMLVideoElement | null>>({});
  const flash = useRef<HTMLDivElement>(null);
  const black = useRef<HTMLDivElement>(null);
  const tRef = useRef(0);
  const active = useRef("");
  const planRef = useRef(plan);
  planRef.current = plan;
  const [now, setNow] = useState(0);
  const clips = useMemo(() => [...new Set([...plan.cuts.map((c) => c.clip).filter(Boolean), plan.card?.clip].filter(Boolean) as string[])], [plan]);
  const start = plan.audio_start ?? 0;
  const audioSrc = track ? track.url : projectFile(id, prepared[plan.anchor]?.video ?? "");

  /** Arată cadrul de la secunda `tNow`: clipul potrivit, poziționat în el, cu mișcarea și flash-ul aproximate. */
  const show = useCallback(
    (tNow: number, run: boolean) => {
      const p = planRef.current;
      const inCard = !!p.card && tNow >= p.card.at;
      const i = cutAt(p, tNow);
      const c: Partial<PlanCut> = inCard ? { clip: p.card!.clip, src: p.card!.src, at: p.card!.at, speed: 1, duration: p.card!.duration, kind: "shot", motion: "static" } : p.cuts[i];
      const key = inCard ? "card" : `${i}:${c.clip}:${c.src}`;
      const plate = c.kind === "plate" || !c.clip;
      if (black.current) black.current.style.opacity = plate ? "1" : "0";
      const v = c.clip ? videos.current[c.clip] : null;
      const into = tNow - (c.at ?? 0);
      const want = (c.src ?? 0) + into * (c.speed ?? 1);
      if (active.current !== key) {
        for (const [cid, el] of Object.entries(videos.current)) {
          if (!el) continue;
          if (cid !== c.clip) {
            el.style.opacity = "0";
            el.pause();
          }
        }
        if (v) {
          v.style.opacity = "1";
          v.currentTime = want;
          v.playbackRate = c.speed ?? 1;
        }
        active.current = key;
      }
      if (v) {
        if (run) {
          if (v.paused) v.play().catch(() => {});
          if (Math.abs(v.currentTime - want) > 0.3) v.currentTime = want;
        } else {
          v.pause();
          if (Math.abs(v.currentTime - want) > 0.04) v.currentTime = want;
        }
        const k = Math.min(1, into / Math.max(0.1, c.duration ?? 1));
        const z = { push_in: 1 + 0.06 * k, slow_push: 1 + 0.035 * k, punch_in: 1 + 0.13 * Math.exp(-6 * into), pull_out: 1.07 - 0.06 * k }[c.motion as string] ?? 1;
        v.style.transform = `scale(${inCard ? 1.04 : z})`;
        v.style.filter = inCard ? "blur(6px) brightness(0.7)" : `brightness(${1 + (c.gain ?? 0)})`;
      }
      if (flash.current) flash.current.style.opacity = c.transition === "flash" && !inCard ? String(0.5 * Math.exp(-14 * into)) : "0";
    },
    [],
  );

  const seek = useCallback(
    (x: number) => {
      const p = planRef.current;
      tRef.current = Math.max(0, Math.min(p.duration - 0.05, x));
      if (audio.current) audio.current.currentTime = (p.audio_start ?? 0) + tRef.current;
      active.current = "";
      show(tRef.current, false);
      setNow(tRef.current);
      onTime(tRef.current);
    },
    [show, onTime],
  );
  useEffect(() => {
    seekRef.current = seek;
  }, [seek, seekRef]);

  // ceasul e muzica: imaginea o urmează
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    if (!playing) {
      el.pause();
      show(tRef.current, false);
      return;
    }
    if (tRef.current >= plan.duration - 0.1) tRef.current = 0;
    el.currentTime = start + tRef.current;
    el.play().catch(() => setPlaying(false));
    let raf = 0;
    let last = 0;
    const tick = () => {
      const x = el.currentTime - start;
      if (x >= plan.duration - 0.03) {
        setPlaying(false);
        tRef.current = 0;
        seek(0);
        return;
      }
      tRef.current = Math.max(0, x);
      show(tRef.current, true);
      if (performance.now() - last > 66) {
        last = performance.now();
        setNow(tRef.current);
        onTime(tRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.pause();
    };
  }, [playing, start, plan.duration, audioSrc, show, seek, onTime, setPlaying]);

  // o modificare cât e pe pauză: redesenează cadrul curent
  useEffect(() => {
    if (!playing) {
      active.current = "";
      show(tRef.current, false);
    }
  }, [plan, playing, show]);

  const grade = GRADE_CSS[plan.grade] ?? "none";
  const font = FONT_CSS[plan.font] ?? FONT_CSS.bricolage;
  const texts = plan.texts.map((x, i) => ({ x, i })).filter(({ x, i }) => (x.start <= now && now < x.end) || i === selText);
  const inCard = !!plan.card && now >= plan.card.at;
  const label = (plan.style?.ai_label ?? true) !== false;

  // subtitrările recap-ului (grupuri de 3 cuvinte), doar pe fila Subtitrări
  const sub = useMemo(() => {
    if (!words) return null;
    if (!words.length) return "Așa arată subtitrările";
    const i = words.findIndex((w) => w.start <= now && now < w.end + 0.35);
    if (i < 0) return words.slice(0, 3).map((w) => w.text).join(" ");
    const g = Math.floor(i / 3) * 3;
    return words.slice(g, g + 3).map((w) => w.text).join(" ");
  }, [words, now]);

  function drag(e: React.PointerEvent, onY: (y: number, done: boolean) => void) {
    e.preventDefault();
    e.stopPropagation();
    const rect = box.current!.getBoundingClientRect();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const y = (ev: PointerEvent) => Math.max(0.06, Math.min(0.92, (ev.clientY - rect.top) / rect.height));
    let first = true;
    const move = (ev: PointerEvent) => {
      onY(Math.round(y(ev) * 1000) / 1000, false || first);
      first = false;
    };
    const up = (ev: PointerEvent) => {
      onY(Math.round(y(ev) * 1000) / 1000, false);
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  }

  return (
    <div>
      <div ref={box} className="relative mx-auto aspect-[9/16] w-full max-w-[380px] overflow-hidden rounded-[22px] bg-black [container-type:inline-size]" data-live>
        <div className="absolute inset-0" style={{ filter: grade }}>
          {clips.map((cid) => (
            <video
              key={cid}
              ref={(el) => {
                videos.current[cid] = el;
              }}
              src={projectFile(id, prepared[cid]?.video ?? "")}
              muted
              playsInline
              preload="auto"
              className={`absolute inset-0 h-full w-full opacity-0 ${prepared[cid] && prepared[cid].width > prepared[cid].height ? "object-contain" : "object-cover"}`}
              onLoadedData={() => {
                active.current = "";
                show(tRef.current, playing);
              }}
            />
          ))}
          <div ref={black} className="absolute inset-0 bg-black opacity-0" />
          <div ref={flash} className="pointer-events-none absolute inset-0 bg-white opacity-0" />
        </div>

        {!inCard &&
          texts.map(({ x, i }) => {
            const lines = twoLines(x.uppercase ? x.text.toUpperCase() : x.text, x.mode === "caption" || x.mode === "pov" ? 14 : 10);
            const longest = Math.max(...lines.map((l) => l.length), 1);
            const size = Math.max(30, Math.min(TEXT_SIZE[x.size] ?? 80, 610 / (longest * 0.66)));
            const y = x.y ?? TEXT_Y[x.position] ?? 0.23;
            const live = x.start <= now && now < x.end;
            return (
              <div
                key={i}
                onPointerDown={(e) => {
                  onPickText(i);
                  drag(e, (yy, done) => onTextY(i, yy, done));
                }}
                className={`absolute inset-x-[7%] -translate-y-1/2 cursor-ns-resize touch-none text-center leading-[1.05] font-bold text-white select-none [text-shadow:0_2px_10px_rgb(0_0_0/0.6)] ${i === selText ? "outline-dashed outline-2 outline-amber/80" : ""} ${live ? "" : "opacity-40"}`}
                style={{ top: `${y * 100}%`, fontFamily: font, fontSize: `${size / 7.2}cqw` }}
                data-text={i}
              >
                {lines.map((l, k) => (
                  <div key={k}>{l}</div>
                ))}
              </div>
            );
          })}

        {sub !== null && !inCard && (
          <div
            onPointerDown={(e) => drag(e, onSubY)}
            className="absolute inset-x-[6%] -translate-y-1/2 cursor-ns-resize touch-none rounded-lg text-center font-extrabold text-white outline-dashed outline-2 outline-amber/70 select-none [text-shadow:0_0_6px_#000,0_0_3px_#000]"
            style={{ top: `${(plan.sub_y ?? 0.7) * 100}%`, fontFamily: font, fontSize: `${58 / 7.2}cqw` }}
            data-sub
          >
            {sub}
          </div>
        )}

        {inCard && (
          <div className="absolute inset-x-[8%] top-1/2 -translate-y-1/2 text-center text-white">
            <div className="font-bold uppercase leading-none" style={{ fontFamily: font, fontSize: `${70 / 7.2}cqw` }}>{eventName}</div>
            {plan.card?.line && <div className="mt-3 text-amber" style={{ fontFamily: font, fontSize: `${38 / 7.2}cqw` }}>{plan.card.line}</div>}
          </div>
        )}
        {label && <span className="absolute top-[3%] right-[4%] rounded bg-black/60 px-1.5 py-0.5 text-[2.6cqw] font-bold text-white/90">Made with Afterglow AI</span>}

        <button
          type="button"
          onClick={() => setPlaying((x) => !x)}
          className="absolute bottom-3 left-3 grid h-12 w-12 place-items-center rounded-full bg-black/55 text-white backdrop-blur hover:bg-black/75"
          aria-label={playing ? t.studio.pause : t.studio.play}
          data-play
        >
          <Icon name={playing ? "pause" : "play"} size={20} />
        </button>
        <span className="num absolute right-3 bottom-4 rounded-full bg-black/55 px-2.5 py-1 text-xs text-white backdrop-blur">
          {fmt(now)} / {fmt(plan.duration)}
        </span>
      </div>
      <audio ref={audio} src={audioSrc} preload="auto" />
    </div>
  );
}

// ---------- timeline ----------

function Timeline({
  id, plan, moments, time, sel, selText, seek, onSelect, onSelectText, change,
}: {
  id: string;
  plan: Plan;
  moments: Moment[];
  time: number;
  sel: number;
  selText: number;
  seek: (t: number) => void;
  onSelect: (i: number) => void;
  onSelectText: (i: number) => void;
  change: (fn: (p: Plan) => Plan, history?: boolean) => void;
}) {
  const { t } = useLang();
  const s = t.studio;
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [hint, setHint] = useState("");
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const total = plan.duration;
  const inner = Math.max(width, total * 48);
  const k = inner / total;
  const end = videoEnd(plan);
  const frameOf = (c: PlanCut) => moments.find((m) => m.id === c.moment)?.frame;

  function dragEdge(e: React.PointerEvent, i: number) {
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const rect = target.parentElement!.getBoundingClientRect();
    let first = true;
    const at = (ev: PointerEvent) => {
      const prev = plan.cuts[i - 1].at + 0.4;
      const next = (i + 1 < plan.cuts.length ? plan.cuts[i + 1].at : end) - 0.4;
      let x = Math.max(prev, Math.min(next, (ev.clientX - rect.left) / k));
      const b = nearestBeat(plan.beats, x);
      const snap = Math.abs(b - x) < 0.15 && b > prev && b < next;
      if (snap) x = b;
      setHint(`${x.toFixed(2)} s${snap ? ` · ${s.snapped}` : ""}`);
      return Math.round(x * 30) / 30;
    };
    const move = (ev: PointerEvent) => {
      const x = at(ev);
      change((p) => recompute({ ...p, cuts: p.cuts.map((c, j) => (j === i ? { ...c, at: x } : c)) }), first);
      first = false;
    };
    const up = () => {
      setHint("");
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  }

  function dragText(e: React.PointerEvent, i: number) {
    e.preventDefault();
    onSelectText(i);
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const orig = plan.texts[i];
    const len = orig.end - orig.start;
    let first = true;
    const move = (ev: PointerEvent) => {
      const st = Math.max(0, Math.min(end - len, orig.start + (ev.clientX - x0) / k));
      change((p) => ({ ...p, texts: p.texts.map((x, j) => (j === i ? { ...x, start: Math.round(st * 100) / 100, end: Math.round((st + len) * 100) / 100 } : x)) }), first);
      first = false;
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  }

  return (
    <section className="glass mt-6 rounded-[24px] p-4 sm:p-6" data-timeline>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="title text-[1.1rem]">{s.timeline}</h2>
        <p className="text-[0.78rem] text-muted">{hint || s.timelineHint}</p>
      </div>
      <div ref={wrap} className="mt-4 overflow-x-auto pb-2">
        <div className="relative select-none" style={{ width: inner }}>
          {/* rigla: apasă ca să sari acolo */}
          <div
            className="relative h-6 cursor-pointer border-b border-white/10"
            onPointerDown={(e) => seek((e.clientX - e.currentTarget.getBoundingClientRect().left) / k)}
          >
            {Array.from({ length: Math.floor(total) + 1 }, (_, i) => (
              <span key={i} className="num absolute top-0 text-[0.62rem] text-muted" style={{ left: i * k }}>
                {i % 2 === 0 ? `${i}s` : ""}
                <span className="absolute top-4 left-0 h-2 w-px bg-white/20" />
              </span>
            ))}
            {plan.beats.map((b, i) => (
              <span key={`b${i}`} className="absolute bottom-0 h-1.5 w-px bg-amber/40" style={{ left: b * k }} />
            ))}
          </div>
          {/* cadrele */}
          <div className="relative mt-2 h-20">
            {plan.cuts.map((c, i) => {
              const img = frameOf(c);
              return (
                <button
                  key={`${i}-${c.at}`}
                  type="button"
                  onClick={() => {
                    onSelect(i);
                    seek(c.at + Math.min(0.3, c.duration / 2));
                  }}
                  className={`absolute top-0 h-full overflow-hidden rounded-lg border bg-black/60 bg-cover bg-center text-left transition-[outline] ${i === sel ? "z-10 border-amber outline outline-2 outline-amber" : "border-white/15 hover:border-white/40"}`}
                  style={{ left: c.at * k + 1, width: Math.max(4, c.duration * k - 2), backgroundImage: img ? `url(${projectFile(id, img)})` : undefined }}
                  data-cut={i}
                >
                  <span className="num absolute top-1 left-1 rounded bg-black/60 px-1 text-[0.62rem]">{i + 1}</span>
                  {c.speed !== 1 && <span className="num absolute right-1 bottom-1 rounded bg-black/60 px-1 text-[0.6rem] text-amber">{c.speed}×</span>}
                  {c.kind === "plate" && <span className="absolute inset-0 grid place-items-center text-[0.6rem] text-muted">■</span>}
                </button>
              );
            })}
            {plan.cuts.slice(1).map((c, j) => (
              <span
                key={`e${j}`}
                onPointerDown={(e) => dragEdge(e, j + 1)}
                className="absolute top-0 z-20 h-full w-3 -translate-x-1/2 cursor-col-resize touch-none"
                style={{ left: c.at * k }}
                title={s.timelineHint}
                data-edge={j + 1}
              >
                <span className="absolute inset-y-2 left-1/2 w-1 -translate-x-1/2 rounded-full bg-white/80 shadow" />
              </span>
            ))}
            {plan.card && (
              <div className="absolute top-0 grid h-full place-items-center rounded-lg border border-dashed border-white/20 text-[0.65rem] text-muted" style={{ left: plan.card.at * k + 1, width: plan.card.duration * k - 2 }}>
                {s.end}
              </div>
            )}
          </div>
          {/* textele */}
          <div className="relative mt-2 h-8">
            {plan.texts.map((x, i) => (
              <div
                key={i}
                onPointerDown={(e) => dragText(e, i)}
                className={`absolute top-0 flex h-full cursor-grab touch-none items-center truncate rounded-md px-2 text-[0.7rem] active:cursor-grabbing ${i === selText ? "bg-amber text-black" : "bg-amber/25 text-ink hover:bg-amber/40"}`}
                style={{ left: x.start * k, width: Math.max(18, (x.end - x.start) * k) }}
                title={x.text}
              >
                {x.text}
              </div>
            ))}
          </div>
          <div className="pointer-events-none absolute top-0 bottom-0 z-30 w-0.5 bg-coral" style={{ left: time * k }} />
        </div>
      </div>
    </section>
  );
}

// ---------- panouri ----------

type Change = (fn: (p: Plan) => Plan, history?: boolean) => void;

function Chat({ id, plan, onPlan, onPreview, seek }: { id: string; plan: Plan; onPlan: (p: Plan) => void; onPreview: (at: number) => void; seek: (t: number) => void }) {
  const { t } = useLang();
  const s = t.studio;
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);

  async function send(text: string) {
    const m = text.trim();
    if (!m || busy) return;
    setMsg("");
    const history = [...turns, { role: "user" as const, text: m }];
    setTurns(history);
    setBusy(true);
    try {
      const r = await studioChat(id, m, plan, turns);
      if (r.done.length) {
        onPlan(r.plan);
        seek(r.focus);
        onPreview(r.focus);
      }
      setTurns([...history, { role: "ai", text: r.reply, done: r.done }]);
    } catch (e) {
      setTurns([...history, { role: "ai", text: errText(e, s.failed), error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-[440px] flex-col" data-chat>
      <div ref={list} className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        <Bubble ai text={s.chatHello} />
        {turns.map((x, i) => (
          <Bubble key={i} ai={x.role === "ai"} text={x.text} done={x.done} error={x.error} />
        ))}
        {busy && <Bubble ai text={s.thinking} pending />}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {s.suggestions.map((x) => (
          <button key={x} type="button" disabled={busy} onClick={() => send(x)} className="chip hover:text-ink">
            {x}
          </button>
        ))}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(msg);
        }}
      >
        <input className="field min-w-0 flex-1" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={s.chatPh} maxLength={600} data-chat-input />
        <button className="btn btn-primary !min-h-12 !px-5" disabled={busy || !msg.trim()}>
          {s.send}
        </button>
      </form>
      <p className="mt-2 text-[0.72rem] text-muted">{t.ai.generated} · Gemini</p>
    </div>
  );

  function Bubble({ ai, text, done, error, pending }: { ai?: boolean; text: string; done?: string[]; error?: boolean; pending?: boolean }) {
    return (
      <div className={`flex ${ai ? "justify-start" : "justify-end"}`}>
        <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[0.92rem] ${ai ? "inset-tint" : "bg-amber/90 text-black"} ${error ? "text-coral" : ""} ${pending ? "animate-pulse text-muted" : ""}`}>
          {text}
          {done && done.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-[0.78rem] text-muted">
              {done.map((d) => (
                <li key={d}>✓ {d}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }
}

function CutPanel({
  plan, sel, moments, prepared, id, time, change, setSel, seek,
}: {
  plan: Plan;
  sel: number;
  moments: Moment[];
  prepared: Record<string, PreparedClip>;
  id: string;
  time: number;
  change: Change;
  setSel: (i: number) => void;
  seek: (t: number) => void;
}) {
  const { t, lang } = useLang();
  const s = t.studio;
  const c = plan.cuts[sel];
  if (!c) return <p className="text-sm text-muted">{s.cutNone}</p>;
  const used = new Set(plan.cuts.map((x) => x.moment));
  const clipLen = c.clip ? prepared[c.clip]?.duration ?? 0 : 0;
  const maxSrc = Math.max(0, clipLen - c.duration * c.speed - 0.05);
  const set = (patch: Partial<PlanCut>, history = true) => change((p) => ({ ...p, cuts: p.cuts.map((x, j) => (j === sel ? { ...x, ...patch } : x)) }), history);
  const swap = (j: number) => {
    if (j < 0 || j >= plan.cuts.length) return;
    change((p) => {
      const cuts = p.cuts.map((x) => ({ ...x }));
      const a = Object.fromEntries(SWAP_KEYS.map((key) => [key, cuts[sel][key]]));
      const b = Object.fromEntries(SWAP_KEYS.map((key) => [key, cuts[j][key]]));
      Object.assign(cuts[sel], b);
      Object.assign(cuts[j], a);
      return { ...p, cuts };
    });
    setSel(j);
  };

  return (
    <div className="grid gap-5" data-cut-panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="title text-[1.05rem]">
          {s.cut(sel + 1)} <span className="num ml-1 text-sm font-normal text-muted">{c.at.toFixed(2)}–{(c.at + c.duration).toFixed(2)} s</span>
        </h3>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="chip hover:text-ink" disabled={sel === 0} onClick={() => swap(sel - 1)}>← {s.moveLeft}</button>
          <button type="button" className="chip hover:text-ink" disabled={sel === plan.cuts.length - 1} onClick={() => swap(sel + 1)}>{s.moveRight} →</button>
          <button
            type="button"
            className="chip hover:text-ink"
            disabled={!(time > c.at + 0.4 && time < c.at + c.duration - 0.4)}
            onClick={() =>
              change((p) => {
                const cuts = [...p.cuts];
                cuts.splice(sel + 1, 0, { ...c, at: Math.round(time * 30) / 30, src: c.src + (time - c.at) * c.speed, transition: "cut" });
                return recompute({ ...p, cuts });
              })
            }
            data-split
          >
            {s.split}
          </button>
          <button
            type="button"
            className="chip hover:text-coral"
            disabled={plan.cuts.length < 2}
            onClick={() => {
              change((p) => recompute({ ...p, cuts: p.cuts.filter((_, j) => j !== sel) }));
              setSel(Math.max(0, sel - 1));
            }}
          >
            {s.remove}
          </button>
        </div>
      </div>

      <div>
        <p className="text-sm text-muted">{s.replace}</p>
        <div className="mt-2 grid max-h-[220px] grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4 xl:grid-cols-5">
          {moments.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                set({ moment: m.id, clip: m.clip, src: Math.max(0, Math.min(m.start, (prepared[m.clip]?.duration ?? 0) - c.duration * c.speed - 0.05)), tags: m.tags, name: m.name, kind: "shot", hype: m.hype });
                seek(c.at + 0.2);
              }}
              className={`relative aspect-[3/4] overflow-hidden rounded-lg border bg-black/50 ${m.id === c.moment ? "border-amber outline outline-2 outline-amber" : "border-white/10 hover:border-white/40"}`}
              title={m.reason}
              data-moment={m.id}
            >
              <img src={projectFile(id, m.frame)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-1.5 pt-4 pb-1 text-left text-[0.62rem] leading-tight">
                {m.tags.slice(0, 2).map((x) => TAG_LABELS[x]?.[lang] ?? x).join(" · ") || m.name}
                <span className="num block text-muted">{m.hype.toFixed(1)}{used.has(m.id) && m.id !== c.moment ? ` · ${s.used}` : ""}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {c.kind !== "plate" && (
        <>
          <label className="grid gap-1.5">
            <span className="flex justify-between text-sm text-muted">
              {s.source} <span className="num">{c.src.toFixed(1)} / {clipLen.toFixed(1)} s</span>
            </span>
            <input
              type="range"
              min={0}
              max={maxSrc}
              step={0.05}
              value={Math.min(c.src, maxSrc)}
              onPointerDown={() => set({}, true)}
              onChange={(e) => {
                set({ src: Number(e.target.value) }, false);
                seek(c.at + 0.05);
              }}
              className="accent-amber"
            />
            <span className="text-[0.75rem] text-muted">{s.sourceHint}</span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <span className="text-sm text-muted">{s.speed}</span>
              <Segmented id="cut-speed" options={SPEEDS.map((x) => `${x}×`)} value={SPEEDS.indexOf(c.speed as (typeof SPEEDS)[number])} onChange={(i) => set({ speed: SPEEDS[i] })} />
            </div>
            <label className="grid gap-1.5">
              <span className="text-sm text-muted">{s.motion}</span>
              <select className="field" value={c.motion} onChange={(e) => set({ motion: e.target.value })}>
                {MOTIONS.map((m) => (
                  <option key={m} value={m}>{s.motions[m]}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5">
              <span className="text-sm text-muted">{s.transition}</span>
              <select className="field" value={sel === 0 ? "cut" : TRANSITIONS.includes(c.transition as never) ? c.transition : "cut"} disabled={sel === 0} onChange={(e) => set({ transition: e.target.value, flash: e.target.value === "flash" })}>
                {TRANSITIONS.map((m) => (
                  <option key={m} value={m}>{s.transitions[m]}</option>
                ))}
              </select>
            </label>
            <div className="grid gap-1.5">
              <span className="text-sm text-muted">{s.fx}</span>
              <div className="flex flex-wrap gap-1.5">
                {FX.map((f) => {
                  const on = c.fx.includes(f);
                  return (
                    <button key={f} type="button" className={`chip ${on ? "chip-hot" : "hover:text-ink"}`} onClick={() => set({ fx: on ? c.fx.filter((x) => x !== f) : [...c.fx, f].slice(-2) })}>
                      {s.fxNames[f]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function TextPanel({ plan, sel, setSel, time, change }: { plan: Plan; sel: number; setSel: (i: number) => void; time: number; change: Change }) {
  const { t } = useLang();
  const s = t.studio;
  const end = videoEnd(plan);
  const set = (i: number, patch: Partial<PlanText>, history = true) => change((p) => ({ ...p, texts: p.texts.map((x, j) => (j === i ? { ...x, ...patch } : x)) }), history);
  return (
    <div className="grid gap-4" data-text-panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="title text-[1.05rem]">{s.texts}</h3>
        <button
          type="button"
          className="btn btn-ghost !min-h-10 !px-4 text-sm"
          disabled={plan.texts.length >= 6}
          onClick={() => {
            const start = Math.min(Math.max(0, time), end - 1);
            change((p) => ({
              ...p,
              texts: [...p.texts, { text: "Text nou", start: Math.round(start * 100) / 100, end: Math.round(Math.min(end, start + 2.2) * 100) / 100, position: "center", y: 0.46, animation: "fade", size: "l", accent: "", uppercase: false, mode: "title" }],
            }));
            setSel(plan.texts.length);
          }}
          data-add-text
        >
          + {s.addText}
        </button>
      </div>
      {plan.texts.length === 0 && <p className="text-sm text-muted">{s.noTexts}</p>}
      {plan.texts.map((x, i) => (
        <div key={i} className={`inset-tint grid gap-3 rounded-2xl p-4 ${i === sel ? "ring-1 ring-amber/60" : ""}`} onFocusCapture={() => setSel(i)} onClick={() => setSel(i)}>
          <input className="field" value={x.text} maxLength={80} placeholder={s.textPh} onFocus={() => set(i, {}, true)} onChange={(e) => set(i, { text: e.target.value }, false)} data-text-input={i} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="grid gap-1 text-[0.78rem] text-muted">
              {s.from}
              <input type="number" className="field !min-h-10" step={0.1} min={0} max={end} value={x.start} onChange={(e) => set(i, { start: Number(e.target.value), end: Math.max(Number(e.target.value) + 0.3, x.end) })} />
            </label>
            <label className="grid gap-1 text-[0.78rem] text-muted">
              {s.to}
              <input type="number" className="field !min-h-10" step={0.1} min={0} max={end} value={x.end} onChange={(e) => set(i, { end: Number(e.target.value) })} />
            </label>
            <div className="col-span-2 grid gap-1 text-[0.78rem] text-muted">
              {s.size}
              <Segmented id={`text-size-${i}`} options={s.sizes} value={["s", "m", "l", "xl"].indexOf(x.size)} onChange={(k) => set(i, { size: ["s", "m", "l", "xl"][k] })} />
            </div>
          </div>
          <label className="grid gap-1 text-[0.78rem] text-muted">
            {s.y}
            <input type="range" min={0.06} max={0.92} step={0.01} value={x.y ?? TEXT_Y[x.position] ?? 0.23} onPointerDown={() => set(i, {}, true)} onChange={(e) => set(i, { y: Number(e.target.value) }, false)} className="accent-amber" />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={!!x.uppercase} onChange={(e) => set(i, { uppercase: e.target.checked })} className="accent-amber" /> ABC
            </label>
            <button type="button" className="text-sm text-muted hover:text-coral" onClick={() => change((p) => ({ ...p, texts: p.texts.filter((_, j) => j !== i) }))}>
              {s.deleteText}
            </button>
          </div>
        </div>
      ))}
      {plan.card && (
        <label className="grid gap-1.5">
          <span className="text-sm text-muted">{s.endLine}</span>
          <input className="field" maxLength={60} value={plan.card.line ?? ""} onFocus={() => change((p) => p, true)} onChange={(e) => change((p) => ({ ...p, card: p.card ? { ...p.card, line: e.target.value } : p.card }), false)} />
        </label>
      )}
    </div>
  );
}

function MusicPanel({ plan, tracks, prepared, change, check }: { plan: Plan; tracks: Track[]; prepared: Record<string, PreparedClip>; change: Change; check: (p: Plan) => Promise<void> }) {
  const { t } = useLang();
  const s = t.studio;
  const c = t.crowd;
  const [vibe, setVibe] = useState(0);
  const [playing, setPlaying] = useState("");
  const player = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => player.current?.pause(), []);
  const current = plan.music?.track || "";
  const track = tracks.find((x) => x.id === current);
  const total = track ? track.duration : prepared[plan.anchor]?.duration ?? 0;
  const limit = Math.max(0, total - plan.duration - 0.05);

  function listen(tr: Track) {
    player.current?.pause();
    if (playing === tr.id) return setPlaying("");
    player.current = new Audio(tr.url);
    player.current.volume = 0.6;
    player.current.currentTime = Math.min(30, tr.duration / 3);
    player.current.play().catch(() => {});
    setPlaying(tr.id);
  }
  function use(trackId: string) {
    player.current?.pause();
    setPlaying("");
    let next: Plan | null = null;
    change((p) => (next = { ...p, music: trackId ? { track: trackId } : {}, audio_start: null }));
    setTimeout(() => next && check(next), 0);
  }

  return (
    <div className="grid gap-5" data-music-panel>
      <div className="grid gap-2">
        <span className="flex justify-between text-sm text-muted">
          {s.start} <span className="num">{(plan.audio_start ?? 0).toFixed(1)} s</span>
        </span>
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={limit}
            step={0.1}
            value={Math.min(plan.audio_start ?? 0, limit)}
            onPointerDown={() => change((p) => p, true)}
            onChange={(e) => change((p) => ({ ...p, audio_start: Number(e.target.value) }), false)}
            onPointerUp={() => check(plan)}
            onKeyUp={() => check(plan)}
            className="min-w-0 flex-1 accent-amber"
            data-music-start
          />
          <button type="button" className="chip hover:text-ink" onClick={() => use(current)}>{s.bestPart}</button>
        </div>
        <span className="text-[0.75rem] text-muted">{s.musicHint}</span>
      </div>

      <button
        type="button"
        onClick={() => use("")}
        className={`inset-tint flex items-center justify-between rounded-2xl px-4 py-3 text-left ${!current ? "ring-1 ring-amber/70" : "hover:bg-white/[0.04]"}`}
      >
        <span>
          <span className="block font-medium">{s.original}</span>
          <span className="text-[0.78rem] text-muted">{s.originalHint}</span>
        </span>
        <span className="text-sm text-amber">{!current ? s.inUse : s.use}</span>
      </button>

      <div>
        <p className="text-sm text-muted">{s.library}</p>
        <Segmented id="music-vibe" className="mt-2" options={VIBES.map((v) => c.vibes[v].split(" /")[0])} value={vibe} onChange={setVibe} />
        <ul className="mt-3 grid max-h-[260px] gap-1.5 overflow-y-auto pr-1">
          {tracks.filter((x) => x.vibe === VIBES[vibe]).map((x) => (
            <li key={x.id} className={`inset-tint flex items-center gap-3 rounded-xl px-3 py-2 ${x.id === current ? "ring-1 ring-amber/70" : ""}`}>
              <button type="button" onClick={() => listen(x)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label={s.listen}>
                <Icon name={playing === x.id ? "pause" : "play"} size={14} />
              </button>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.9rem]">{x.title}</span>
                <span className="num text-[0.72rem] text-muted">{x.artist} · {Math.round(x.bpm)} BPM</span>
              </span>
              <button type="button" onClick={() => use(x.id)} className={`chip ${x.id === current ? "chip-hot" : "hover:text-ink"}`} data-use-track={x.id}>
                {x.id === current ? s.inUse : s.use}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[0.72rem] text-muted">{c.musicHint}</p>
      </div>
    </div>
  );
}

function SubsPanel({ plan, change, hasRecap }: { plan: Plan; change: Change; hasRecap: boolean }) {
  const { t } = useLang();
  const s = t.studio;
  const style = (plan.style?.subtitles as string) || "pop";
  return (
    <div className="grid gap-5" data-subs-panel>
      <div>
        <h3 className="title text-[1.05rem]">{s.subtitles}</h3>
        <p className="mt-1 text-sm text-muted">{hasRecap ? s.subtitlesHint : s.noRecap}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {SUBTITLE_STYLES.map((x) => (
          <button
            key={x}
            type="button"
            onClick={() => change((p) => ({ ...p, style: { ...p.style, subtitles: x } }))}
            className={`inset-tint rounded-2xl px-3 py-3 text-left ${style === x ? "ring-1 ring-amber/70" : "hover:bg-white/[0.04]"}`}
          >
            <span className="block font-medium">{t.style.subtitleStyles[x][0]}</span>
            <span className="text-[0.72rem] text-muted">{t.style.subtitleStyles[x][1]}</span>
          </button>
        ))}
      </div>
      <label className="grid gap-1.5">
        <span className="flex justify-between text-sm text-muted">
          {s.subY} <span className="num">{Math.round((plan.sub_y ?? 0.7) * 100)}%</span>
        </span>
        <input type="range" min={0.1} max={0.92} step={0.01} value={plan.sub_y ?? 0.7} onPointerDown={() => change((p) => p, true)} onChange={(e) => change((p) => ({ ...p, sub_y: Number(e.target.value) }), false)} className="accent-amber" data-sub-y />
      </label>
    </div>
  );
}

function StylePanel({ plan, change }: { plan: Plan; change: Change }) {
  const { t } = useLang();
  const s = t.studio;
  return (
    <div className="grid gap-5" data-style-panel>
      <div>
        <p className="text-sm text-muted">{s.look}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {Object.keys(GRADE_CSS).map((g) => (
            <button key={g} type="button" className={`chip !py-2 ${plan.grade === g ? "chip-hot" : "hover:text-ink"}`} onClick={() => change((p) => ({ ...p, grade: g }))}>
              {t.style.grades[g] ?? g}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="text-sm text-muted">{s.font}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {Object.keys(FONT_CSS).map((f) => (
            <button key={f} type="button" className={`chip !py-2 ${plan.font === f ? "chip-hot" : "hover:text-ink"}`} style={{ fontFamily: FONT_CSS[f] }} onClick={() => change((p) => ({ ...p, font: f }))}>
              {t.style.fonts[f] ?? f}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="accent-amber" checked={(plan.style?.ai_label ?? true) !== false} onChange={(e) => change((p) => ({ ...p, style: { ...p.style, ai_label: e.target.checked } }))} />
        {s.label}
      </label>
    </div>
  );
}
