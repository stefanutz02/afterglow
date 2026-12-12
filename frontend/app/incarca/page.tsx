"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "@/components/Icon";
import { Rich, useLang } from "@/lib/i18n";
import { ApiError } from "@/lib/api";
import { compressClip } from "@/lib/compress";
import { crowdUrl, deleteCrowdClip, getEvent, getMe, login, saveSession, sessionFor, uploadCrowdClip, type Me, type PublicEvent } from "@/lib/crowd";

const MAX_SECONDS = 60;

type Job = { id: string; name: string; category: string; phase: "compress" | "upload" | "error"; progress: number; error?: string };

export default function UploadPage() {
  return (
    <Suspense>
      <Upload />
    </Suspense>
  );
}

function duration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.src = url;
    v.onloadedmetadata = () => {
      resolve(v.duration);
      URL.revokeObjectURL(url);
    };
    v.onerror = () => resolve(0); // serverul verifică oricum cu ffprobe
  });
}

function Upload() {
  const { t } = useLang();
  const c = t.crowd;
  const j = c.join;
  const id = useSearchParams().get("e") || "";
  const [ev, setEv] = useState<PublicEvent | null>(null);
  const [missing, setMissing] = useState(false);
  const [token, setToken] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [ticket, setTicket] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!id) return setMissing(true);
    getEvent(id).then(setEv).catch(() => setMissing(true));
    setToken(sessionFor(id));
  }, [id]);

  const loadMe = useCallback(async () => {
    if (!token) return;
    try {
      setMe(await getMe(id, token));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        saveSession(id, "");
        setToken("");
      }
    }
  }, [id, token]);
  useEffect(() => {
    loadMe();
  }, [loadMe]);
  useEffect(() => {
    if (ev && !category && ev.categories.length) setCategory(ev.categories[0].id);
  }, [ev, category]);

  async function enter(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await login(id, ticket, email);
      saveSession(id, r.token);
      setToken(r.token);
      setMe(r);
    } catch (err) {
      setError(err instanceof ApiError && err.detail ? err.detail : c.failed2);
    } finally {
      setBusy(false);
    }
  }

  const used = (me?.clips.length ?? 0) + jobs.filter((x) => x.phase !== "error").length;
  const left = Math.max(0, (me?.max_clips ?? 0) - used);

  async function addFiles(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => /\.(mp4|mov)$/i.test(f.name) || f.type.startsWith("video/")).slice(0, left);
    const msgs: string[] = [];
    for (const file of list) {
      const d = await duration(file);
      if (d > MAX_SECONDS + 0.5) {
        msgs.push(j.tooLong(file.name));
        continue;
      }
      const job: Job = { id: crypto.randomUUID(), name: file.name, category, phase: "compress", progress: 0 };
      setJobs((all) => [...all, job]);
      const patch = (p: Partial<Job>) => setJobs((all) => all.map((x) => (x.id === job.id ? { ...x, ...p } : x)));
      try {
        const r = await compressClip(file, (p) => patch({ progress: p }));
        patch({ phase: "upload", progress: 0 });
        await uploadCrowdClip(id, token, job.category, r.file, (p) => patch({ progress: p }));
        setJobs((all) => all.filter((x) => x.id !== job.id));
        await loadMe();
      } catch (err) {
        patch({ phase: "error", error: err instanceof ApiError && err.detail ? err.detail : c.failed2 });
      }
    }
    setNotes(msgs);
  }

  if (missing)
    return (
      <div className="glass mx-auto mt-16 max-w-xl rounded-[28px] p-9 text-center">
        <p className="title text-xl">{c.notFound}</p>
      </div>
    );
  if (!ev) return <div className="h-[60vh]" />;

  const catName = (cid: string) => ev.categories.find((x) => x.id === cid)?.name ?? "";
  const closed = ev.status !== "open" || me?.status === "closed";

  return (
    <div className="mx-auto max-w-3xl pt-12 pb-6 sm:pt-16">
      <p className="kicker">{j.kicker} · {[ev.date, ev.city].filter(Boolean).join(" · ")}</p>
      <h1 className="display mt-4 text-[clamp(2.3rem,6vw,3.6rem)]">{ev.name}</h1>
      <p className="lead mt-3">
        <Rich text={j.title} />
      </p>
      {ev.description && <p className="mt-4 max-w-[60ch] text-muted">{ev.description}</p>}

      {!token ? (
        <form onSubmit={enter} className="glass mt-10 grid gap-5 rounded-[28px] p-6 sm:p-9" data-join>
          {closed && <p className="text-amber">{j.closed}</p>}
          <label className="grid gap-2">
            <span className="text-[0.9rem] text-muted">{j.ticket}</span>
            <input className="field num" value={ticket} onChange={(e) => setTicket(e.target.value)} placeholder={j.ticketPh} autoComplete="off" inputMode="text" required data-ticket />
          </label>
          <label className="grid gap-2">
            <span className="text-[0.9rem] text-muted">{j.email}</span>
            <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nume@exemplu.ro" autoComplete="email" required data-email />
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <button className="btn btn-primary" disabled={busy}>
              {busy ? j.entering : j.enter} <Icon name="arrow" size={16} className="arrow" />
            </button>
            {error && <span className="text-sm text-coral" data-join-error>{error}</span>}
          </div>
          <p className="text-[0.8rem] text-muted">{j.privacy}</p>
        </form>
      ) : (
        <section className="glass mt-10 rounded-[28px] p-6 sm:p-9" data-uploader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="chip num">{me?.label}</span>
            <button
              type="button"
              className="text-sm text-muted hover:text-ink"
              onClick={() => {
                saveSession(id, "");
                setToken("");
                setMe(null);
              }}
            >
              {j.logout}
            </button>
          </div>

          {closed ? (
            <p className="mt-6 text-amber">{j.closed}</p>
          ) : left === 0 && jobs.length === 0 ? (
            <p className="mt-6 text-ok">{j.full}</p>
          ) : (
            <>
              <h2 className="title mt-6 text-[1.25rem]">{j.pick}</h2>
              <div className="mt-3 flex flex-wrap gap-2" role="radiogroup">
                {ev.categories.map((x) => (
                  <button key={x.id} type="button" role="radio" aria-checked={category === x.id} onClick={() => setCategory(x.id)} className={`chip !py-2 !text-[0.92rem] ${category === x.id ? "chip-hot" : "hover:text-ink"}`} data-cat={x.id}>
                    {x.name}
                  </button>
                ))}
              </div>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  addFiles(e.dataTransfer.files);
                }}
                onClick={() => input.current?.click()}
                className={`mt-5 grid cursor-pointer place-items-center rounded-[22px] border border-dashed px-6 py-10 text-center transition ${dragging ? "border-amber bg-amber/5" : "border-white/15 hover:border-white/30"}`}
              >
                <Icon name="up" size={26} className="text-amber" />
                <p className="mt-3">{j.drop}</p>
                <p className="mt-1 text-sm text-muted">
                  {catName(category)} · {j.count(used, me?.max_clips ?? 0)}
                </p>
                <input ref={input} type="file" accept="video/mp4,video/quicktime,.mp4,.mov" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} data-file />
              </div>
              <p className="mt-2 text-[0.8rem] text-muted">{j.rules(me?.max_clips ?? 10)}</p>
            </>
          )}
          {notes.map((n) => (
            <p key={n} className="mt-2 text-sm text-coral">{n}</p>
          ))}

          <h2 className="title mt-8 text-[1.1rem]">
            {j.mine} <span className="num ml-1 text-sm font-normal text-muted">{j.count(me?.clips.length ?? 0, me?.max_clips ?? 0)}</span>
          </h2>
          {(me?.clips.length ?? 0) === 0 && jobs.length === 0 && <p className="mt-3 text-sm text-muted">{j.none}</p>}
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <AnimatePresence initial={false}>
              {jobs.map((x) => (
                <motion.li key={x.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="inset-tint grid aspect-[4/5] content-end rounded-[18px] p-3 text-[0.78rem]">
                  <span className="truncate">{x.name}</span>
                  <span className="text-muted">{catName(x.category)}</span>
                  {x.phase === "error" ? (
                    <span className="mt-1 text-coral">{x.error}</span>
                  ) : (
                    <>
                      <span className="num mt-1 text-muted">{x.phase === "compress" ? j.compress : j.upload} {Math.round(x.progress * 100)}%</span>
                      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full bg-gradient-to-r from-amber to-coral" style={{ width: `${Math.round(x.progress * 100)}%` }} />
                      </div>
                    </>
                  )}
                </motion.li>
              ))}
              {me?.clips.map((x) => (
                <motion.li key={x.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="relative aspect-[4/5] overflow-hidden rounded-[18px] border border-white/10" data-my-clip>
                  <img src={crowdUrl(x.thumb_url)} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                  <span className="absolute top-2 left-2 grid h-7 w-7 place-items-center rounded-full bg-ok/20 text-ok backdrop-blur"><Icon name="check" size={14} /></span>
                  {!closed && (
                    <button
                      type="button"
                      aria-label={c.remove}
                      onClick={() => deleteCrowdClip(id, token, x.id).then(loadMe)}
                      className="absolute top-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-black/55 backdrop-blur hover:bg-black/80"
                    >
                      <Icon name="close" size={13} />
                    </button>
                  )}
                  <div className="absolute inset-x-3 bottom-2 text-[0.75rem]">
                    <p className="truncate">{catName(x.category)}</p>
                    <p className="num text-muted">{Math.round(x.duration)} s</p>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <p className="mt-6 text-[0.75rem] text-muted">{j.ai}</p>
        </section>
      )}
    </div>
  );
}
