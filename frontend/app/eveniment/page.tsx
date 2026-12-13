"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { PageHead } from "@/components/PageHead";
import { useLang } from "@/lib/i18n";
import { useEvent, type Clip, type EventForm } from "@/lib/event";
import { clips as demoClips, fmt } from "@/lib/demo";
import { EditStyleForm } from "@/components/EditStyle";
import { Segmented } from "@/components/Segmented";
import { Stagger, Item } from "@/components/Stagger";
import { compressClip } from "@/lib/compress";
import { ApiError, createProject, deleteClip, LANGUAGES, MAX_CLIP_MB, THEMES, TONES, uploadClip } from "@/lib/api";
import { rememberProject } from "@/lib/useProject";

const MAX_CLIPS = 10;
const MAX_SECONDS = 60;

/** Citește durata și scoate un cadru ca thumbnail, direct în browser. */
function readClip(file: File): Promise<Clip> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(1, video.duration / 3);
    };
    video.onseeked = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 480;
      canvas.height = Math.round((480 * video.videoHeight) / video.videoWidth) || 270;
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      resolve({ id: crypto.randomUUID(), name: file.name, duration: video.duration, thumb: canvas.toDataURL("image/jpeg", 0.7), file });
      URL.revokeObjectURL(url);
    };
    video.onerror = () => reject(new Error(file.name));
  });
}

const mb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

