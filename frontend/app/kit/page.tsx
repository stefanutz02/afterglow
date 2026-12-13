"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { PageHead } from "@/components/PageHead";
import { Segmented } from "@/components/Segmented";
import { useLang } from "@/lib/i18n";
import { useProject } from "@/lib/useProject";
import { getAnalysis, getStatus, isDemo, LANGUAGES, projectFile, rewriteTexts, TONES, type Analysis, type Kit } from "@/lib/api";
import { calendar as demoCalendar, fmt, posts as demoPosts } from "@/lib/demo";
import { Stagger, Item } from "@/components/Stagger";
import { exportWeek, exportZip, kitText, saveBlob } from "@/lib/exportKit";
import { WeekSetup, WeekView } from "@/components/WeekKit";
import { EventContextCard } from "@/components/EventContext";

type PostView = { id: string; short: string; name: string; title?: string; text: string; tags: string; video: string; limit: number; count: number };
type DayView = { key: string; day: string; n: number; img: string; imgs: string[]; title: string; text: string; asset: string; where: string; time: string; tickets: boolean; link?: string };

const NAMES = { tiktok: ["TT", "TikTok"], reels: ["IG", "Instagram Reels"], shorts: ["YT", "YouTube Shorts"] } as const;

export default function KitPage() {
  const { t, lang } = useLang();
  const project = useProject();
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const demo = !project || isDemo(project.id);
  const eventName = project?.name ?? "HACKSTAGE 2026";
  const language = project ? Math.max(0, LANGUAGES.indexOf(project.language)) : 0;
  const [tone, setTone] = useState(0);
  const [zipping, setZipping] = useState<number | null>(null);

  const load = (id: string) => getAnalysis(id).then(setAnalysis).catch(() => {});
  useEffect(() => {
    if (!project) return;
    setTone(Math.max(0, TONES.indexOf(project.tone)));
    load(project.id);
  }, [project]);

  const kit: Kit | undefined = analysis?.kit;
  const secs = (k: "reel" | "recap") => (analysis?.[k] ? Math.round(analysis[k]!.real_duration) : k === "reel" ? 18 : 38);
  const videoLabel = (v: "reel" | "recap") => (v === "reel" ? `Hype reel ${fmt(secs("reel"))} · ${t.kit.noVoice}` : `Recap ${fmt(secs("recap"))} · ${t.kit.withVoice}`);
  const file = (rel: string | null) => (rel && project ? projectFile(project.id, rel) : "/demo/c1.jpg");

  // textele reale (F9); proiectul demo fără kit și orice proiect fără server cad pe textele demo scrise de mână
  const posts: PostView[] = kit
    ? (["tiktok", "reels", "shorts"] as const).map((id) => {
        const p = kit.posts[id];
        return {
          id, short: NAMES[id][0], name: NAMES[id][1], title: p.title, text: p.text, tags: p.hashtags.map((h) => `#${h}`).join(" "),
          video: videoLabel(p.video), limit: p.limit, count: (id === "shorts" ? (p.title ?? "") : `${p.text}\n\n${p.hashtags.map((h) => `#${h}`).join(" ")}`).length,
        };
      })
    : demoPosts.map((p) => ({
        id: p.id, short: p.short, name: p.name, title: p.title?.[lang], text: p.text[lang], tags: p.tags, video: videoLabel(p.source), limit: p.limit,
        count: (p.title?.[lang] ?? [p.text[lang], p.tags].join("\n\n")).length,
      }));
  const days: DayView[] = kit
    ? kit.calendar.map((d) => ({ key: d.date, day: d.day, n: d.n, img: file(d.image), imgs: d.images.slice(0, 4).map((x) => file(x)), title: d.title, text: d.text, asset: d.asset, where: d.where, time: d.time, tickets: d.tickets, link: d.link }))
    : demoCalendar.map((c) => ({ key: String(c.date), day: c.day[lang], n: c.date, img: c.img, imgs: [], title: c.title[lang], text: "", asset: "", where: c.where, time: c.time, tickets: !!c.tickets }));
  const missing = !!analysis && !kit && !demo; // proiect real procesat înainte de F9

  const fullText = (p: PostView) => [p.title, p.text, p.tags].filter(Boolean).join("\n\n");

  async function rewrite(toneIndex?: number) {
    if (!project || demo) return;
    setBusy(true);
    setError("");
    try {
      let s = await rewriteTexts(project.id, toneIndex === undefined ? undefined : TONES[toneIndex]);
      while (s.status === "queued" || s.status === "processing") {
        await new Promise((r) => setTimeout(r, 1000));
        s = await getStatus(project.id);
      }
      if (s.status === "error") throw new Error(s.error);
      await load(project.id);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t.kit.rewriteFailed);
    }
    setBusy(false);
  }

  // F16: tot kitul într-un ZIP, făcut în browser (merge și pe demo, fără server)
  async function downloadZip() {
    if (!analysis) return;
    setError("");
    setZipping(0);
    try {
      if (analysis.week && project) {
        const w = t.week;
        const { blob, name } = await exportWeek(project.id, analysis.week, eventName, {
          generated: t.ai.generated, day: w.day, kinds: w.kinds, assets: w.assets, title: w.title, caption: w.caption, hashtags: w.hashtags,
          alt: w.alt, link: w.link, file: w.file, sticker: w.sticker, storyText: w.storyText, readme: w.readme,
        }, (f) => setZipping(Math.round(f * 100)));
        saveBlob(blob, name);
        setZipping(null);
        return;
      }
      const { blob, name } = await exportZip(project?.id ?? "demo", analysis, eventName, { generated: t.ai.generated, calTitle: t.kit.calTitle }, (f) => setZipping(Math.round(f * 100)));
      saveBlob(blob, name);
    } catch {
      setError(t.result.zipFailed);
    }
    setZipping(null);
  }

  function download() {
    if (kit) return saveBlob(new Blob([kitText(eventName, kit, { generated: t.ai.generated, calTitle: t.kit.calTitle })], { type: "text/plain;charset=utf-8" }), "afterglow-kit.txt");
    const body = [
      `${eventName} · Afterglow`,
      `(${t.ai.generated})`,
      ...posts.map((p) => `\n## ${p.name}\n\n${fullText(p)}`),
      `\n## ${t.kit.calTitle}\n`,
      ...days.map((d) => `${d.day} ${d.n} · ${d.where} ${d.time} · ${d.title}${d.text ? `\n${d.text}` : ""}${d.link ? `\n${d.link}` : ""}\n`),
    ].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
    a.download = "afterglow-kit.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="pt-12 pb-6 sm:pt-16">
      <PageHead kicker={`${eventName} · ${t.kit.kicker(t.event.languages[language], t.event.tones[kit ? Math.max(0, TONES.indexOf(kit.tone)) : tone].toLowerCase())}`} title={t.kit.title} step={4}>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <button onClick={analysis ? downloadZip : download} disabled={zipping !== null} className="btn btn-primary !min-h-14 !px-8 text-[1.05rem]" title={analysis?.week ? t.week.zipHint : t.kit.zipHint} data-zip>
            <Icon name="down" size={17} /> {zipping !== null ? t.result.zipBusy(zipping) : analysis?.week ? t.week.zip : analysis ? t.kit.zip : t.kit.download}
          </button>
          {analysis && (
            <button onClick={download} className="text-[0.82rem] text-muted underline-offset-4 hover:text-ink hover:underline">
              {t.kit.textOnly}
            </button>
          )}
        </div>
      </PageHead>

      {project && analysis?.context && (
        <div className="mt-8">
          <EventContextCard projectId={project.id} context={analysis.context} about={project.about} onChange={(context) => setAnalysis((x) => (x ? { ...x, context } : x))} />
        </div>
      )}

      {/* F21: kitul real pe 7 zile */}
      {!demo && project && analysis?.reel && <WeekSetup key={analysis.week?.version ?? 0} projectId={project.id} week={analysis.week} tone0={tone} onDone={() => load(project.id)} />}
      {demo && <p className="mt-6 text-[0.85rem] text-muted">{t.week.demo}</p>}
      {project && analysis?.week && <WeekView projectId={project.id} week={analysis.week} />}

      {/* F14: rescrie textele cu alt ton (video-urile rămân) */}
      {!demo && kit && !analysis?.week && (
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
          <span className="text-sm text-muted">{t.kit.tone}</span>
          <Segmented id="kit-tone" className="glass !p-1.5" options={t.event.tones} value={tone} onChange={setTone} />
          <button className="btn btn-ghost" disabled={busy} onClick={() => rewrite(tone)}>
            <Icon name="retry" size={16} /> {busy ? t.kit.rewriting : t.kit.rewrite}
          </button>
          {kit.source === "local" && <span className="text-[0.8rem] text-muted">{t.kit.local}</span>}
        </div>
      )}
      {demo && <p className="mt-6 text-[0.85rem] text-muted">{t.kit.demoNote}</p>}
      {error && (
        <p className="mt-4 text-sm text-coral" role="alert">
          {error}
        </p>
      )}

      {analysis?.week ? null : missing ? (
        <section className="glass mt-10 flex flex-col items-start gap-5 rounded-[28px] p-8">
          <p className="max-w-[60ch] text-[1.05rem] leading-relaxed">{t.kit.empty}</p>
          <button className="btn btn-primary" disabled={busy} onClick={() => rewrite()}>
            {busy ? t.kit.rewriting : t.kit.generate} {!busy && <Icon name="arrow" className="arrow" />}
          </button>
        </section>
      ) : (
        <>
          <Stagger key={kit ? `${kit.tone}-${kit.seconds}` : "demo"} className="mt-8 grid gap-6 lg:grid-cols-3">
            {posts.map((p) => (
              <Item key={p.id} className="glass flex flex-col rounded-[28px] p-6 sm:p-8">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="num inset-tint grid h-10 w-10 place-items-center rounded-[12px] text-xs">{p.short}</span>
                    <h2 className="title text-lg">{p.name}</h2>
                  </div>
                  <CopyButton text={fullText(p)} />
                </div>
                {p.title && <p className="mt-6 text-lg leading-snug font-semibold">{p.title}</p>}
                <p className={`${p.title ? "mt-3 text-muted" : "mt-6 text-[1.05rem]"} leading-relaxed whitespace-pre-line`}>{p.text}</p>
                <p className="mt-4 leading-relaxed break-words text-amber/90">{p.tags}</p>
                <div className="num mt-auto grid gap-1 pt-8 text-[0.78rem] text-muted">
                  <span>{p.video}</span>
                  <span className={p.count > p.limit ? "text-coral" : ""}>
                    {p.id === "shorts" ? `${t.kit.shortsTitle} · ` : ""}
                    {p.count} / {p.limit.toLocaleString(lang)} {t.kit.chars}
                  </span>
                  <span className="text-amber/80">{t.ai.generated}</span>
                </div>
              </Item>
            ))}
          </Stagger>

          <section className="glass mt-6 rounded-[28px] p-6 sm:p-9">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="title text-[1.35rem]">{t.kit.calTitle}</h2>
              <p className="text-sm text-muted">{t.kit.calHint}</p>
            </div>
            <Stagger delay={0.25} className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
              {days.map((d, i) => (
                <Item key={d.key} className={`zoom flex flex-col rounded-[20px] p-3 transition-transform duration-300 hover:-translate-y-0.5 ${i === 0 ? "border border-coral/50 bg-coral/[0.06]" : "inset-tint"}`}>
                  <div className="num flex justify-between px-1 text-[0.8rem]">
                    <span>
                      {d.day} {d.n}
                    </span>
                    <span className="text-muted">{d.time}</span>
                  </div>
                  <div className="relative mt-3 aspect-[4/5] overflow-hidden rounded-[14px] bg-black">
                    {d.imgs.length >= 4 ? (
                      <div className="grid h-full grid-cols-2 gap-0.5">
                        {d.imgs.map((src) => (
                          <img key={src} src={src} alt="" className="h-full w-full object-cover" />
                        ))}
                      </div>
                    ) : (
                      <img src={d.img} alt="" className="h-full w-full object-cover" />
                    )}
                    {d.asset && <span className="chip absolute bottom-2 left-2 !px-2 !py-0.5 !text-[0.62rem]">{t.kit.assets[d.asset] ?? d.asset}</span>}
                  </div>
                  <p className="mt-3 px-1 leading-snug font-medium">{d.title}</p>
                  {d.text && <p className="mt-1 px-1 text-[0.8rem] leading-snug text-muted">{d.text}</p>}
                  <p className={`num mt-auto px-1 pt-2 text-[0.72rem] ${d.tickets ? "tracking-widest text-amber uppercase" : "text-muted"}`}>
                    {d.tickets ? `→ ${t.kit.tickets}` : d.where}
                  </p>
                </Item>
              ))}
            </Stagger>
          </section>
        </>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <button
      onClick={copy}
      className={`relative h-11 min-w-28 overflow-hidden rounded-full border px-4 text-sm font-medium transition-colors ${copied ? "border-ok/40 bg-ok/10 text-ok" : "border-white/12 bg-white/[0.04] hover:bg-white/[0.08]"}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={String(copied)} className="block" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.18 }}>
          {copied ? <span className="flex items-center gap-1.5"><Icon name="check" size={15} /> {t.kit.copied}</span> : <span className="flex items-center gap-1.5"><Icon name="copy" size={15} /> {t.kit.copy}</span>}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
