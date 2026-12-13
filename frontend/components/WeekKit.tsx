"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { Segmented } from "@/components/Segmented";
import { useLang } from "@/lib/i18n";
import { ApiError, getStatus, makeWeek, projectFile, TONES, WEEK_PLATFORMS, type Week, type WeekItem, type WeekPlatform } from "@/lib/api";
import { FONT_CSS, GRADE_CSS } from "@/lib/studio";
import { WEEK_NAMES } from "@/lib/exportKit";

const SHORT: Record<WeekPlatform, string> = { tiktok: "TT", instagram: "IG", youtube: "YT", facebook: "FB" };
const ACCENTS = ["", "#FFB547", "#FF5A36", "#FFFFFF", "#C6F432", "#4FD1E8"];

const tomorrow = () => {
  const d = new Date(Date.now() + 864e5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Formularul: de când, unde, tonul și (opțional) designul. Pornește jobul și urmărește progresul. */
export function WeekSetup({ projectId, week, tone0, onDone }: { projectId: string; week?: Week; tone0: number; onDone: () => void }) {
  const { t } = useLang();
  const w = t.week;
  const [start, setStart] = useState(week?.start && week.start >= tomorrow().slice(0, 10) ? week.start : tomorrow());
  const [platforms, setPlatforms] = useState<WeekPlatform[]>(week?.platforms ?? ["tiktok", "instagram"]);
  const [tone, setTone] = useState(week ? Math.max(0, TONES.indexOf(week.tone as (typeof TONES)[number])) : tone0);
  const [open, setOpen] = useState(false);
  const [accent, setAccent] = useState(week?.design.accent ?? "");
  const [font, setFont] = useState("");
  const [grade, setGrade] = useState("");
  const [busy, setBusy] = useState<{ p: number; what: string } | null>(null);
  const [error, setError] = useState("");

  const toggle = (p: WeekPlatform) => setPlatforms((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]));

  async function run() {
    if (!platforms.length) return setError(w.needPlatform);
    setError("");
    setBusy({ p: 0, what: "" });
    try {
      let s = await makeWeek(projectId, { start, platforms, tone: TONES[tone], font, grade, accent });
      while (s.status === "queued" || s.status === "processing") {
        await new Promise((r) => setTimeout(r, 1000));
        s = await getStatus(projectId);
        if (s.step === "week") setBusy({ p: Math.round(s.progress * 100), what: w.steps[s.message] ?? "" });
      }
      if (s.status === "error") throw new ApiError(500, s.error);
      onDone();
    } catch (e) {
      setError(e instanceof ApiError && e.detail ? e.detail : w.failed);
    }
    setBusy(null);
  }

  return (
    <section className="glass mt-8 rounded-[28px] p-6 sm:p-8" data-week-setup>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-baseline lg:justify-between">
        <h2 className="title text-[1.35rem]">{w.setupTitle}</h2>
        <p className="max-w-[70ch] text-sm text-muted">{w.setupHint}</p>
      </div>
      <div className="mt-6 grid gap-5 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:items-end">
        <label className="grid gap-2">
          <span className="text-sm text-muted">{w.start}</span>
          <input type="date" className="field num !min-h-12" value={start} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setStart(e.target.value)} data-week-start />
        </label>
        <div className="grid gap-2">
          <span className="text-sm text-muted">{w.platforms}</span>
          <div className="flex flex-wrap gap-2">
            {WEEK_PLATFORMS.map((p) => (
              <button key={p} type="button" onClick={() => toggle(p)} className={`chip !py-2.5 ${platforms.includes(p) ? "chip-hot" : "hover:text-ink"}`} aria-pressed={platforms.includes(p)} data-platform={p}>
                {platforms.includes(p) && <Icon name="check" size={13} />} {WEEK_NAMES[p]}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-2">
          <span className="text-sm text-muted">{w.tone}</span>
          <Segmented id="week-tone" options={t.event.tones} value={tone} onChange={setTone} />
        </div>
      </div>

      <button type="button" className="mt-5 flex items-center gap-1.5 text-sm text-muted hover:text-ink" onClick={() => setOpen(!open)}>
        {w.design} <Icon name="chevron" size={14} className={open ? "rotate-180" : ""} />
        {!open && <span className="ml-1 text-[0.78rem]">· {w.designHint}</span>}
      </button>
      {open && (
        <div className="mt-4 grid gap-5 sm:grid-cols-3">
          <div className="grid gap-2">
            <span className="text-sm text-muted">{w.accent}</span>
            <div className="flex flex-wrap gap-2">
              {ACCENTS.map((c) => (
                <button
                  key={c || "auto"}
                  type="button"
                  onClick={() => setAccent(c)}
                  className={`grid h-10 min-w-10 place-items-center rounded-full border px-2 text-[0.7rem] ${accent === c ? "border-ink ring-2 ring-amber/60" : "border-white/15"}`}
                  style={c ? { background: c } : undefined}
                  aria-label={c || w.auto}
                >
                  {!c && w.auto}
                </button>
              ))}
            </div>
          </div>
          <label className="grid gap-2">
            <span className="text-sm text-muted">{w.font}</span>
            <select className="field" value={font} onChange={(e) => setFont(e.target.value)}>
              <option value="">{w.auto}</option>
              {Object.keys(FONT_CSS).map((f) => (
                <option key={f} value={f}>{t.style.fonts[f] ?? f}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-2">
            <span className="text-sm text-muted">{w.look}</span>
            <select className="field" value={grade} onChange={(e) => setGrade(e.target.value)}>
              <option value="">{w.auto}</option>
              {Object.keys(GRADE_CSS).map((g) => (
                <option key={g} value={g}>{t.style.grades[g] ?? g}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <button type="button" className="btn btn-primary !min-h-14 !px-8" onClick={run} disabled={busy !== null} data-week-make>
          {busy ? w.making(busy.p, busy.what) : week ? w.remake : w.make}
          {busy ? <span className="spin h-5 w-5 rounded-full border-2 border-black/20 border-t-black/70" /> : <Icon name="arrow" className="arrow" />}
        </button>
        <span className="text-[0.8rem] text-muted">{w.takes}</span>
      </div>
      {busy && (
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
          <motion.div className="h-full bg-gradient-to-r from-amber to-coral" animate={{ width: `${busy.p}%` }} transition={{ duration: 0.6 }} />
        </div>
      )}
      {error && <p className="mt-3 text-sm text-coral" role="alert">{error}</p>}
    </section>
  );
}

/** Săptămâna: câte un rând pe zi, cu fiecare postare (previzualizare + textele pe platformă). */
export function WeekView({ projectId, week }: { projectId: string; week: Week }) {
  const { t, lang } = useLang();
  const w = t.week;
  const file = (rel: string) => `${projectFile(projectId, rel)}?w=${week.version}`;
  return (
    <section className="mt-6 grid gap-5" data-week>
      {week.source === "local" && <p className="text-[0.82rem] text-muted">{w.sourceLocal}</p>}
      {week.days.map((d) => {
        const date = new Date(`${d.date}T12:00:00`);
        return (
          <article key={d.n} className="glass rounded-[28px] p-5 sm:p-7" data-week-day={d.n}>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="num text-sm text-amber">{w.day} {d.n}</span>
              <h3 className="title text-[1.25rem]">
                {d.weekday} {date.toLocaleDateString(lang === "en" ? "en-GB" : "ro-RO", { day: "numeric", month: "long" })}
              </h3>
              <span className="text-sm text-muted">· {w.themes[d.theme] ?? d.theme}</span>
            </div>
            <div className="mt-5 grid gap-5 xl:grid-cols-3">
              {d.items.map((it) => (
                <ItemCard key={it.key} item={it} file={file} />
              ))}
            </div>
          </article>
        );
      })}
      <p className="text-[0.78rem] text-amber/80">{t.ai.generated}</p>
    </section>
  );
}

function ItemCard({ item, file }: { item: WeekItem; file: (rel: string) => string }) {
  const { t } = useLang();
  const w = t.week;
  const [tab, setTab] = useState(0);
  const post = item.posts[tab] ?? item.posts[0];
  const full = post ? [post.title, post.caption, post.hashtags?.map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n") : item.text ?? "";
  const tall = item.kind !== "carousel";
  return (
    <div className="inset-tint flex min-w-0 flex-col rounded-[22px] p-4" data-week-item={item.key}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.92rem] font-medium">
          {w.kinds[item.kind]} <span className="text-muted">· {w.assets[item.asset] ?? item.asset}</span>
        </span>
        <span className="num text-[0.75rem] text-muted">{item.duration ? `${Math.round(item.duration)} s` : item.kind === "carousel" ? w.slides(item.files.length) : ""}</span>
      </div>

      <div className={`mt-3 overflow-hidden rounded-[14px] bg-black ${tall ? "mx-auto aspect-[9/16] w-full max-w-[240px]" : ""}`}>
        {item.error ? (
          <p className="grid h-full place-items-center p-4 text-center text-sm text-coral">{item.error}</p>
        ) : item.kind === "carousel" ? (
          <div className="flex snap-x snap-mandatory gap-1 overflow-x-auto">
            {item.files.map((f) => (
              <img key={f} src={file(f)} alt={post?.alt ?? ""} loading="lazy" className="aspect-[4/5] w-[78%] shrink-0 snap-start object-cover" />
            ))}
          </div>
        ) : item.files[0]?.endsWith(".mp4") ? (
          <video src={file(item.files[0])} poster={item.poster ? file(item.poster) : undefined} controls playsInline preload="none" className="h-full w-full object-cover" />
        ) : (
          <img src={file(item.files[0])} alt="" loading="lazy" className="h-full w-full object-cover" />
        )}
      </div>
      {item.track?.title && <p className="mt-2 truncate text-[0.72rem] text-muted">♪ {item.track.title} · {item.track.artist}</p>}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {item.posts.map((p, i) => (
          <button key={p.platform} type="button" onClick={() => setTab(i)} className={`chip !px-2.5 !py-1 !text-[0.66rem] ${i === tab ? "chip-hot" : "hover:text-ink"}`}>
            {SHORT[p.platform]} {p.time}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="mt-3 grid gap-2 text-[0.88rem]">
          {item.kind === "story" ? (
            <>
              <p className="font-medium">„{item.text}”</p>
              {item.note && <p className="text-[0.8rem] text-muted">{w.sticker}: {item.note}</p>}
              {item.link && <p className="num text-[0.78rem] text-amber">{item.link}</p>}
            </>
          ) : (
            post && (
              <>
                {post.title && <p className="font-semibold">{post.title}</p>}
                <p className="leading-relaxed whitespace-pre-line">{post.caption}</p>
                {!!post.hashtags?.length && <p className="break-words text-amber/90">{post.hashtags.map((h) => `#${h}`).join(" ")}</p>}
                {post.link && <p className="num text-[0.75rem] text-muted">{w.link}: {post.link}</p>}
              </>
            )
          )}
        </motion.div>
      </AnimatePresence>
      <div className="mt-auto pt-3">
        <Copy text={full} />
      </div>
    </div>
  );
}

function Copy({ text }: { text: string }) {
  const { t } = useLang();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
      className={`flex items-center gap-1.5 text-[0.8rem] ${done ? "text-ok" : "text-muted hover:text-ink"}`}
    >
      <Icon name={done ? "check" : "copy"} size={14} /> {done ? t.kit.copied : t.kit.copy}
    </button>
  );
}
