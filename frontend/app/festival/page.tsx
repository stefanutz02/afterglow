"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { Segmented } from "@/components/Segmented";
import { Rich, useLang } from "@/lib/i18n";
import { ApiError, PRESET_IDS, PRESET_NAMES } from "@/lib/api";
import {
  AFTERMOVIE_LENGTHS, CATEGORY_KINDS, REEL_LENGTHS, VIBES, adminLink, analyzeEvent, attendeeLink, closeEvent, createEvent, createRenders,
  crowdUrl, deleteEvent, deleteRender, eventStatus, forgetEvent, getAdmin, getMusic, importCsv, keyFor, listRenders, patchClip, patchEvent,
  rememberEvent, renderFile, reopenEvent, savedEvents, uploadTrack,
  type AdminEvent, type Category, type CategoryKind, type Render, type SavedEvent, type Track, type Vibe,
} from "@/lib/crowd";

const BUSY = ["queued", "processing"];

export default function FestivalPage() {
  return (
    <Suspense>
      <Festival />
    </Suspense>
  );
}

function Festival() {
  const id = useSearchParams().get("e");
  return <div className="pt-12 pb-6 sm:pt-16">{id ? <Dashboard id={id} /> : <Create />}</div>;
}

function Head({ title, kicker, children }: { title: string; kicker: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <p className="kicker">{kicker}</p>
        <h1 className="display mt-4 text-[clamp(2.3rem,4.6vw,3.8rem)]">
          <Rich text={title} />
        </h1>
      </div>
      {children}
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

const errText = (e: unknown, fallback: string) => (e instanceof ApiError && e.detail ? e.detail : fallback);

// ---------- 1. crearea ----------

function Create() {
  const { t } = useLang();
  const c = t.crowd;
  const [form, setForm] = useState({ name: "", date: "", city: "", description: "", language: 0, max_clips: 10 });
  const [cats, setCats] = useState<{ name: string; kind: CategoryKind; vibe: Category["vibe"] }[]>([]);
  const [draft, setDraft] = useState("");
  const [kind, setKind] = useState<CategoryKind>("artist");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<SavedEvent[]>([]);
  useEffect(() => setSaved(savedEvents()), []);

  function add(name: string, k: CategoryKind = kind) {
    const n = name.trim();
    if (!n || cats.some((x) => x.name.toLowerCase() === n.toLowerCase())) return;
    setCats([...cats, { name: n, kind: k, vibe: "auto" }]);
    setDraft("");
  }

  async function submit() {
    if (!form.name.trim()) return setError(c.name);
    if (!cats.length) return setError(c.needCategory);
    setBusy(true);
    setError("");
    try {
      const ev = await createEvent({ ...form, language: form.language ? "en" : "ro", categories: cats });
      rememberEvent({ id: ev.id, key: ev.admin_key, name: ev.name, at: new Date().toISOString() });
      location.href = `/festival/?e=${ev.id}#k=${ev.admin_key}`;
    } catch (e) {
      setError(errText(e, c.createFailed));
      setBusy(false);
    }
  }

  return (
    <>
      <Head kicker={c.kicker} title={c.title} />
      <p className="lead mt-6 max-w-[62ch]">{c.lead}</p>
      <ol className="num mt-6 flex flex-wrap gap-2 text-[0.72rem] tracking-[0.14em] uppercase text-muted">
        {c.steps.map((s, i) => (
          <li key={s} className="chip">
            0{i + 1} · {s}
          </li>
        ))}
      </ol>

      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)]">
        <section className="glass rounded-[28px] p-6 sm:p-9">
          <h2 className="title text-[1.35rem]">{c.about}</h2>
          <div className="mt-6 grid gap-5">
            <Field label={c.name}>
              <input className="field" value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={c.namePh} data-crowd-name />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label={c.date}>
                <input className="field" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} placeholder="09.07.2026" />
              </Field>
              <Field label={c.city}>
                <input className="field" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Costinești" />
              </Field>
            </div>
            <Field label={c.description}>
              <textarea className="field min-h-24 py-3" value={form.description} maxLength={600} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={c.descriptionPh} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={c.language} as="div">
                <Segmented id="crowd-lang" options={c.languages} value={form.language} onChange={(i) => setForm({ ...form, language: i })} />
              </Field>
              <Field label={c.maxClips} as="div">
                <Segmented id="crowd-max" options={["3", "5", "10"]} value={[3, 5, 10].indexOf(form.max_clips)} onChange={(i) => setForm({ ...form, max_clips: [3, 5, 10][i] })} />
              </Field>
            </div>
          </div>
        </section>

        <section className="glass flex flex-col rounded-[28px] p-6 sm:p-9">
          <h2 className="title text-[1.35rem]">{c.categories}</h2>
          <p className="mt-2 text-sm text-muted">{c.categoriesHint}</p>
          <div className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <input
              className="field"
              value={draft}
              maxLength={60}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add(draft))}
              placeholder={c.categoryPh}
              data-crowd-category
            />
            <select className="field" value={kind} onChange={(e) => setKind(e.target.value as CategoryKind)} aria-label={c.categories}>
              {CATEGORY_KINDS.map((k) => (
                <option key={k} value={k}>{c.kinds[k]}</option>
              ))}
            </select>
            <button type="button" className="btn btn-ghost" onClick={() => add(draft)}>
              {c.addCategory}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {c.suggestions.filter((s) => !cats.some((x) => x.name === s)).map((s, i) => (
              <button key={s} type="button" className="chip hover:text-ink" onClick={() => add(s, i < 3 ? "artist" : "zona")}>
                + {s}
              </button>
            ))}
          </div>
          <ul className="mt-6 grid gap-2">
            <AnimatePresence initial={false}>
              {cats.map((x, i) => (
                <motion.li key={x.name} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="inset-tint flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
                  <span className="num text-xs text-muted">{String(i + 1).padStart(2, "0")}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{x.name}</span>
                  <span className="chip">{c.kinds[x.kind]}</span>
                  <select
                    className="rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-sm"
                    value={x.vibe}
                    onChange={(e) => setCats(cats.map((y, j) => (j === i ? { ...y, vibe: e.target.value as Category["vibe"] } : y)))}
                    aria-label={c.music}
                  >
                    {["auto", ...VIBES, "original"].map((v) => (
                      <option key={v} value={v}>{c.vibes[v]}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => setCats(cats.filter((_, j) => j !== i))} aria-label={c.remove} className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-white/5 hover:text-ink">
                    <Icon name="close" size={14} />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <div className="mt-auto flex flex-wrap items-center gap-4 pt-8">
            <button type="button" className="btn btn-primary" onClick={submit} disabled={busy} data-crowd-create>
              {busy ? c.creating : c.create} <Icon name="arrow" size={16} className="arrow" />
            </button>
            {error && <span className="text-sm text-coral">{error}</span>}
          </div>
        </section>
      </div>

      {saved.length > 0 && (
        <section className="glass mt-6 rounded-[28px] p-6 sm:p-9">
          <h2 className="title text-[1.2rem]">{c.mine}</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {saved.map((s) => (
              <li key={s.id}>
                <a href={`/festival/?e=${s.id}`} className="inset-tint inset-hover flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
                  <span className="truncate">{s.name}</span>
                  <Icon name="arrow" size={16} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

// ---------- 2. panoul organizatorului ----------

function useCopy() {
  const [done, setDone] = useState("");
  return {
    done,
    copy: (what: string, text: string) => {
      navigator.clipboard?.writeText(text);
      setDone(what);
      setTimeout(() => setDone(""), 1600);
    },
  };
}

function Dashboard({ id }: { id: string }) {
  const { t } = useLang();
  const c = t.crowd;
  const [key, setKey] = useState("");
  const [ev, setEv] = useState<AdminEvent | null>(null);
  const [renders, setRenders] = useState<Render[]>([]);
  const [error, setError] = useState("");
  const [action, setAction] = useState("");

  useEffect(() => {
    const fromHash = new URLSearchParams(location.hash.slice(1)).get("k");
    const k = fromHash || keyFor(id);
    if (fromHash) history.replaceState(null, "", `/festival/?e=${id}`); // cheia nu rămâne în bara de adrese
    if (!k) setError(c.badKey);
    setKey(k);
  }, [id, c.badKey]);

  const refresh = useCallback(async () => {
    if (!key) return;
    try {
      const [e, r] = await Promise.all([getAdmin(id, key), listRenders(id, key)]);
      setEv(e);
      setRenders(r);
      rememberEvent({ id, key, name: e.name, at: new Date().toISOString() });
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? c.notFound : e instanceof ApiError && e.status === 403 ? c.badKey : errText(e, c.failed2));
    }
  }, [id, key, c]);

  const busyJob = !!ev?.job && BUSY.includes(ev.job.status);
  const pending = renders.some((r) => BUSY.includes(r.status));
  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    const timer = setInterval(refresh, busyJob || pending ? 1500 : 12000);
    return () => clearInterval(timer);
  }, [refresh, busyJob, pending]);

  async function run(name: string, fn: () => Promise<unknown>) {
    setAction(name);
    try {
      await fn();
      await refresh();
    } catch (e) {
      alert(errText(e, c.failed2));
    } finally {
      setAction("");
    }
  }

  if (error)
    return (
      <div className="glass mx-auto max-w-xl rounded-[28px] p-9 text-center">
        <p className="title text-xl">{error}</p>
        <a href="/festival/" className="btn btn-ghost mt-6">{c.create}</a>
      </div>
    );
  if (!ev) return <div className="h-[60vh]" />;

  return (
    <>
      <Head kicker={[c.kicker, ev.date, ev.city].filter(Boolean).join(" · ")} title={ev.name}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`chip ${ev.status === "open" ? "text-ok" : ""}`} data-crowd-status={ev.status}>
            <span className={`h-2 w-2 rounded-full ${ev.status === "open" ? "bg-ok" : "bg-muted"}`} /> {c.status[ev.status]}
          </span>
          <span className="chip num">{c.stats(ev.clips.filter((x) => !x.hidden).length, ev.contributors)}</span>
        </div>
      </Head>

      <Steps ev={ev} renders={renders} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-6">
          <Links id={id} k={key} />
          <Tickets ev={ev} k={key} onDone={refresh} />
          <Stage ev={ev} action={action} busy={busyJob} run={run} k={key} />
        </div>
        <div className="grid min-w-0 grid-cols-1 content-start gap-6">
          <Generate ev={ev} k={key} locked={!ev.analysis || busyJob} onDone={refresh} />
          <Library id={id} k={key} ev={ev} renders={renders} onDone={refresh} />
        </div>
      </div>

      <Clips ev={ev} k={key} onDone={refresh} />

      <div className="mt-10 flex justify-end">
        <button
          type="button"
          className="text-sm text-muted underline-offset-4 hover:text-coral hover:underline"
          onClick={() => confirm(c.confirmDelete) && run("delete", async () => {
            await deleteEvent(id, key);
            forgetEvent(id);
            location.href = "/festival/";
          })}
        >
          {c.deleteEvent}
        </button>
      </div>
    </>
  );
}

/** Cei 4 pași ai organizatorului, cu cel curent evidențiat: ce urmează e mereu clar. */
function Steps({ ev, renders }: { ev: AdminEvent; renders: Render[] }) {
  const { t } = useLang();
  const c = t.crowd;
  const done = [ev.attendees > 0, ev.clips.some((x) => !x.hidden), !!ev.analysis, renders.some((r) => r.status === "done")];
  const current = done.findIndex((x) => !x);
  return (
    <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-steps>
      {c.todo.map(([title, hint], i) => (
        <li key={title} className={`glass flex gap-3 rounded-[20px] p-4 ${i === current ? "ring-1 ring-amber/60" : ""}`}>
          <span className={`num grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm ${done[i] ? "bg-ok/20 text-ok" : i === current ? "bg-amber text-black" : "bg-white/10 text-muted"}`}>
            {done[i] ? <Icon name="check" size={15} /> : i + 1}
          </span>
          <span className="min-w-0">
            <span className={`block text-[0.95rem] ${done[i] ? "text-muted line-through decoration-white/20" : ""}`}>{title}</span>
            <span className="block text-[0.78rem] text-muted">{hint}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function Links({ id, k }: { id: string; k: string }) {
  const { t } = useLang();
  const c = t.crowd;
  const { done, copy } = useCopy();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(location.origin), []);
  const rows = [
    { what: "share", title: c.shareTitle, hint: c.shareHint, url: origin ? attendeeLink(id) : "" },
    { what: "admin", title: c.adminTitle, hint: c.adminHint, url: origin ? adminLink(id, k) : "" },
  ];
  return (
    <section className="glass rounded-[28px] p-6 sm:p-8">
      {rows.map((r, i) => (
        <div key={r.what} className={i ? "mt-6 border-t border-white/[0.06] pt-6" : ""}>
          <h2 className="title text-[1.1rem]">{r.title}</h2>
          <p className="mt-1 text-sm text-muted">{r.hint}</p>
          <div className="mt-3 flex items-center gap-2">
            <code className={`num inset-tint min-w-0 flex-1 truncate rounded-xl px-3 py-2.5 text-[0.8rem] ${r.what === "admin" ? "blur-[3px] hover:blur-0 transition" : ""}`} data-link={r.what}>
              {r.url}
            </code>
            <button type="button" className="btn btn-ghost !min-h-10 !px-4 text-sm" onClick={() => copy(r.what, r.url)}>
              <Icon name={done === r.what ? "check" : "copy"} size={15} /> {done === r.what ? c.copied : c.copy}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Tickets({ ev, k, onDone }: { ev: AdminEvent; k: string; onDone: () => void }) {
  const { t } = useLang();
  const c = t.crowd;
  const input = useRef<HTMLInputElement>(null);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [showApi, setShowApi] = useState(false);
  const api = `curl -X POST ${crowdUrl(`/api/events/${ev.id}/attendees`)} \\\n  -H "Authorization: Bearer <cheia>" -H "Content-Type: application/json" \\\n  -d '{"attendees":[{"ticket":"4006381333931","email":"ana@example.com"}]}'`;

  async function onFile(file?: File) {
    if (!file) return;
    setBusy(true);
    setMsg("");
    try {
      setMsg(c.imported(await importCsv(ev.id, k, file, replace)));
      onDone();
    } catch (e) {
      setMsg(errText(e, c.failed2));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <section className="glass rounded-[28px] p-6 sm:p-8">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="title text-[1.1rem]">{c.tickets}</h2>
        <span className="num text-sm text-muted" data-attendees={ev.attendees}>{c.attendees(ev.attendees, ev.logged_in)}</span>
      </div>
      <p className="mt-1 text-sm text-muted">{c.ticketsHint}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <input ref={input} type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        <button type="button" className="btn btn-primary !min-h-11 !px-5 text-[0.92rem]" disabled={busy} onClick={() => input.current?.click()}>
          <Icon name="up" size={16} /> {busy ? c.importing : c.importCsv}
        </button>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="accent-amber" /> {c.replace}
        </label>
        <a
          className="text-sm text-muted underline underline-offset-4 hover:text-ink"
          download="bilete-exemplu.csv"
          href={`data:text/csv;charset=utf-8,${encodeURIComponent("ticket,email\nAB-1234-5678,ana@example.com\n4006381333931,ion@example.com\n")}`}
          data-sample-csv
        >
          {c.sampleCsv}
        </a>
      </div>
      {msg && <p className="num mt-3 text-sm text-ok">{msg}</p>}
      <button type="button" className="mt-4 flex items-center gap-1 text-sm text-muted hover:text-ink" onClick={() => setShowApi(!showApi)}>
        {c.apiTitle} <Icon name="chevron" size={14} className={showApi ? "rotate-180" : ""} />
      </button>
      {showApi && (
        <div className="mt-2">
          <p className="text-sm text-muted">{c.apiHint}</p>
          <pre className="num inset-tint mt-2 overflow-x-auto rounded-xl p-3 text-[0.72rem] leading-relaxed">{api}</pre>
        </div>
      )}
    </section>
  );
}

function Stage({ ev, action, busy, run, k }: { ev: AdminEvent; action: string; busy: boolean; run: (n: string, fn: () => Promise<unknown>) => void; k: string }) {
  const { t } = useLang();
  const c = t.crowd;
  const steps = ["preprocess", "audio", "vision", "moments"];
  const job = ev.job;
  const step = job ? Math.max(0, steps.indexOf(job.step)) : 0;
  const pct = busy && job ? Math.round(((step + (job.status === "processing" ? job.progress : 0)) / steps.length) * 100) : 0;
  return (
    <section className="glass rounded-[28px] p-6 sm:p-8" data-stage>
      {ev.status === "open" ? (
        <>
          <p className="text-sm text-muted">{c.closeHint}</p>
          <button type="button" className="btn btn-primary mt-4" disabled={!!action || ev.clips.length === 0} onClick={() => run("close", () => closeEvent(ev.id, k))} data-crowd-close>
            {c.close} <Icon name="arrow" size={16} className="arrow" />
          </button>
        </>
      ) : busy ? (
        <div>
          <div className="flex items-baseline justify-between">
            <p className="title text-[1.05rem]">{c.analyzing}</p>
            <span className="num text-sm text-muted">{pct}%</span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <motion.div className="h-full bg-gradient-to-r from-amber to-coral" animate={{ width: `${pct}%` }} transition={{ duration: 0.6 }} />
          </div>
          <p className="num mt-2 text-xs text-muted">{t.processing.steps[[0, 1, 2, 2][step]][0]}</p>
        </div>
      ) : (
        <>
          {ev.analysis && <p className="num text-sm text-ok" data-analysis>{c.analysis(ev.analysis)}</p>}
          {job?.status === "error" && <p className="text-sm text-coral">{c.analysisFailed} {job.error}</p>}
          {ev.stale && <p className="mt-2 text-sm text-amber">{c.stale}</p>}
          <div className="mt-4 flex flex-wrap gap-3">
            {(ev.stale || !ev.analysis) && (
              <button type="button" className="btn btn-primary !min-h-11 !px-5 text-[0.92rem]" disabled={!!action} onClick={() => run("analyze", () => analyzeEvent(ev.id, k))}>
                <Icon name="retry" size={15} /> {c.reanalyze}
              </button>
            )}
            <button type="button" className="btn btn-ghost !min-h-11 !px-5 text-[0.92rem]" disabled={!!action} onClick={() => run("reopen", () => reopenEvent(ev.id, k))}>
              {c.reopen}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function Generate({ ev, k, locked, onDone }: { ev: AdminEvent; k: string; locked: boolean; onDone: () => void }) {
  const { t } = useLang();
  const c = t.crowd;
  const [kind, setKind] = useState(0);
  const [category, setCategory] = useState("");
  const [variants, setVariants] = useState(3);
  const [preset, setPreset] = useState("auto");
  const [length, setLength] = useState(0);
  const [movieLength, setMovieLength] = useState(90);
  const [musicChoice, setMusic] = useState("auto");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [busy, setBusy] = useState(false);
  const [trackBusy, setTrackBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const own = useRef<HTMLInputElement>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState("");

  useEffect(() => {
    getMusic().then((m) => setTracks(m.tracks)).catch(() => {});
    return () => player.current?.pause();
  }, []);

  const chosen = useMemo(() => [...ev.music, ...tracks].find((x) => x.id === musicChoice), [ev.music, tracks, musicChoice]);

  function listen(tr: Track) {
    player.current?.pause();
    if (playing === tr.id || !tr.url) return setPlaying("");
    player.current = new Audio(tr.url);
    player.current.volume = 0.6;
    player.current.play().catch(() => {});
    player.current.onended = () => setPlaying("");
    setPlaying(tr.id);
  }

  async function go() {
    setBusy(true);
    setMsg("");
    try {
      await createRenders(ev.id, k, {
        kind: kind ? "aftermovie" : "reel", category: kind ? "" : category, variants: kind ? 1 : variants, preset, length: kind ? movieLength : length, music: musicChoice,
      });
      onDone();
    } catch (e) {
      setMsg(errText(e, c.failed2));
    } finally {
      setBusy(false);
    }
  }

  async function onTrack(file?: File) {
    if (!file) return;
    setTrackBusy(true);
    try {
      const tr = await uploadTrack(ev.id, k, file, "house");
      setMusic(tr.id);
      onDone();
    } catch (e) {
      setMsg(errText(e, c.failed2));
    } finally {
      setTrackBusy(false);
      if (own.current) own.current.value = "";
    }
  }

  return (
    <section className={`glass rounded-[28px] p-6 sm:p-8 ${locked ? "opacity-70" : ""}`} data-generate>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="title text-[1.35rem]">{c.generate}</h2>
        <Segmented id="crowd-kind" className="w-full sm:w-auto sm:min-w-[320px]" options={c.kind} value={kind} onChange={setKind} />
      </div>
      <p className="mt-2 text-sm text-muted">{locked ? c.generateLocked : c.kindHint[kind]}</p>

      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        {kind === 0 && (
          <Field label={c.category}>
            <select className="field" value={category} onChange={(e) => setCategory(e.target.value)} data-gen-category>
              <option value="">{c.wholeEvent}</option>
              {ev.categories.map((x) => (
                <option key={x.id} value={x.id} disabled={!x.clips}>
                  {x.name} ({x.clips ?? 0})
                </option>
              ))}
            </select>
          </Field>
        )}
        {kind === 0 ? (
          <Field label={c.variants} as="div">
            <Segmented id="crowd-variants" options={["1", "2", "3", "4", "6"]} value={[1, 2, 3, 4, 6].indexOf(variants)} onChange={(i) => setVariants([1, 2, 3, 4, 6][i])} />
          </Field>
        ) : (
          <Field label={c.length} as="div">
            <Segmented id="crowd-movie-len" options={AFTERMOVIE_LENGTHS.map((s) => `${s / 60 >= 1 && s % 60 === 0 ? `${s / 60} min` : `${s} s`}`)} value={AFTERMOVIE_LENGTHS.indexOf(movieLength as never)} onChange={(i) => setMovieLength(AFTERMOVIE_LENGTHS[i])} />
          </Field>
        )}
        <Field label={c.preset}>
          <select className="field" value={preset} onChange={(e) => setPreset(e.target.value)}>
            <option value="auto">{kind ? "Mainstage" : c.presetAuto}</option>
            {PRESET_IDS.filter((p) => !kind || p !== "mainstage").map((p) => (
              <option key={p} value={p}>{PRESET_NAMES[p]}</option>
            ))}
          </select>
        </Field>
        {kind === 0 && (
          <Field label={c.length}>
            <select className="field" value={length} onChange={(e) => setLength(Number(e.target.value))}>
              {REEL_LENGTHS.map((s) => (
                <option key={s} value={s}>{s ? `${s} s` : c.lengthAuto}</option>
              ))}
            </select>
          </Field>
        )}
        <Field label={c.music}>
          <select className="field" value={musicChoice} onChange={(e) => setMusic(e.target.value)} data-gen-music>
            <option value="auto">{c.musicAuto}</option>
            <option value="original">{c.musicOriginal}</option>
            <optgroup label={c.musicVibe}>
              {VIBES.map((v) => (
                <option key={v} value={`vibe:${v}`}>{c.vibes[v]}</option>
              ))}
            </optgroup>
            {ev.music.length > 0 && (
              <optgroup label={c.musicOwn}>
                {ev.music.map((tr) => (
                  <option key={tr.id} value={tr.id}>{tr.title}</option>
                ))}
              </optgroup>
            )}
            {VIBES.map((v) => (
              <optgroup key={v} label={`${c.musicTrack} · ${c.vibes[v]}`}>
                {tracks.filter((tr) => tr.vibe === v).map((tr) => (
                  <option key={tr.id} value={tr.id}>{tr.title} · {tr.artist} · {Math.round(tr.bpm)} BPM</option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.8rem] text-muted">
        {chosen?.url && (
          <button type="button" className="flex items-center gap-1.5 text-ink hover:text-amber" onClick={() => listen(chosen)}>
            <Icon name={playing === chosen.id ? "pause" : "play"} size={14} /> {c.listen}: {chosen.title}
          </button>
        )}
        <span>{musicChoice === "original" ? c.originalHint : c.musicHint}</span>
        <input ref={own} type="file" accept="audio/*" hidden onChange={(e) => onTrack(e.target.files?.[0])} />
        <button type="button" className="underline underline-offset-4 hover:text-ink" onClick={() => own.current?.click()} disabled={trackBusy} title={c.ownTrackHint}>
          {trackBusy ? c.uploadingTrack : c.ownTrack}
        </button>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button type="button" className="btn btn-primary" disabled={locked || busy} onClick={go} data-crowd-generate>
          {busy ? c.generating : c.generateBtn(kind ? 1 : variants)} <Icon name="arrow" size={16} className="arrow" />
        </button>
        {msg && <span className="text-sm text-coral">{msg}</span>}
      </div>
    </section>
  );
}

function Library({ id, k, ev, renders, onDone }: { id: string; k: string; ev: AdminEvent; renders: Render[]; onDone: () => void }) {
  const { t } = useLang();
  const c = t.crowd;
  const cat = (cid: string) => ev.categories.find((x) => x.id === cid)?.name;
  return (
    <section className="glass rounded-[28px] p-6 sm:p-8" data-library>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="title text-[1.35rem]">
          {c.library} <span className="num ml-1 text-base font-normal text-muted">{renders.length}</span>
        </h2>
        <p className="text-sm text-muted">{c.libraryHint}</p>
      </div>
      {renders.length === 0 ? (
        <p className="mt-6 text-sm text-muted">{c.libraryEmpty}</p>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3">
          {renders.map((r) => {
            const wide = r.kind === "aftermovie";
            return (
              <li key={r.id} className={`inset-tint flex flex-col overflow-hidden rounded-[20px] ${wide ? "col-span-2 md:col-span-3" : ""}`} data-render={r.status}>
                <div className={`relative bg-black/40 ${wide ? "aspect-video" : "aspect-[9/16]"}`}>
                  {r.status === "done" && r.file ? (
                    <video src={renderFile(id, r.file)} poster={r.poster ? renderFile(id, r.poster) : undefined} controls preload="none" playsInline className="absolute inset-0 h-full w-full object-cover" />
                  ) : (
                    <div className="absolute inset-0 grid place-items-center p-4 text-center">
                      {r.status === "error" ? (
                        <p className="text-sm text-coral">{c.failed}: {r.error}</p>
                      ) : (
                        <div className="w-full max-w-[160px]">
                          <p className="text-sm">{r.status === "queued" ? c.queued : c.rendering}</p>
                          <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/10">
                            <div className="h-full bg-gradient-to-r from-amber to-coral transition-[width] duration-700" style={{ width: `${Math.round(r.progress * 100)}%` }} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="grid gap-1 p-3 text-[0.8rem]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-ink">
                      {wide ? c.kind[1] : `${cat(r.category) ?? c.wholeEvent} · ${c.variant(r.variant)}`}
                    </span>
                    {r.duration && <span className="num text-muted">{Math.round(r.duration)} s</span>}
                  </div>
                  {r.status === "done" && (
                    <>
                      <span className="text-muted">
                        {r.preset_name || r.preset}
                        {r.track ? ` · ♪ ${r.track.title}${r.track.artist && r.track.source !== "organizator" ? ` (${r.track.artist})` : ""}` : ` · ${c.vibes.original}`}
                      </span>
                      {wide && r.chapters && (
                        <span className="text-muted">
                          {c.chapters}: {r.chapters.map((x) => `${x.chapter} (${x.title})`).join(" → ")}
                        </span>
                      )}
                      {r.clips !== undefined && <span className="num text-muted">{c.filmedBy(r.clips, r.contributors ?? 0)}</span>}
                    </>
                  )}
                  <div className="mt-1 flex gap-3">
                    {r.status === "done" && r.file && (
                      <a href={renderFile(id, r.file, true)} className="flex items-center gap-1 text-amber hover:underline">
                        <Icon name="down" size={14} /> {c.download}
                      </a>
                    )}
                    {r.status !== "processing" && (
                      <button type="button" className="text-muted hover:text-coral" onClick={() => deleteRender(id, k, r.id).then(onDone)}>
                        {c.remove}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-[0.75rem] text-muted">{t.ai.generated} · Made with Afterglow AI</p>
    </section>
  );
}

function Clips({ ev, k, onDone }: { ev: AdminEvent; k: string; onDone: () => void }) {
  const { t } = useLang();
  const c = t.crowd;
  const [filter, setFilter] = useState(0);
  const tabs = [c.allCategories, ...ev.categories.map((x) => `${x.name} · ${x.clips ?? 0}`)];
  const shown = filter ? ev.clips.filter((x) => x.category === ev.categories[filter - 1].id) : ev.clips;

  async function setVibe(cat: Category, vibe: string) {
    await patchEvent(ev.id, k, { categories: ev.categories.map((x) => (x.id === cat.id ? { ...x, vibe: vibe as Category["vibe"] } : x)) });
    onDone();
  }

  return (
    <section className="glass mt-6 rounded-[28px] p-6 sm:p-9" data-clips>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="title text-[1.35rem]">
          {c.clipsTitle} <span className="num ml-1 text-base font-normal text-muted">{ev.clips.length}</span>
        </h2>
        {filter > 0 && (
          <select className="rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-sm" value={ev.categories[filter - 1].vibe} onChange={(e) => setVibe(ev.categories[filter - 1], e.target.value)} aria-label={c.music}>
            {["auto", ...VIBES, "original"].map((v) => (
              <option key={v} value={v}>{c.vibes[v as Vibe]}</option>
            ))}
          </select>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {tabs.map((label, i) => (
          <button key={label} type="button" onClick={() => setFilter(i)} className={`chip ${filter === i ? "chip-hot" : "hover:text-ink"}`}>
            {label}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="mt-6 text-sm text-muted">{c.noClips}</p>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((x) => (
            <li key={x.id} className={`group relative overflow-hidden rounded-[18px] border border-white/10 ${x.hidden ? "opacity-40" : ""}`} data-clip={x.id}>
              <div className="relative aspect-[4/5] bg-black/40">
                <img src={crowdUrl(x.thumb_url)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                <span className="num absolute top-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[0.7rem] backdrop-blur">{Math.round(x.duration)} s</span>
                {x.hidden && <span className="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-[0.7rem]">{c.hiddenTag}</span>}
                <div className="absolute inset-x-2 bottom-2 grid gap-1.5 text-[0.72rem]">
                  <span className="num truncate text-muted">{c.from} {x.by === "organizator" ? c.organizer : x.by}</span>
                  <div className="flex gap-1.5">
                    <select
                      className="min-w-0 flex-1 rounded-full border border-white/10 bg-black/60 px-2 py-1"
                      value={x.category}
                      onChange={(e) => patchClip(ev.id, k, x.id, { category: e.target.value }).then(onDone)}
                      aria-label={c.category}
                    >
                      {ev.categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                      ))}
                    </select>
                    <button type="button" className="rounded-full border border-white/10 bg-black/60 px-2 py-1 hover:text-amber" onClick={() => patchClip(ev.id, k, x.id, { hidden: !x.hidden }).then(onDone)}>
                      {x.hidden ? c.show : c.hide}
                    </button>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