export default function EventPage() {
  const { t, lang } = useLang();
  const { form, setForm, clips, setClips } = useEvent();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [more, setMore] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  // proiectul creat la primul click; o reîncercare după un upload picat îl refolosește
  const [projectId, setProjectId] = useState<string | null>(null);

  const set = <K extends keyof EventForm>(k: K, v: EventForm[K]) => setForm({ ...form, [k]: v });

  async function addFiles(files: FileList | File[]) {
    const errs: string[] = [];
    const room = MAX_CLIPS - clips.length;
    const ok = Array.from(files).filter((f) => {
      if (!/\.(mp4|mov)$/i.test(f.name)) {
        errs.push(t.event.badType(f.name));
        return false;
      }
      if (f.size > MAX_CLIP_MB * 1024 * 1024) {
        errs.push(t.event.tooBig(f.name, MAX_CLIP_MB));
        return false;
      }
      return true;
    });
    const read = await Promise.allSettled(ok.slice(0, room).map(readClip));
    const added: Clip[] = [];
    read.forEach((r, i) => {
      if (r.status === "rejected") errs.push(t.event.badType(ok[i].name));
      else if (r.value.duration > MAX_SECONDS + 0.5) errs.push(t.event.tooLong(r.value.name));
      else added.push(r.value);
    });
    setErrors(errs);
    setClips((c) => [...c, ...added]);
  }

  function loadDemo() {
    setForm({ ...form, name: form.name || "HACKSTAGE 2026 · Ziua 1", artist: form.artist || "Global Records", date: form.date || "12.12.2026", city: form.city || "București · HALO Events", tickets: form.tickets || "hackstage.ai/2027", about: form.about || "Hackathon de 24 de ore despre AI în industria evenimentelor live" });
    setClips(() => demoClips.map((c) => ({ id: c.name, name: c.name, duration: c.duration, thumb: c.img })));
    setErrors([]);
  }

  // /eveniment/#demo încarcă direct proiectul demo (plasă de siguranță la pitch)
  useEffect(() => {
    if (location.hash === "#demo" && clips.length === 0) loadDemo();
  }, []);

  const updateClip = (id: string, patch: Partial<Clip>) => setClips((all) => all.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  // Mesajele serverului sunt în română; în engleză le traducem după codul HTTP.
  function uploadMessage(e: unknown, name: string) {
    if (!(e instanceof ApiError) || e.status === 0) return t.event.saveError;
    if (lang === "ro" && e.detail) return e.detail;
    if (e.status === 413) return t.event.tooBig(name, MAX_CLIP_MB);
    if (e.status === 415) return t.event.badType(name);
    if (e.status === 409) return t.event.full;
    return t.event.invalidVideo(name);
  }

  async function removeClip(c: Clip) {
    setClips((all) => all.filter((x) => x.id !== c.id));
    if (projectId && c.serverId) await deleteClip(projectId, c.serverId).catch(() => {});
  }

  // F1 + F2: proiectul se salvează pe server, clipurile se urcă pe rând, apoi mergem la procesare
  async function submit() {
    if (!form.name.trim()) {
      setNameMissing(true);
      nameRef.current?.focus();
      return;
    }
    setSaving(true);
    setSubmitError("");

    let id = projectId;
    if (!id) {
      try {
        const project = await createProject({
          name: form.name,
          artist: form.artist,
          date: form.date,
          city: form.city,
          tickets: form.tickets,
          about: form.about,
          language: LANGUAGES[form.language],
          tone: TONES[form.tone],
          theme: THEMES[form.theme],
          edit_style: form.style,
        });
        id = project.id;
        setProjectId(id);
        rememberProject(id);
      } catch {
        setSubmitError(t.event.saveError);
        setSaving(false);
        return;
      }
    }

    // clipurile demo nu au fișier; cele urcate deja nu se mai trimit
    const todo = clips.filter((c) => c.file && !c.serverId);
    // comprimarea clipului următor merge în paralel cu upload-ul celui curent (CPU vs. rețea)
    const ready = new Map<string, Promise<File>>();
    let chain: Promise<unknown> = Promise.resolve();
    for (const c of todo) {
      const p = chain.then(() => prepare(c));
      ready.set(c.id, p);
      chain = p.catch(() => {});
    }
    let failed = false;
    for (const c of todo) {
      if (!(await send(id, c, await ready.get(c.id)!))) failed = true;
    }
    if (failed) {
      setSubmitError(t.event.uploadStopped);
      setSaving(false);
      return;
    }
    router.push(`/procesare/?id=${id}`);
  }

  async function prepare(c: Clip): Promise<File> {
    if (c.sent) return c.sent;
    updateClip(c.id, { phase: "compress", progress: 0, error: undefined });
    const r = await compressClip(c.file!, (p) => updateClip(c.id, { progress: p }));
    updateClip(c.id, { sent: r.file, sentSize: r.file.size, compressed: r.compressed });
    return r.file;
  }

  async function send(id: string, c: Clip, file: File): Promise<boolean> {
    updateClip(c.id, { phase: "upload", progress: 0, error: undefined });
    try {
      const server = await uploadClip(id, file, (p) => updateClip(c.id, { progress: p }));
      updateClip(c.id, { serverId: server.id, phase: "done", progress: undefined });
      return true;
    } catch (e) {
      updateClip(c.id, { error: uploadMessage(e, c.name), phase: "error", progress: undefined });
      return false;
    }
  }

  // „Reîncearcă” pe un singur clip: fără să reurcăm restul
  async function retry(c: Clip) {
    if (!projectId || !c.file) return submit();
    if (!(await send(projectId, c, await prepare(c)))) return;
    setSubmitError("");
    if (clips.every((x) => !x.file || x.serverId || x.id === c.id)) router.push(`/procesare/?id=${projectId}`);
  }

  const total = clips.reduce((s, c) => s + c.duration, 0);
  const squeezed = clips.filter((c) => c.compressed && c.file && c.sentSize);
  const before = squeezed.reduce((s, c) => s + c.file!.size, 0);
  const after = squeezed.reduce((s, c) => s + c.sentSize!, 0);
  const busy = (c: Clip) => c.phase === "compress" || c.phase === "upload";
  const estimate = Math.max(1, Math.round(total / 90));
  const left = MAX_CLIPS - clips.length;

  return (
    <div className="pt-12 pb-6 sm:pt-16">
      <PageHead kicker={t.event.kicker} title={t.event.title} step={clips.length ? 1 : 0} />

      <Stagger className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)]">
        <Item className="glass rounded-[28px] p-6 sm:p-9">
          <h2 className="title text-[1.35rem]">{t.event.about}</h2>
          <div className="mt-6 grid gap-5">
            <Field label={t.event.name}>
              <input
                ref={nameRef}
                className={`field ${nameMissing ? "!border-coral/70" : ""}`}
                value={form.name}
                onChange={(e) => {
                  set("name", e.target.value);
                  setNameMissing(false);
                }}
                placeholder="HACKSTAGE 2026 · Ziua 1"
                aria-invalid={nameMissing}
                maxLength={120}
              />
              {nameMissing && <span className="text-sm text-coral">{t.event.nameRequired}</span>}
            </Field>
            <Field label={t.event.aboutLabel}>
              <textarea className="field min-h-[64px] resize-y" rows={2} value={form.about} onChange={(e) => set("about", e.target.value)} placeholder={t.event.aboutPh} maxLength={600} />
              <span className="text-[0.78rem] text-muted">{t.event.aboutHint}</span>
            </Field>
            <Field label={t.event.language} as="div">
              <Segmented id="language" options={t.event.languages} value={form.language} onChange={(i) => set("language", i as EventForm["language"])} />
            </Field>
            <details className="group inset-tint rounded-2xl px-4 py-3" open={more} onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[0.95rem]">
                <span>
                  {t.event.more}
                  <span className="block text-[0.78rem] text-muted">{t.event.moreHint}</span>
                </span>
                <Icon name="chevron" size={16} className="transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-5 grid gap-5">
            <div className="grid grid-cols-[1.4fr_1fr] gap-4">
              <Field label={t.event.artist}>
                <input className="field" value={form.artist} onChange={(e) => set("artist", e.target.value)} placeholder="Global Records" />
              </Field>
              <Field label={t.event.date}>
                <input className="field" value={form.date} onChange={(e) => set("date", e.target.value)} placeholder="12.12.2026" />
              </Field>
            </div>
            <Field label={t.event.city}>
              <input className="field" value={form.city} onChange={(e) => set("city", e.target.value)} placeholder="București · HALO Events" />
            </Field>
            <Field label={t.event.tickets}>
              <input className="field" value={form.tickets} onChange={(e) => set("tickets", e.target.value)} placeholder="hackstage.ai/2027" />
            </Field>
            <Field label={t.event.tone} as="div">
              <Segmented id="tone" options={t.event.tones} value={form.tone} onChange={(i) => set("tone", i as EventForm["tone"])} />
            </Field>
            <Field label={t.event.theme} as="div">
              <Segmented id="theme" options={t.event.themes} value={form.theme} onChange={(i) => set("theme", i as EventForm["theme"])} />
            </Field>
              </div>
            </details>
          </div>
        </Item>

        <Item className="glass flex flex-col rounded-[28px] p-6 sm:p-9">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="title text-[1.35rem]">
              {t.event.clips} <span className="num ml-1 text-base font-normal text-muted">{clips.length} / {MAX_CLIPS}</span>
            </h2>
            <p className="text-sm text-muted">{t.event.clipsHint}</p>
          </div>

          {clips.length > 0 && (
            <motion.ul layout className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3">
              <AnimatePresence mode="popLayout">
                {clips.map((c) => (
                  <motion.li
                    key={c.id}
                    layout
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ type: "spring", bounce: 0, visualDuration: 0.35 }}
                    className={`zoom group relative aspect-[16/10] overflow-hidden rounded-[18px] border ${c.error ? "border-coral/80" : "border-white/10"}`}
                    title={c.error}
                  >
                    <img src={c.thumb} alt="" className="absolute inset-0 h-full w-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/5 to-transparent" />
                    <button
                      onClick={() => removeClip(c)}
                      disabled={busy(c)}
                      aria-label={`${t.event.remove}: ${c.name}`}
                      className="absolute top-2 right-2 grid h-11 w-11 place-items-center rounded-full opacity-90 transition hover:opacity-100 [&>svg]:box-content [&>svg]:rounded-full [&>svg]:bg-black/55 [&>svg]:p-2 [&>svg]:backdrop-blur [&>svg]:transition-transform hover:[&>svg]:scale-105"
                    >
                      <Icon name="close" size={14} />
                    </button>
                    {c.progress !== undefined && (
                      <div className="absolute inset-x-4 bottom-9 h-[3px] overflow-hidden rounded-full bg-white/20">
                        <div className="h-full origin-left bg-gradient-to-r from-amber to-coral transition-transform duration-200" style={{ transform: `scaleX(${c.progress})` }} />
                      </div>
                    )}
                    {c.serverId && <span className="absolute top-3 left-3 grid h-7 w-7 place-items-center rounded-full bg-ok/20 text-xs text-ok backdrop-blur"><Icon name="check" size={14} /></span>}
                    {c.error && (
                      <button
                        type="button"
                        onClick={() => retry(c)}
                        className="absolute top-3 left-3 rounded-full border border-coral/60 bg-black/75 px-3 py-1 text-xs font-semibold text-coral backdrop-blur transition hover:bg-black/90"
                      >
                        {t.event.phases.error} · {t.event.phases.retry}
                      </button>
                    )}
                    {c.file && c.sentSize !== undefined && c.phase !== "compress" && (
                      <span className="num absolute top-14 left-3 rounded-full bg-black/55 px-2.5 py-1 text-[0.7rem] text-muted backdrop-blur" data-saved>
                        {c.compressed ? t.event.saved(mb(c.file.size), mb(c.sentSize)) : t.event.original}
                      </span>
                    )}
                    <div className="num absolute inset-x-4 bottom-3 flex justify-between text-[0.8rem]">
                      <span className="truncate pr-2">{c.name}</span>
                      <span data-phase={c.phase ?? ""}>
                        {busy(c) ? `${t.event.phases[c.phase as "compress" | "upload"]} ${Math.round((c.progress ?? 0) * 100)}%` : c.phase === "done" ? `${t.event.phases.done} · ${fmt(c.duration)}` : fmt(c.duration)}
                      </span>
                    </div>
                  </motion.li>
                ))}
              </AnimatePresence>
            </motion.ul>
          )}
          {after > 0 && (
            <p className="num mt-4 text-[0.82rem] text-ok" data-saved-total>
              {t.event.savedTotal(mb(before), mb(after), Math.round((1 - after / before) * 100))}
            </p>
          )}

          <motion.div
            layout
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (left > 0) addFiles(e.dataTransfer.files);
            }}
            animate={{ scale: dragging ? 1.01 : 1 }}
            className={`mt-6 flex flex-1 flex-col items-center justify-center gap-4 rounded-[20px] border border-dashed px-6 py-10 text-center transition-colors sm:flex-row sm:text-left ${dragging ? "border-amber/70 bg-amber/[0.06]" : "border-white/15"} ${clips.length === 0 ? "min-h-[340px]" : ""}`}
          >
            <button
              type="button"
              disabled={left === 0}
              onClick={() => inputRef.current?.click()}
              className="grid h-16 w-16 shrink-0 place-items-center rounded-full border border-coral/40 bg-coral/10 text-amber shadow-[0_0_40px_-8px_rgb(255_90_54/0.6),inset_0_1px_0_rgb(255_255_255/0.12)] transition hover:-translate-y-0.5 hover:bg-coral/20 disabled:opacity-40"
              aria-label={t.event.dropSub}
            >
              <motion.span animate={dragging ? { y: [-2, -6, -2] } : { y: 0 }} transition={{ repeat: dragging ? Infinity : 0, duration: 0.9 }}>
                <Icon name="up" size={22} />
              </motion.span>
            </button>
            <div>
              <p className="font-[family-name:var(--font-display)] text-lg font-semibold">{left > 0 ? t.event.drop : t.event.full}</p>
              {left > 0 && (
                <p className="mt-1 text-muted">
                  <button type="button" onClick={() => inputRef.current?.click()} className="underline decoration-white/20 underline-offset-4 hover:text-ink">
                    {t.event.dropSub}
                  </button>{" "}
                  · {t.event.left(left)}
                </p>
              )}
              {clips.length === 0 && (
                <button type="button" onClick={loadDemo} className="mt-3 text-sm text-amber underline decoration-amber/40 underline-offset-4 hover:decoration-amber">
                  {t.event.useDemo}
                </button>
              )}
            </div>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="video/mp4,video/quicktime,.mp4,.mov"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </motion.div>

          <AnimatePresence>
            {errors.length > 0 && (
              <motion.ul initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="mt-4 space-y-1 text-sm text-coral" role="alert">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </Item>

        <Item className="glass rounded-[28px] p-6 sm:p-9 lg:col-span-2">
          <details className="group" open={styleOpen} onToggle={(e) => setStyleOpen((e.target as HTMLDetailsElement).open)}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
              <span>
                <span className="title block text-[1.35rem]">{t.style.title}</span>
                <span className="mt-2 block max-w-[62ch] text-[0.92rem] text-muted">{t.event.styleSummary}</span>
              </span>
              <span className="btn btn-ghost !min-h-11 shrink-0 !px-4 text-sm">
                {styleOpen ? t.event.styleClose : t.event.styleOpen} <Icon name="chevron" size={15} className="transition-transform group-open:rotate-180" />
              </span>
            </summary>
            <p className="mt-4 max-w-[62ch] text-[0.92rem] text-muted">{t.style.hint}</p>
            <div className="mt-6">
              <EditStyleForm value={form.style} onChange={(v) => setForm({ ...form, style: v })} maxClip={clips.length ? Math.max(...clips.map((c) => c.duration || 0)) : undefined} />
            </div>
          </details>
        </Item>
      </Stagger>

      <div className="mt-10 flex flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
        <dl className="grid grid-cols-3 gap-6 sm:gap-12">
          {[
            [fmt(total), t.event.loaded],
            [`~${estimate} min`, t.event.estimate],
            [t.event.output, t.event.outputLabel],
          ].map(([k, v]) => (
            <div key={v}>
              <dt className="num text-[clamp(1.1rem,2.2vw,1.9rem)]">{k}</dt>
              <dd className="mt-1 text-sm text-muted">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-col items-stretch gap-3 sm:items-end">
          <button onClick={submit} disabled={clips.length < 3 || saving} className="btn btn-primary !min-h-16 !px-9 text-lg">
            {clips.length < 3 ? t.event.needClips : saving ? t.event.saving : t.event.submit}
            {saving ? <span className="spin h-5 w-5 rounded-full border-2 border-black/20 border-t-black/70" /> : <Icon name="arrow" className="arrow" />}
          </button>
          {submitError && (
            <p className="text-sm text-coral" role="alert">
              {submitError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children, as = "label" }: { label: string; children: React.ReactNode; as?: "label" | "div" }) {
  const Tag = as;
  return (
    <Tag className="grid gap-2">
      <span className="text-[0.9rem] text-muted">{label}</span>
      {children}
    </Tag>
  );
}
