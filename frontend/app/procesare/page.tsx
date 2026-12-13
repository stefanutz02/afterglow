"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { PageHead } from "@/components/PageHead";
import { useLang } from "@/lib/i18n";
import { useEvent } from "@/lib/event";
import { useProjectLoad } from "@/lib/useProject";
import { getAnalysis, getStatus, isDemo, projectFile, startProcessing, TAG_LABELS, type Analysis, type Status } from "@/lib/api";
import { BPM, CANDIDATES, DURATION, energy, moments } from "@/lib/demo";
import { EnergyCurve } from "@/components/EnergyCurve";

// Pașii pe care serverul îi face deja (status.steps) arată progresul real; restul, și proiectul demo, sunt simulați.
// Pragurile (0–1) la care se termină fiecare pas; pasul 3 („caut momentele”) desenează curba.
const STEP_ENDS = [0.08, 0.3, 0.7, 0.82, 0.93, 1];
const SIM_SECONDS = 14;
// pasul de pe server → pasul afișat (0–5); mai mulți pași de server pot intra în același pas afișat
const UI_STEP: Record<string, number> = { context: 0, preprocess: 0, audio: 1, vision: 2, moments: 2, edit: 3, reel: 3, recap: 4, texts: 5 };
const REAL_SECONDS = 171; // estimarea fixă, doar dacă serverul nu trimite `eta_s`
// F12: în modul demo, pașii serverului sunt simulați pe datele reale ale proiectului Hackstage (secunde pe pas)
const DEMO_STEPS = ["preprocess", "audio", "vision", "moments", "edit", "reel", "recap", "texts"];
const DEMO_STEP_S = 2.2;

/** Sortate după scor, dar întâi cel mai bun moment din fiecare clip: previzualizarea arată varietate. */
function bestPerClipFirst<T extends { clip: string; hype: number }>(items: T[]): T[] {
  const sorted = [...items].sort((a, b) => b.hype - a.hype);
  const seen = new Set<string>();
  const firsts = sorted.filter((m) => !seen.has(m.clip) && seen.add(m.clip));
  return [...firsts, ...sorted.filter((m) => !firsts.includes(m))];
}

export default function ProcessingPage() {
  const { t, lang } = useLang();
  const { clips } = useEvent();
  const [project, loaded] = useProjectLoad();
  const demo = !!project && isDemo(project.id);
  const real = !!project?.clips.length;
  const [status, setStatus] = useState<Status | null>(null);
  const [sim, setSim] = useState(0); // 0–1 din partea simulată
  const [retry, setRetry] = useState(0);
  const [offline, setOffline] = useState(false);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);

  // Polling la 1 s cât timp serverul lucrează; un proiect urcat dar nepornit e pornit de aici.
  // O cerere picată (Wi-Fi-ul sălii, restart de server) nu oprește urmărirea: reîncercăm ~1 minut.
  useEffect(() => {
    if (!real || !demo) return;
    // demo: aceeași interfață ca la o procesare reală, cu un status care avansează singur
    const t0 = Date.now();
    const id = setInterval(() => {
      const x = (Date.now() - t0) / 1000 / DEMO_STEP_S;
      const i = Math.min(DEMO_STEPS.length - 1, Math.floor(x));
      const finished = x >= DEMO_STEPS.length;
      const n = project?.clips.length ?? 0;
      setStatus({
        status: finished ? "done" : "processing", step: DEMO_STEPS[i], steps: DEMO_STEPS, progress: finished ? 1 : x - i,
        message: i === 0 ? `${Math.ceil((x - i) * n)}/${n}` : i === 6 ? ["script", "voce", "mix", "subtitrări", "randare"][Math.floor((x - i) * 5)] : "", error: "",
        elapsed_s: x * DEMO_STEP_S, queue: 0, eta_s: Math.max(0, (DEMO_STEPS.length - x) * DEMO_STEP_S),
      });
      if (finished) clearInterval(id);
    }, 200);
    return () => clearInterval(id);
  }, [real, demo]);

  useEffect(() => {
    if (!real || demo) return;
    let stop = false;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      let failures = 0;
      let s: Status | null = null;
      while (!stop) {
        try {
          s = await getStatus(project.id);
          // pornim doar ce nu rulează deja: „Încearcă din nou” nu repornește o procesare în curs
          if (s.status === "uploaded" || (retry && s.status === "error")) s = await startProcessing(project.id);
          failures = 0;
          setOffline(false);
          setStatus(s);
          if (s.status !== "queued" && s.status !== "processing") break;
        } catch {
          failures += 1;
          setOffline(true);
          if (failures >= 30) {
            setStatus((p) => ({ status: "error", step: p?.step ?? "", steps: p?.steps ?? [], progress: 0, message: "", error: t.processing.lost, elapsed_s: 0, queue: 0 }));
            break;
          }
        }
        await wait(failures ? 2000 : 1000);
      }
    })();
    return () => {
      stop = true;
    };
  }, [real, retry]);

  // Când analiza audio (F4) e gata, curba și BPM-ul vin din clipurile reale.
  const audioDone = !!status && (status.status === "done" || (status.steps.indexOf(status.step) > status.steps.indexOf("audio") && status.steps.includes("audio")));
  const finished = status?.status === "done";
  const [full, setFull] = useState<Analysis | null>(null);
  useEffect(() => {
    if (real && demo) getAnalysis(project.id).then(setFull).catch(() => {});
    else if (real && audioDone) getAnalysis(project.id).then(setAnalysis).catch(() => {});
  }, [real, demo, audioDone, finished]);
  // demo: rezultatele apar pe rând, abia după ce pasul lor s-a „terminat”
  const demoStep = status ? (status.status === "done" ? 99 : DEMO_STEPS.indexOf(status.step)) : -1;
  useEffect(() => {
    if (!demo || !full) return;
    const after = (k: string) => demoStep > DEMO_STEPS.indexOf(k);
    setAnalysis({
      ...full,
      audio: after("audio") ? full.audio : undefined,
      vision: after("vision") ? full.vision : undefined,
      moments: after("moments") ? full.moments : undefined,
      reel: after("reel") ? full.reel : undefined,
      recap: after("recap") ? full.recap : undefined,
      kit: after("texts") ? full.kit : undefined,
    });
  }, [demo, full, demoStep]);
  const audio = analysis?.audio;
  const curve = audio && audio.timeline.energy.length > 1 ? audio.timeline.energy : energy;
  const drops = audio
    ? Object.entries(audio.clips).flatMap(([cid, c]) => c.drops.map((d) => ({ id: `${cid}-${d.t}`, t: audio.timeline.offsets[cid] + d.t })))
    : null;
  const bpm = audio ? Math.round(audio.bpm) : BPM;
  // F6: momentele alese, cele mai bune primele; până atunci, cadrele văzute de Gemini (F5)
  const vis = analysis?.vision;
  const picked = analysis?.moments?.items;
  const toCard = (id: string, frame: string, score: number, tags: string[]) => ({ id, img: projectFile(project!.id, frame), score, tags: tags.map((k) => ({ ...TAG_LABELS[k], key: k })) });
  const realCards = picked
    ? bestPerClipFirst(picked).map((m) => toCard(m.id, m.frame, m.hype, m.tags))
    : (vis?.frames ?? []).filter((f) => !f.bad).sort((a, b) => b.score - a.score).map((f) => toCard(f.frame, f.frame, f.score, f.tags));
  const markers = picked ? picked.map((m) => ({ id: m.id, t: m.t })) : drops;

  const lastUi = status?.steps.length ? Math.max(...status.steps.map((s) => UI_STEP[s] ?? 0)) : -1;
  const realEnd = real && lastUi >= 0 ? STEP_ENDS[lastUi] : 0;
  const simulating = loaded && (!real || status?.status === "done");
  useEffect(() => {
    if (!simulating) return;
    const id = setInterval(() => setSim((v) => Math.min(1, v + 0.25 / SIM_SECONDS)), 250);
    return () => clearInterval(id);
  }, [simulating]);

  let p = realEnd + sim * (1 - realEnd);
  let remaining = Math.ceil((1 - p) * REAL_SECONDS);
  if (real && status && status.status !== "done") {
    const si = UI_STEP[status.step] ?? 0;
    const from = si ? STEP_ENDS[si - 1] : 0;
    // în pasul afișat, fiecare pas de server are o parte egală
    const group = status.steps.filter((s) => UI_STEP[s] === si);
    const inStep = (Math.max(0, group.indexOf(status.step)) + status.progress) / Math.max(1, group.length);
    p = status.status === "processing" ? from + (STEP_ENDS[si] - from) * inStep : from;
    // estimarea pentru pasul real vine din viteza de până acum; după el, estimarea fixă
    const realP = status.status === "processing" ? p / realEnd : 0;
    const stepLeft = realP > 0.05 ? (status.elapsed_s * (1 - realP)) / realP : (realEnd - p) * REAL_SECONDS;
    // F11: estimarea serverului (din procesările trecute + viteza pasului curent); altfel cea locală
    remaining = Math.ceil(status.eta_s ?? stepLeft + (1 - realEnd) * REAL_SECONDS);
  }
  const failed = real && status?.status === "error";

  const step = STEP_ENDS.findIndex((end) => p < end);
  const done = p >= 1;
  const curveP = Math.min(1, Math.max(0, (p - 0.3) / 0.4));
  const found = moments.filter((m) => m.t / DURATION <= curveP).sort((a, b) => a.t - b.t);
  const cards = real ? realCards.slice(0, 4).reverse() : found.map((m) => ({ id: m.id, img: m.img, score: m.score, tags: m.tags.map((x) => ({ ...x, key: x.en })) }));
  const goodCount = real ? (picked ? picked.length : realCards.filter((c) => c.score >= 7).length) : found.length;
  const clipCount = project?.clips.length || clips.length || 6;

  const reel = analysis?.reel;
  const recap = analysis?.recap;
  const details = [
    status?.status === "queued"
      ? t.processing.queued(status.queue)
      : `${real && status?.step === "preprocess" && status.status !== "done" ? status.message || 0 : clipCount} ${t.event.clips.toLowerCase()} · 720p · 30 fps`,
    audio ? `${audio.beats} beat · ${bpm} BPM · ${audio.drops} drop` : real || p <= 0.08 ? t.processing.steps[1][1] : `412 beat · ${BPM} BPM · 4 drop`,
    vis
      ? `${vis.frames.length} ${t.processing.steps[2][1]} · ${vis.gemini ? "Gemini" : t.processing.localScore}`
      : status?.step === "vision" && status.status === "processing"
        ? `${status.message} · ${t.processing.steps[2][1]}`
        : real
          ? t.processing.steps[2][1]
          : `${Math.round(curveP * CANDIDATES)} / ${CANDIDATES} · ${t.processing.steps[2][1]}`,
    reel
      ? `hype reel ${Math.round(reel.real_duration)} s · ${reel.cuts.length} ${t.result.cuts}${reel.source === "gemini" ? " · editor AI" : ""}`
      : status?.step === "edit" && status.status === "processing"
        ? t.processing.aiEditing
        : status?.step === "reel" && status.status === "processing"
        ? `hype reel · ${Math.round(status.progress * 100)}%`
        : t.processing.steps[3][1],
    recap
      ? `${recap.words.length} ${t.processing.words} · ${recap.tts.provider === "elevenlabs" ? "ElevenLabs" : "edge-tts"} · whisper`
      : status?.step === "recap" && status.status === "processing"
        ? `${t.processing.recapPhase[status.message] ?? status.message} · ${Math.round(status.progress * 100)}%`
        : real
          ? t.processing.steps[4][1].split(" · ")[0]
          : t.processing.steps[4][1],
    analysis?.kit
      ? t.processing.kitDone(analysis.kit.source === "gemini" ? "Gemini" : t.processing.localScore)
      : status?.step === "texts" && status.status === "processing"
        ? t.processing.writing
        : t.processing.steps[5][1],
  ];

  return (
    <div className="pt-12 pb-6 sm:pt-16">
      <PageHead kicker={`${project?.name ?? "HACKSTAGE 2026 · Ziua 1"} · ${clipCount} ${t.event.clips.toLowerCase()}`} title={t.processing.title} step={done ? 3 : 2}>
        <p className="num glass flex h-12 items-center gap-3 rounded-full px-5 text-muted" aria-live="polite">
          {!failed && !done && <span className="h-2 w-2 animate-pulse rounded-full bg-coral shadow-[0_0_10px_var(--color-coral)]" />}
          {failed ? "–" : done ? t.processing.done : t.processing.left(remaining >= 60 ? `${Math.floor(remaining / 60)} min ${remaining % 60} s` : `${remaining} s`)}
        </p>
      </PageHead>

      {offline && !failed && (
        <p role="status" className="mt-6 text-sm text-amber">
          {t.processing.reconnecting}
        </p>
      )}

      {failed && (
        <div role="alert" className="mt-8 flex flex-col gap-4 rounded-[20px] border border-coral/50 bg-coral/10 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-medium text-coral">{t.processing.failed}</p>
            <p className="mt-1 text-sm text-ink/80">{status?.error}</p>
          </div>
          <button onClick={() => setRetry((r) => r + 1)} className="btn btn-ghost shrink-0">
            <Icon name="retry" size={16} /> {t.processing.retry}
          </button>
        </div>
      )}

      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.36fr)_minmax(0,1fr)]">
        <section className="glass rounded-[28px] p-5 sm:p-7">
          <p className="kicker px-3">{t.processing.stepsLabel}</p>
          <ol className="mt-4 space-y-1">
            {t.processing.steps.map(([title, sub], i) => {
              const state = done || i < step ? "done" : i === step ? (failed ? "failed" : "active") : "todo";
              return (
                <li key={title} className="relative flex gap-4 rounded-[18px] px-3 py-4">
                  {state === "active" && (
                    <motion.span layoutId="active-step" className="inset-tint absolute inset-0 rounded-[18px]" transition={{ type: "spring", bounce: 0, visualDuration: 0.45 }} />
                  )}
                  <span className="relative grid h-9 w-9 shrink-0 place-items-center">
                    {state === "done" ? (
                      <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", bounce: 0.35, visualDuration: 0.35 }} className="grid h-9 w-9 place-items-center rounded-full border border-ok/40 bg-ok/10 text-sm text-ok">
                        <Icon name="check" size={16} />
                      </motion.span>
                    ) : state === "failed" ? (
                      <span className="grid h-9 w-9 place-items-center rounded-full border border-coral/50 bg-coral/10 text-sm font-bold text-coral">!</span>
                    ) : state === "active" ? (
                      <span className="spin h-9 w-9 rounded-full border-[3px] border-white/10 border-t-coral border-r-amber" />
                    ) : (
                      <span className="num grid h-9 w-9 place-items-center rounded-full border border-white/10 text-sm text-muted">{i + 1}</span>
                    )}
                  </span>
                  <span className="relative">
                    <span className={`block text-[1.05rem] transition-colors duration-500 ${state === "todo" ? "text-muted" : "text-ink"}`}>{title}</span>
                    <span className="mt-0.5 block text-sm text-muted">{details[i] ?? sub}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        <div className="grid gap-6">
          <section className="glass rounded-[28px] p-6 sm:p-9">
            <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
              <div>
                <p className="kicker">{t.landing.curve}</p>
                <h2 className="title mt-3 text-[1.35rem] sm:text-[1.6rem]">{t.processing.curveTitle}</h2>
              </div>
              <dl className="grid grid-cols-3 gap-8">
                {[
                  [real && !vis ? "–" : String(goodCount), t.processing.found],
                  [cards.length ? Math.max(...cards.map((m) => m.score)).toFixed(1) : "–", t.processing.best],
                  [(real ? !!audio : p > 0.2) && bpm ? String(bpm) : "–", t.processing.bpm],
                ].map(([k, v]) => (
                  <div key={v}>
                    <motion.dt key={k} initial={{ opacity: 0.3, y: -4 }} animate={{ opacity: 1, y: 0 }} className="num text-3xl sm:text-4xl">
                      {k}
                    </motion.dt>
                    <dd className="mt-1 text-sm whitespace-nowrap text-muted">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="mt-8">
              <EnergyCurve data={curve} moments={markers ?? moments} height={260} progress={curveP} axis />
            </div>
          </section>

          <section className="glass rounded-[28px] p-6 sm:p-9">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="title text-[1.35rem]">{t.processing.foundTitle}</h2>
              <p className="text-sm text-muted">{t.processing.scoreHint}</p>
            </div>
            <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
              {cards.slice(-4).map((m) => (
                <motion.li
                  key={m.id}
                  layout
                  initial={{ opacity: 0, scale: 0.92, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ type: "spring", bounce: 0.15, visualDuration: 0.5 }}
                  className="relative aspect-[16/10] overflow-hidden rounded-[18px] border border-white/10"
                >
                  <img src={m.img} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                  <span className="chip num absolute top-3 left-3 !text-[0.8rem]">{m.score.toFixed(1)}</span>
                  <div className="absolute bottom-3 left-3 flex flex-wrap gap-1.5">
                    {m.tags.map((tag) => (
                      <span key={tag.key} className="chip chip-hot">{tag[lang]}</span>
                    ))}
                  </div>
                </motion.li>
              ))}
              {Array.from({ length: Math.max(0, 4 - cards.length) }, (_, i) => (
                <li key={`empty-${i}`} className="grid aspect-[16/10] place-items-center rounded-[18px] border border-dashed border-white/10 text-sm text-muted/70">
                  <motion.span animate={{ opacity: [0.4, 1, 0.4] }} transition={{ duration: 2, repeat: Infinity }}>
                    {t.processing.searching}
                  </motion.span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <AnimatePresence>
        {done && (
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", bounce: 0, visualDuration: 0.5 }} className="mt-10 flex justify-end">
            <Link href={project ? `/rezultat/?id=${project.id}` : "/rezultat/"} className="btn btn-primary !min-h-16 !px-9 text-lg">
              {t.processing.see} <Icon name="arrow" className="arrow" />
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
