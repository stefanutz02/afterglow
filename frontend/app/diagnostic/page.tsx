"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { useLang, Rich } from "@/lib/i18n";
import {
  API_URL, ApiError, createProject, deleteClip, deleteProject, fileUrl, getAnalysis, getDiagnostics, getHealth, getProject, processAndWait, projectFile,
  getStatus, makeCover, makeWeek, reedit, rewriteTexts, syncClips, waitDone, DEMO_ID, quickPreview, PRESET_IDS, DEFAULT_STYLE, startProcessing, TAG_LABELS, uploadClip, type AudioClip, type FrameVision, type Moment, type Recap, type Reel, type Diagnostics, type PreparedClip, type ProjectInput, type ServerClip, type Status,
} from "@/lib/api";
import { Stagger, Item } from "@/components/Stagger";
import { compressClip } from "@/lib/compress";
import { EnergyCurve } from "@/components/EnergyCurve";
import { PRESET_SPECS } from "@/lib/presets";
import { exportZip } from "@/lib/exportKit";
import { readZip } from "@/lib/zip";
import { closeEvent, createEvent, createRenders, deleteEvent, eventStatus, getMe, getMusic, importAttendees, listRenders, login, renderFile, uploadCrowdClip, type Render } from "@/lib/crowd";
import { exportWeek } from "@/lib/exportKit";
import { updateContext } from "@/lib/api";
import { studioChat, studioCheck, studioPreview, studioRender, studioReset, type Plan } from "@/lib/studio";

const TESTS = ["health", "f1create", "f1get", "f1invalid", "f1missing", "f3empty", "f2txt", "f2corrupt", "f2compress", "f2upload", "f2thumb", "f3early", "f3run", "f3files", "f4audio", "f5vision", "f6moments", "f7reel", "f7edit", "f8recap", "f22context", "f9kit", "f9tone", "f11eta", "f12demo", "f7presets", "f7preview", "f7redo", "f7length", "f13cover", "f15subs", "f16zip", "f17sync", "f20studio", "f20chat", "f20render", "f21week", "f19event", "f19render", "f2delete", "cleanup"] as const;
type TestId = (typeof TESTS)[number];
type TestState = { status: "pending" | "running" | "ok" | "fail"; ms?: number; detail?: string };

const TEST_PROJECT: ProjectInput = { name: "Test diagnostic", artist: "", date: "", city: "", tickets: "https://example.com/bilete", language: "ro", tone: "energic", theme: "atmosfera" };

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 2 : 0)} MB`;
const since = (s: number) => (s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);

/** Trece doar dacă API-ul respinge cererea cu codul așteptat. */
async function expectStatus(p: Promise<unknown>, code: number) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError && e.status === code) return `${code} · ${e.detail}`;
    throw e;
  }
  throw new Error(`acceptat, trebuia ${code}`);
}

export default function DiagnosticPage() {
  const { t } = useLang();
  const [health, setHealth] = useState<{ ms: number; data: Record<string, unknown> } | null>(null);
  const [diag, setDiag] = useState<Diagnostics | null>(null);
  const [offline, setOffline] = useState(false);
  const [tests, setTests] = useState<Record<TestId, TestState>>(() => Object.fromEntries(TESTS.map((id) => [id, { status: "pending" }])) as Record<TestId, TestState>);
  const [running, setRunning] = useState(false);

  async function load() {
    const start = performance.now();
    try {
      const data = await getHealth();
      setHealth({ ms: Math.round(performance.now() - start), data });
      setDiag(await getDiagnostics());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function runAll() {
    setRunning(true);
    setTests(Object.fromEntries(TESTS.map((id) => [id, { status: "pending" }])) as Record<TestId, TestState>);
    const ctx: { id?: string; clip?: ServerClip; running?: Status[]; ev?: { id: string; key: string; cats: string[] }; studio?: Plan } = {};
    const need = <T,>(v: T | undefined): T => {
      if (v === undefined) throw new Error("depinde de un test anterior care a eșuat");
      return v;
    };

    const steps: Record<TestId, () => Promise<string>> = {
      health: async () => {
        const h = await getHealth();
        if (!h.ok) throw new Error("ok = false");
        return `v${h.version}`;
      },
      f1create: async () => {
        const p = await createProject(TEST_PROJECT);
        ctx.id = p.id;
        return `id ${p.id}`;
      },
      f1get: async () => {
        const p = await getProject(need(ctx.id));
        if (p.name !== TEST_PROJECT.name) throw new Error(`nume diferit: ${p.name}`);
        return `${p.name} · ${p.status}`;
      },
      f1invalid: () => expectStatus(createProject({ ...TEST_PROJECT, name: "   " }), 422),
      f1missing: () => expectStatus(getProject("nu-exista"), 404),
      f3empty: () => expectStatus(startProcessing(need(ctx.id)), 422),
      f2txt: () => expectStatus(uploadClip(need(ctx.id), new File(["salut"], "test.txt"), () => {}), 415),
      f2corrupt: () => expectStatus(uploadClip(need(ctx.id), new File([crypto.getRandomValues(new Uint8Array(20000))], "stricat.mp4"), () => {}), 422),
      f2compress: async () => {
        const blob = await (await fetch("/diag-test.mp4")).blob();
        const r = await compressClip(new File([blob], "diag-test.mp4", { type: "video/mp4" }), () => {}, true);
        // fără WebCodecs nu e o eroare: aplicația urcă originalul
        return r.compressed ? `${(blob.size / 1024).toFixed(0)} KB → ${(r.file.size / 1024).toFixed(0)} KB · WebCodecs · H.264 + AAC` : `se urcă originalul (${r.reason})`;
      },
      f2upload: async () => {
        const blob = await (await fetch("/diag-test.mp4")).blob();
        const c = await uploadClip(need(ctx.id), new File([blob], "diag-test.mp4", { type: "video/mp4" }), () => {});
        ctx.clip = c;
        return `${c.width}×${c.height} · ${c.duration} s · ${c.fps} fps · ${c.codec} · ${c.has_audio ? "audio" : "fără audio"}`;
      },
      f2thumb: async () => {
        const res = await fetch(fileUrl(need(ctx.clip).thumb_url));
        if (!res.ok || !res.headers.get("content-type")?.startsWith("image/")) throw new Error(`HTTP ${res.status}`);
        return `${((await res.blob()).size / 1024).toFixed(1)} KB jpeg`;
      },
      f3early: async () => {
        // F3 pornește pe server imediat după upload, nu la „Creează”
        for (let i = 0; i < 60; i++) {
          const c = (await getProject(need(ctx.id))).clips.find((x) => x.id === need(ctx.clip).id);
          if (c?.prepared) return `gata după ${(i * 0.5).toFixed(1)} s de la upload`;
          await new Promise((r) => setTimeout(r, 500));
        }
        throw new Error("clipul nu a fost pregătit în 30 s");
      },
      f3run: async () => {
        const s = await processAndWait(need(ctx.id));
        if (s.status !== "done") throw new Error(s.error || s.status);
        return `${s.elapsed_s} s pe server`;
      },
      f3files: async () => {
        const c = (await getAnalysis(need(ctx.id))).preprocess?.clips[need(ctx.clip).id];
        if (!c) throw new Error("lipsește din project.json");
        if (Math.min(c.width, c.height) !== 720 || c.fps !== 30) throw new Error(`${c.width}×${c.height} · ${c.fps} fps`);
        for (const rel of [c.video, c.audio, c.frames[0]]) {
          const res = await fetch(projectFile(need(ctx.id), rel), { method: "HEAD" });
          if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
        }
        return `${c.width}×${c.height} · ${c.fps} fps · ${c.frames.length} ${c.frames.length === 1 ? "cadru" : "cadre"} · wav ${(c.audio_bytes / 1024).toFixed(0)} KB`;
      },
      // diag-test.mp4: 3 s liniștit, apoi 3 s tare la 120 BPM → tempo ~120 și un drop la secunda 3
      f4audio: async () => {
        const a = (await getAnalysis(need(ctx.id))).audio;
        const c = a?.clips[need(ctx.clip).id];
        if (!a || !c) throw new Error("lipsește din project.json");
        const drop = c.drops[0]?.t;
        if (c.tempo < 100 || c.tempo > 140) throw new Error(`tempo ${c.tempo}, trebuia ~120`);
        if (drop === undefined || Math.abs(drop - 3) > 1) throw new Error(`drop la ${drop ?? "–"} s, trebuia la 3 s`);
        return `${Math.round(c.tempo)} BPM · ${c.beats.length} beat · drop la ${drop} s · ${c.energy.length} s de curbă · ${a.seconds} s`;
      },
      // cu cheie pe server, cadrele trebuie să fi trecut prin Gemini; fără cheie e acceptat scorul local
      f5vision: async () => {
        const v = (await getAnalysis(need(ctx.id))).vision;
        const frames = v?.frames.filter((f) => f.clip === need(ctx.clip).id) ?? [];
        if (!v || !frames.length) throw new Error("niciun cadru analizat");
        const keyOn = !!(await getDiagnostics()).config.gemini_key;
        if (keyOn && !v.gemini) throw new Error(v.errors[0] || "cheia e setată, dar Gemini nu a răspuns");
        const best = frames.reduce((a, b) => (b.score > a.score ? b : a));
        return `${frames.length} cadre · ${v.gemini ? `Gemini ${v.model} · ${v.requests} cereri` : "scor local (fără cheie)"} · max ${best.score}${best.tags.length ? ` (${best.tags.join(", ")})` : ""} · ${v.seconds} s`;
      },
      // momentele: în clip, aliniate la beat, sortate cronologic, scor 0–10
      f6moments: async () => {
        const a = await getAnalysis(need(ctx.id));
        const items = a.moments?.items ?? [];
        if (!items.length) throw new Error("niciun moment ales");
        const clip = a.audio!.clips[need(ctx.clip).id];
        for (const m of items) {
          if (m.start < 0 || m.end > clip.duration + 0.05 || m.end <= m.start) throw new Error(`interval greșit ${m.start}–${m.end}`);
          if (m.hype < 0 || m.hype > 10) throw new Error(`hype ${m.hype}`);
          const near = clip.beats.some((b) => Math.abs(b - m.start) < 0.6);
          if (near && !clip.beats.some((b) => Math.abs(b - m.start) < 0.01)) throw new Error(`${m.start} s nu e pe beat`);
        }
        const best = items.reduce((x, y) => (y.hype > x.hype ? y : x));
        return `${items.length} din ${a.moments!.candidates} candidați · cel mai bun ${best.hype} la ${best.start} s${best.drop ? " (drop)" : ""} · pe beat`;
      },
      // reel-ul: 720×1280, 30 fps, cu sunet, durata planificată, tăieturile pe beat-urile ancorei
      f7reel: async () => {
        const a = await getAnalysis(need(ctx.id));
        const r = a.reel;
        if (!r) throw new Error("reel-ul lipsește");
        if (r.width !== 720 || r.height !== 1280 || r.fps !== 30 || !r.has_audio) throw new Error(`${r.width}×${r.height} · ${r.fps} fps · audio ${r.has_audio}`);
        if (Math.abs(r.real_duration - r.duration) > 0.15) throw new Error(`durată ${r.real_duration} s, planificat ${r.duration} s`);
        const beats = a.audio!.clips[r.anchor].beats.map((b) => b - r.audio_start);
        const off = Math.max(...r.cuts.slice(1).map((c) => (beats.length ? Math.min(...beats.map((b) => Math.abs(b - c.at))) : 0)), 0);
        if (beats.length >= 4 && off > 0.04) throw new Error(`o tăietură e la ${Math.round(off * 1000)} ms de beat`);
        const res = await fetch(projectFile(need(ctx.id), r.file), { method: "HEAD" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return `${r.real_duration} s · ${r.cuts.length} tăieturi · max ${Math.round(off * 1000)} ms de beat · ${mb(r.bytes)} · randat în ${r.seconds} s`;
      },
      // editorul AI: cu cheie, montajul trebuie să vină de la Gemini; tăieturile tot pe beat, textele în clip
      f7edit: async () => {
        const a = await getAnalysis(need(ctx.id));
        const e = a.edit;
        if (!e) throw new Error("planul editorului lipsește");
        const keyOn = !!(await getDiagnostics()).config.gemini_key;
        if (keyOn && e.source !== "gemini") throw new Error(e.error || "cheia e setată, dar editul nu e de la Gemini");
        const late = e.texts.find((x) => x.end > e.duration + 0.05 || x.start >= x.end);
        if (late) throw new Error(`textul „${late.text}” e în afara clipului`);
        // regulile anti-slop, verificate pe plan
        const cuts = e.cuts.slice(1);
        const special = cuts.filter((c) => c.transition !== "cut" && c.transition !== "none").length;
        if (cuts.length && special > Math.floor(cuts.length / 4)) throw new Error(`${special} tranziții speciale din ${cuts.length}: sub 75% tăieturi seci`);
        if (e.cuts[0]?.fx.length) throw new Error("primul cadru are efecte");
        const offPeak = e.cuts.find((c) => c.fx.length && !c.peak);
        if (offPeak) throw new Error(`efecte în afara drop-ului, la ${offPeak.at} s`);
        const ids = e.cuts.filter((c) => c.kind !== "plate").map((c) => c.moment);
        if (new Set(ids).size !== ids.length) throw new Error("un moment apare de două ori");
        const fx = e.cuts.flatMap((c) => c.fx);
        return `${e.source} · preset ${e.preset}${e.choice === "auto" ? " (ales de AI)" : ""} · ${e.cuts.length} cadre · ${100 - Math.round((100 * special) / Math.max(1, cuts.length))}% tăieturi seci · ${e.texts.map((x) => `„${x.text}”`).join(", ") || "fără text"} · ${fx.length ? fx.join(", ") : "fără efecte"}`;
      },
      // galeria: presetele din frontend (lib/presets.ts) sunt aceleași ca pe server, iar fiecare are previzualizarea ei, sub 400 KB
      f7presets: async () => {
        const server = (await (await fetch(`${API_URL}/api/editor`)).json()).presets as { id: string; spec: Record<string, unknown> }[];
        const ids = server.map((p) => p.id);
        if (ids.join() !== PRESET_IDS.join()) throw new Error(`server: ${ids.join(", ")}`);
        for (const p of server) {
          const local = PRESET_SPECS[p.id as keyof typeof PRESET_SPECS] as Record<string, unknown>;
          const diff = Object.keys(p.spec).filter((k) => !["id", "name", "desc", "tags"].includes(k) && JSON.stringify(p.spec[k]) !== JSON.stringify(local[k]));
          if (diff.length) throw new Error(`${p.id}: lib/presets.ts e vechi (${diff.join(", ")})`);
        }
        let total = 0;
        for (const id of ids) {
          const r = await fetch(`/presets/${id}.mp4`, { cache: "no-store" });
          const size = (await r.blob()).size;
          if (!r.ok || size > 400_000) throw new Error(`${id}.mp4: HTTP ${r.status}, ${Math.round(size / 1000)} KB`);
          total += size;
        }
        return `${ids.length} preseturi la zi · previzualizări ${Math.round(total / 1000)} KB în total`;
      },
      // „Previzualizare rapidă”: primele 6 s la 360p, cu override-uri din „Personalizează”, fără să schimbe editul salvat
      f7preview: async () => {
        const before = (await getAnalysis(need(ctx.id))).edit?.version;
        const p = await quickPreview(need(ctx.id), { ...DEFAULT_STYLE, preset: "velocity", overrides: { grade: "natural", texts: ["Test 123"], fx_drop_only: false } });
        if (p.preset !== "velocity" || p.spec.grade !== "natural") throw new Error(`preset ${p.preset}, look ${p.spec.grade}`);
        if (p.texts[0] !== "Test 123") throw new Error(`textul „${p.texts[0]}”`);
        if (p.seconds > 20) throw new Error(`${p.seconds} s, peste 20 s`);
        const res = await fetch(projectFile(need(ctx.id), p.file), { method: "HEAD" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if ((await getAnalysis(need(ctx.id))).edit?.version !== before) throw new Error("previzualizarea a schimbat editul salvat");
        return `${p.preset_name} · ${p.cuts} cadre · „${p.texts[0]}” · ${p.seconds} s${p.reused_content ? " · conținut refolosit" : ""}`;
      },
      // „Editează din nou”: alt preset, aceeași analiză; presetul, look-ul și fontul cerute trebuie să ajungă în plan și în video
      f7redo: async () => {
        const before = (await getAnalysis(need(ctx.id))).edit?.version ?? 0;
        let s = await reedit(need(ctx.id), { ...DEFAULT_STYLE, preset: "cinematic", overrides: { grade: "cold_mono", font: "bebas" } });
        s = await waitDone(need(ctx.id), s, (x) => (ctx.running ??= []).push(x));
        if (s.status === "error") throw new Error(s.error);
        const a = await getAnalysis(need(ctx.id));
        const e = a.edit!;
        if (e.version !== before + 1) throw new Error(`versiunea ${e.version}, trebuia ${before + 1}`);
        if (e.preset !== "cinematic" || e.grade !== "cold_mono" || e.font !== "bebas") throw new Error(`preset ${e.preset}, look ${e.grade}, font ${e.font}`);
        if (Math.abs(a.reel!.real_duration - e.duration) > 0.15 || !a.recap) throw new Error("reel-ul sau recap-ul nu s-au refăcut");
        return `v${e.version} · Cinematic + alb-negru + Bebas · ${e.cuts.length} cadre · ${e.source} · ${a.reel!.seconds + (a.recap?.seconds ?? 0)} s randare`;
      },
      // recap-ul: același montaj, cu voce; subtitrările vin din whisper, pe aceeași durată ca reel-ul
      f8recap: async () => {
        const a = await getAnalysis(need(ctx.id));
        const r = a.recap;
        if (!r) throw new Error("recap-ul lipsește");
        if (r.width !== 720 || r.height !== 1280 || !r.has_audio) throw new Error(`${r.width}×${r.height} · audio ${r.has_audio}`);
        if (Math.abs(r.real_duration - a.reel!.duration) > 0.15) throw new Error(`durată ${r.real_duration} s, reel-ul are ${a.reel!.duration} s`);
        if (!r.lines.length || !r.words.length) throw new Error("fără voce sau fără subtitrări");
        const late = r.lines.find((l) => l.end > r.duration + 0.05);
        if (late) throw new Error(`replica „${late.text}” trece de final`);
        const keyOn = !!(await getDiagnostics()).config.gemini_key;
        if (keyOn && r.script.source !== "gemini") throw new Error(r.script.error || "cheia e setată, dar scriptul nu e de la Gemini");
        const res = await fetch(projectFile(need(ctx.id), r.file), { method: "HEAD" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return `${r.lines.length} replici · ${r.words.length} cuvinte (${r.words_source}) · script ${r.script.source} · ${r.tts.provider} · ${r.seconds} s`;
      },
      // F9: textele pe 3 rețele + 7 zile, în limitele rețelelor, cu link-ul de bilete
      f9kit: async () => {
        const [a, p] = await Promise.all([getAnalysis(need(ctx.id)), getProject(need(ctx.id))]);
        const k = a.kit;
        if (!k) throw new Error("kitul lipsește din project.json");
        const { tiktok, reels, shorts } = k.posts;
        if (!tiktok?.text || !reels?.text || !shorts?.text || !shorts.title) throw new Error("un text e gol");
        // `limit` vine de la server: textul la TikTok / Reels, titlul la Shorts (descrierea Shorts are 5000)
        const over = [["tiktok", tiktok.text, tiktok.limit], ["reels", reels.text, reels.limit], ["shorts title", shorts.title ?? "", shorts.limit], ["shorts", shorts.text, 5000]] as const;
        const bad = over.find(([, text, limit]) => text.length > limit);
        if (bad) throw new Error(`${bad[0]}: ${bad[1].length} > ${bad[2]} caractere`);
        if (k.calendar.length !== 7 || k.calendar.some((d) => !d.title || !d.image)) throw new Error(`${k.calendar.length} zile sau o zi fără titlu / imagine`);
        if (!p.tickets) throw new Error("proiectul de test nu are link de bilete");
        if (!shorts.text.includes(p.tickets)) throw new Error("link-ul de bilete lipsește de pe Shorts");
        const keyOn = !!(await getDiagnostics()).config.gemini_key;
        if (keyOn && k.source !== "gemini") throw new Error(k.error || "cheia e setată, dar textele nu sunt de la Gemini");
        return `${k.source} · ${tiktok.hashtags.length + reels.hashtags.length + shorts.hashtags.length} hashtag-uri · ${k.calendar[0].day}–${k.calendar[6].day} · ${k.seconds} s`;
      },
      // F14: rescriere cu alt ton, fără să atingă video-urile
      f9tone: async () => {
        const before = await getAnalysis(need(ctx.id));
        ctx.running = [];
        let s = await rewriteTexts(need(ctx.id), "amuzant");
        s = await waitDone(need(ctx.id), s, (x) => (ctx.running ??= []).push(x));
        if (s.status === "error") throw new Error(s.error);
        const a = await getAnalysis(need(ctx.id));
        if (a.kit?.tone !== "amuzant") throw new Error(`tonul ${a.kit?.tone}`);
        if (a.edit?.version !== before.edit?.version || a.reel?.bytes !== before.reel?.bytes) throw new Error("a refăcut și video-urile");
        return `ton amuzant · ${a.kit.source} · ${a.kit.seconds} s`;
      },
      // F11: statusul are pașii planificați și estimarea (null când nu rulează nimic)
      f11eta: async () => {
        // statusurile văzute cât rula rescrierea textelor (f9tone): estimarea trebuie să existe, iar planul = doar textele
        const seen = ctx.running ?? [];
        if (!seen.length) throw new Error("niciun status intermediar (rulează întâi f9tone)");
        const withEta = seen.filter((x) => typeof x.eta_s === "number" && Number.isFinite(x.eta_s) && x.eta_s >= 0);
        if (!withEta.length) throw new Error(`fără eta_s în timpul jobului: ${JSON.stringify(seen.at(-1))}`);
        const plan = (withEta.at(-1)!.planned ?? []).join(",");
        if (plan !== "texts") throw new Error(`pașii planificați pentru rescriere: „${plan}”, trebuia doar „texts”`);
        return `${seen.length} statusuri · eta ${withEta.map((x) => Math.round(x.eta_s!)).join(" → ")} s · plan: ${plan}`;
      },
      // F12: proiectul demo e static în site: trebuie să meargă fără server
      f12demo: async () => {
        const [p, a] = await Promise.all([getProject(DEMO_ID), getAnalysis(DEMO_ID)]);
        if (!a.reel || !a.recap || !a.moments?.items.length || !a.audio) throw new Error("demo incomplet (reel, recap, momente, audio)");
        const files = [a.reel.file, a.recap.file, a.reel.poster, a.moments.items[0].frame];
        const bad = (await Promise.all(files.map((f) => fetch(projectFile(DEMO_ID, f), { method: "HEAD" }).then((r) => (r.ok ? "" : f))))).filter(Boolean);
        if (bad.length) throw new Error(`lipsesc: ${bad.join(", ")}`);
        return `${p.name} · ${p.clips.length} clipuri · ${a.moments.items.length} momente · kit ${a.kit ? a.kit.source : "lipsă"}`;
      },
      // durata la alegere + eticheta AI oprită: reel-ul cerut de 15 s (cât permite cel mai lung clip)
      f7length: async () => {
        // 4 s: mai scurt decât clipul de test (6 s), deci altceva decât ar da durata automată (tot 6 s)
        let s = await reedit(need(ctx.id), { ...DEFAULT_STYLE, preset: "pov", length: 4, ai_label: false });
        s = await waitDone(need(ctx.id), s, (x) => (ctx.running ??= []).push(x));
        if (s.status === "error") throw new Error(s.error);
        const [a, p] = await Promise.all([getAnalysis(need(ctx.id)), getProject(need(ctx.id))]);
        const e = a.edit!;
        const longest = Math.max(...p.clips.map((c) => c.duration));
        const want = Math.min(4, longest);
        if (e.style.length !== 4 || e.style.ai_label !== false) throw new Error(`stilul salvat: ${JSON.stringify(e.style)}`);
        if (Math.abs(e.duration - want) > 0.6) throw new Error(`durata ${e.duration} s, trebuia ~${want} s`);
        return `${e.duration} s (cerut 4, cel mai lung clip ${longest.toFixed(1)} s) · fără etichetă`;
      },
      // F13: coperta există în ambele formate; refăcută cu alt cadru și alt titlu, păstrează alegerea
      f13cover: async () => {
        const a = await getAnalysis(need(ctx.id));
        const c = a.cover;
        if (!c?.files) throw new Error(c?.error || "coperta lipsește");
        for (const f of Object.values(c.files)) {
          const r = await fetch(projectFile(need(ctx.id), f), { method: "HEAD" });
          if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
        }
        const other = a.moments!.items.find((m) => m.id !== c.moment) ?? a.moments!.items[0];
        const n = await makeCover(need(ctx.id), other.id, "Test copertă");
        if (n.moment !== other.id || n.title !== "Test copertă" || n.auto) throw new Error(`moment ${n.moment}, titlu „${n.title}”, auto ${n.auto}`);
        const saved = (await getAnalysis(need(ctx.id))).cover;
        if (saved?.version !== n.version) throw new Error("coperta nouă nu e salvată în project.json");
        return `auto: momentul ${c.moment} · refăcută: ${n.moment} + „${n.title}” în ${n.seconds} s · 9:16 + 4:5`;
      },
      // F15: dacă se schimbă doar subtitrările, montajul rămâne (aceeași versiune), se reface doar recap-ul
      f15subs: async () => {
        const before = await getAnalysis(need(ctx.id));
        const style = { ...DEFAULT_STYLE, ...before.edit!.style, subtitles: "karaoke" as const };
        let s = await reedit(need(ctx.id), style);
        const plan = (s.planned ?? []).join(",");
        s = await waitDone(need(ctx.id), s);
        if (s.status === "error") throw new Error(s.error);
        const a = await getAnalysis(need(ctx.id));
        if (plan !== "recap") throw new Error(`pașii: „${plan}”, trebuia doar „recap”`);
        if (a.edit?.version !== before.edit?.version) throw new Error("a refăcut montajul");
        if (a.recap?.subtitles !== "karaoke" || a.edit?.style.subtitles !== "karaoke") throw new Error(`subtitrări ${a.recap?.subtitles}`);
        return `karaoke · doar recap-ul · ${a.recap.seconds} s · montajul v${a.edit.version} neschimbat`;
      },
      // F16: arhiva se face în browser și se poate citi înapoi: fiecare fișier cu CRC corect
      f16zip: async () => {
        const a = await getAnalysis(need(ctx.id));
        const { blob, entries } = await exportZip(need(ctx.id), a, TEST_PROJECT.name, { generated: "Generat cu AI", calTitle: "Calendar" });
        const read = await readZip(blob);
        const bad = read.filter((e) => !e.crcOk);
        if (bad.length || read.length !== entries.length) throw new Error(`${bad.length} fișiere stricate, ${read.length}/${entries.length} citite`);
        const want = ["video/hype-reel.mp4", "video/recap-voce.mp4", "coperta/coperta-9x16.jpg", "texte.txt", "calendar.ics", "momente.csv"];
        const missing = want.filter((w) => !read.some((e) => e.name.endsWith(w)));
        if (missing.length) throw new Error(`lipsesc: ${missing.join(", ")}`);
        return `${read.length} fișiere · ${mb(blob.size)} · CRC corect`;
      },
      // F17: același clip urcat a doua oară = două „telefoane” cu exact același sunet: trebuie găsite, cu decalaj ~0
      f17sync: async () => {
        const blob = await (await fetch("/diag-test.mp4")).blob();
        const copy = await uploadClip(need(ctx.id), new File([blob], "diag-test-2.mp4", { type: "video/mp4" }), () => {});
        try {
          for (let i = 0; i < 60 && !(await getProject(need(ctx.id))).clips.every((c) => c.prepared); i++) await new Promise((r) => setTimeout(r, 500));
          const r = await syncClips(need(ctx.id));
          const g = r.groups.find((x) => need(ctx.clip).id in x.offsets && copy.id in x.offsets);
          if (!g) throw new Error(`clipurile nu au fost recunoscute ca sincrone (${r.pairs.length} perechi)`);
          const off = Math.abs(g.offsets[copy.id] - g.offsets[need(ctx.clip).id]);
          if (off > 0.1) throw new Error(`decalaj ${off.toFixed(2)} s, trebuia 0`);
          return `grup de ${Object.keys(g.offsets).length} · decalaj ${off.toFixed(3)} s · corelație ${r.pairs[0]?.corr} · ${r.seconds} s`;
        } finally {
          await deleteClip(need(ctx.id), copy.id);
        }
      },
      // F20 Studio: planul modificat e validat de server (tăieturile pe beat, clip inexistent refuzat), previzualizarea reală iese
      f20studio: async () => {
        const a = await getAnalysis(need(ctx.id));
        const plan = { ...(a.edit as unknown as Plan) };
        if (plan.cuts.length < 2) throw new Error("montajul are un singur cadru");
        const moved = { ...plan, cuts: plan.cuts.map((c, i) => (i === 1 ? { ...c, at: c.at + 0.05 } : c)), texts: plan.texts.map((x, i) => (i === 0 ? { ...x, y: 0.62 } : x)), sub_y: 0.5 };
        const ok = await studioCheck(need(ctx.id), moved);
        const beat = ok.beats.some((b) => Math.abs(b - ok.cuts[1].at) < 0.04);
        if (!beat && Math.abs(ok.cuts[1].at - plan.cuts[1].at) > 0.1) throw new Error(`tăietura 2 la ${ok.cuts[1].at}, nu pe beat`);
        const sum = ok.cuts.reduce((x, c) => x + c.duration, 0) + (ok.card?.duration ?? 0);
        if (Math.abs(sum - ok.duration) > 0.05) throw new Error(`duratele însumate ${sum.toFixed(2)} ≠ ${ok.duration}`);
        if (ok.texts[0] && ok.texts[0].y !== 0.62) throw new Error(`textul nu s-a mutat (y ${ok.texts[0].y})`);
        await expectStatus(studioCheck(need(ctx.id), { ...plan, cuts: plan.cuts.map((c, i) => (i === 0 ? { ...c, moment: "zz", clip: "nu-exista" } : c)) }), 422);
        const p = await studioPreview(need(ctx.id), ok, 1);
        const head = await fetch(projectFile(need(ctx.id), p.file), { method: "HEAD" });
        if (!head.ok) throw new Error(`previzualizarea nu se descarcă (${head.status})`);
        ctx.studio = ok;
        return `${ok.cuts.length} cadre, validat · previzualizare ${p.duration} s în ${p.seconds} s`;
      },
      // Chatul: cu cheie Gemini aplică operații; fără cheie, răspunde prietenos cu 503 (editorul manual merge oricum)
      f20chat: async () => {
        try {
          const r = await studioChat(need(ctx.id), "pune ultimul cadru primul și mută textul mai jos", need(ctx.studio), []);
          return `AI: „${r.reply}” · ${r.done.length} modificări (${r.done.join("; ") || "-"})`;
        } catch (e) {
          if (e instanceof ApiError && e.status === 503) return `fără Gemini: ${e.detail}`;
          throw e;
        }
      },
      // Randarea din Studio: piesă din bibliotecă în locul sunetului filmat, se refac doar reel + recap, apoi înapoi la montajul AI
      f20render: async () => {
        const plan = need(ctx.studio);
        const track = (await getMusic()).tracks[0];
        const withMusic = await studioCheck(need(ctx.id), { ...plan, music: { track: track.id }, audio_start: null });
        let s = await studioRender(need(ctx.id), withMusic);
        s = await waitDone(need(ctx.id), s);
        if (s.status === "error") throw new Error(s.error);
        const a = await getAnalysis(need(ctx.id));
        const reel = a.reel as Reel & { manual?: boolean; music?: { track?: string } };
        if (!reel.manual || reel.music?.track !== track.id) throw new Error("reel-ul nu are modificările din Studio");
        s = await studioReset(need(ctx.id));
        s = await waitDone(need(ctx.id), s);
        if (s.status === "error") throw new Error(s.error);
        const back = (await getAnalysis(need(ctx.id))).reel as Reel & { manual?: boolean };
        if (back.manual) throw new Error("„Revino la montajul AI” n-a mers");
        return `„${track.title}” de la ${withMusic.audio_start} s · reel ${reel.real_duration} s · recap refăcut · înapoi la AI`;
      },
      // F22: ce fel de eveniment e (căutat pe web la procesare), apoi corectura organizatorului
      f22context: async () => {
        const before = (await getAnalysis(need(ctx.id))).context;
        if (!before?.kind || !before.summary) throw new Error("procesarea nu a făcut rezumatul evenimentului");
        const c = await updateContext(need(ctx.id), "Hackathon de 24 de ore despre AI pentru evenimente live, cu echipe și jurizare");
        if (c.kind !== "hackathon") throw new Error(`după corectură: ${c.kind_name}, trebuia hackathon`);
        if (/bilete|tickets/i.test(c.cta)) throw new Error(`îndemn de bilete la un hackathon: „${c.cta}”`);
        const saved = (await getAnalysis(need(ctx.id))).context;
        if (saved?.summary !== c.summary) throw new Error("corectura nu s-a salvat");
        return `${before.kind_name} → ${c.kind_name} · „${c.cta}” · ${c.source}${c.sources.length ? ` · ${c.sources.length} surse` : ""}${c.error ? ` · ${c.error}` : ""}`;
      },
      // F21: kitul pe 7 zile: un video diferit în fiecare zi, story-uri, textele pe platformă, ZIP-ul pe zile se citește înapoi
      f21week: async () => {
        await expectStatus(makeWeek(need(ctx.id), { start: "2030-01-07", platforms: [], tone: "energic", font: "", grade: "", accent: "" }), 422);
        let s = await makeWeek(need(ctx.id), { start: "2030-01-07", platforms: ["tiktok", "instagram"], tone: "energic", font: "anton", grade: "golden", accent: "#FF5A36" });
        s = await waitDone(need(ctx.id), s);
        if (s.status === "error") throw new Error(s.error);
        const w = (await getAnalysis(need(ctx.id))).week;
        if (!w || w.days.length !== 7) throw new Error(`${w?.days.length ?? 0} zile, trebuiau 7`);
        if (w.days[0].date !== "2030-01-07") throw new Error(`prima zi ${w.days[0].date}`);
        const videos = w.days.map((d) => d.items.find((i) => i.kind === "video"));
        if (videos.some((v) => !v || !v.files.length)) throw new Error(`zile fără video: ${videos.map((v, i) => (!v?.files.length ? i + 1 : "")).filter(Boolean).join(", ")}`);
        if (new Set(videos.map((v) => v!.asset)).size < 6) throw new Error("video-urile se repetă");
        const stories = w.days.filter((d) => d.items.some((i) => i.kind === "story")).length;
        if (stories !== 7) throw new Error(`${stories} story-uri, trebuiau 7 (Instagram e ales)`);
        const missing = videos.flatMap((v) => v!.posts).filter((p) => !p.caption || !p.hashtags?.length);
        if (missing.length) throw new Error(`${missing.length} postări fără text sau hashtag-uri`);
        if (videos.some((v) => v!.posts.length !== 2)) throw new Error("fiecare video trebuia pe TikTok + Instagram");
        const w2 = t.week;
        const { blob, entries } = await exportWeek(need(ctx.id), w, TEST_PROJECT.name, { generated: "Generat cu AI", day: w2.day, kinds: w2.kinds, assets: w2.assets, title: w2.title, caption: w2.caption, hashtags: w2.hashtags, alt: w2.alt, link: w2.link, file: w2.file, sticker: w2.sticker, storyText: w2.storyText, readme: w2.readme });
        const read = await readZip(blob);
        if (read.some((e) => !e.crcOk) || read.length !== entries.length) throw new Error("arhiva e stricată");
        const days = new Set(read.map((e) => e.name.split("/")[1]).filter((x) => x.startsWith("ziua-")));
        if (days.size !== 7 || !read.some((e) => e.name.endsWith("calendar.ics"))) throw new Error(`${days.size} foldere de zi`);
        const carousels = w.days.flatMap((d) => d.items).filter((i) => i.kind === "carousel").length;
        return `7 zile · ${new Set(videos.map((v) => v!.asset)).size} video-uri diferite · ${carousels} caruseluri · 7 story-uri · ZIP ${mb(blob.size)}, ${read.length} fișiere · texte ${w.source} · ${w.seconds} s`;
      },
      // F19: eveniment cu public, bilet fictiv (fără date reale), import prin API, un cod greșit e refuzat
      f19event: async () => {
        const e = await createEvent({
          name: "Test diagnostic festival", date: "", city: "", description: "", language: "ro", max_clips: 3,
          categories: [{ name: "Scena", kind: "artist", vibe: "house" }, { name: "Zona", kind: "zona", vibe: "chill" }],
        });
        ctx.ev = { id: e.id, key: e.admin_key, cats: e.categories.map((c) => c.id) };
        const imp = await importAttendees(e.id, e.admin_key, [{ ticket: "DIAG-0001-TEST", email: "diag@example.com" }, { ticket: "x", email: "fara-arond" }]);
        if (imp.added !== 1 || imp.skipped !== 1) throw new Error(`import: ${JSON.stringify(imp)}`);
        await expectStatus(login(e.id, "DIAG-0001-TEST", "altcineva@example.com"), 403);
        const me = await login(e.id, "diag 0001 test", " DIAG@example.com ");
        const blob = await (await fetch("/diag-test.mp4")).blob();
        for (const cat of ctx.ev.cats) await uploadCrowdClip(e.id, me.token, cat, new File([blob], "diag-test.mp4", { type: "video/mp4" }), () => {});
        await expectStatus(uploadCrowdClip(e.id, me.token, "nu-exista", new File([blob], "diag-test.mp4", { type: "video/mp4" }), () => {}), 422);
        const mine = await getMe(e.id, me.token);
        if (mine.clips.length !== 2) throw new Error(`${mine.clips.length} clipuri la participant, trebuia 2`);
        return `${e.id} · bilet ${me.label} · 2 clipuri în 2 categorii`;
      },
      f19render: async () => {
        const { id, key, cats } = need(ctx.ev);
        try {
          await closeEvent(id, key);
          for (let i = 0; ; i++) {
            const s = (await eventStatus(id, key)).job;
            if (s.status === "done") break;
            if (s.status === "error") throw new Error(`analiza: ${s.error}`);
            if (i > 300) throw new Error("analiza durează peste 5 min");
            await new Promise((r) => setTimeout(r, 1000));
          }
          await createRenders(id, key, { kind: "reel", category: cats[0], variants: 1, preset: "auto", length: 0, music: "vibe:house" });
          await createRenders(id, key, { kind: "aftermovie", category: "", variants: 1, preset: "auto", length: 60, music: "auto" });
          let list: Render[] = [];
          for (let i = 0; ; i++) {
            list = await listRenders(id, key);
            if (list.length === 2 && list.every((r) => r.status === "done" || r.status === "error")) break;
            if (i > 300) throw new Error("randările durează peste 10 min");
            await new Promise((r) => setTimeout(r, 2000));
          }
          const bad = list.find((r) => r.status === "error");
          if (bad) throw new Error(`${bad.kind}: ${bad.error}`);
          const reelR = list.find((r) => r.kind === "reel")!;
          const movie = list.find((r) => r.kind === "aftermovie")!;
          if (reelR.width !== 720 || reelR.height !== 1280) throw new Error(`reel ${reelR.width}×${reelR.height}`);
          if (movie.width !== 1280 || movie.height !== 720) throw new Error(`aftermovie ${movie.width}×${movie.height}`);
          if (!reelR.track?.license) throw new Error("reel-ul nu are piesă din bibliotecă");
          const head = await fetch(renderFile(id, movie.file!), { method: "HEAD" });
          if (!head.ok) throw new Error(`fișier ${head.status}`);
          return `reel ${reelR.duration} s pe „${reelR.track.title}” · aftermovie ${movie.duration} s, ${movie.chapters?.length} capitole`;
        } finally {
          await deleteEvent(id, key).catch(() => {});
        }
      },
      f2delete: async () => {
        await deleteClip(need(ctx.id), need(ctx.clip).id);
        const left = (await getProject(need(ctx.id))).clips.length;
        if (left !== 0) throw new Error(`${left} clipuri rămase`);
        return "0 clipuri rămase";
      },
      cleanup: async () => {
        await deleteProject(need(ctx.id));
        return await expectStatus(getProject(need(ctx.id)), 404);
      },
    };

    for (const id of TESTS) {
      setTests((all) => ({ ...all, [id]: { status: "running" } }));
      const start = performance.now();
      try {
        const detail = await steps[id]();
        setTests((all) => ({ ...all, [id]: { status: "ok", ms: Math.round(performance.now() - start), detail } }));
      } catch (e) {
        const detail = e instanceof ApiError ? (e.status ? `${e.status} · ${e.detail}` : "fără răspuns (rețea / CORS)") : String((e as Error).message);
        setTests((all) => ({ ...all, [id]: { status: "fail", ms: Math.round(performance.now() - start), detail } }));
      }
    }
    setRunning(false);
    load();
  }

  const passed = TESTS.filter((id) => tests[id].status === "ok").length;
  const failed = TESTS.filter((id) => tests[id].status === "fail").length;
  const origin = typeof window === "undefined" ? "" : location.origin;
  const corsOk = diag ? String(diag.config.frontend_origins).split(",").map((o) => o.trim()).includes(origin) : null;

  return (
    <div className="pt-12 pb-6 sm:pt-16">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="kicker">{t.diag.kicker}</p>
          <h1 className="display mt-4 text-[clamp(2.2rem,4.4vw,3.6rem)]">
            <Rich text={t.diag.title} />
          </h1>
          <p className="mt-4 max-w-2xl text-muted">{t.diag.lead}</p>
        </div>
        <div className="flex gap-3">
          <button onClick={load} className="btn btn-ghost">
            ↻ {t.diag.refresh}
          </button>
          <button onClick={runAll} disabled={running} className="btn btn-primary">
            {running ? t.diag.running : t.diag.runAll}
          </button>
        </div>
      </div>

      {offline && (
        <p className="mt-8 rounded-[16px] border border-coral/50 bg-coral/10 px-5 py-4 text-coral" role="alert">
          {t.diag.offline}
        </p>
      )}

      <Stagger className="mt-10 grid gap-6 lg:grid-cols-3">
        <Item className="glass rounded-[28px] p-6 sm:p-8">
          <Title text={t.diag.connection} state={offline ? false : health ? true : null} />
          <dl className="mt-4">
            <Row k={t.diag.apiUrl} v={API_URL.replace("https://", "")} />
            <Row k={t.diag.origin} v={origin.replace(/^https?:\/\//, "")} />
            <Row k={t.diag.latency} v={health ? `${health.ms} ms` : "–"} good={health ? health.ms < 400 : undefined} />
            <Row k={t.diag.version} v={health ? `v${health.data.version}` : "–"} />
            <Row k={t.diag.frontend} v={`v${process.env.NEXT_PUBLIC_VERSION}`} good={health ? health.data.version === process.env.NEXT_PUBLIC_VERSION : undefined} />
            <Row k={t.diag.uptime} v={diag ? since(diag.uptime_s) : "–"} />
            <Row k={t.diag.cors} v={corsOk === null ? "–" : corsOk ? t.diag.yes : t.diag.no} good={corsOk ?? undefined} />
          </dl>
        </Item>

        <Item className="glass rounded-[28px] p-6 sm:p-8">
          <Title text={t.diag.server} />
          <dl className="mt-4">
            <Row k={t.diag.cpus} v={diag?.server.cpus ?? "–"} />
            <Row k={t.diag.load} v={diag ? diag.server.load.join(" / ") : "–"} good={diag ? diag.server.load[0] < diag.server.cpus : undefined} />
            <Row
              k={t.diag.memory}
              v={diag?.server.memory_mb.total ? `${(diag.server.memory_mb.available! / 1024).toFixed(1)} / ${(diag.server.memory_mb.total / 1024).toFixed(1)} GB` : "–"}
              good={diag?.server.memory_mb.total ? diag.server.memory_mb.available! > 1024 : undefined}
            />
            <Row k={t.diag.disk} v={diag ? `${diag.server.disk_gb.free} / ${diag.server.disk_gb.total} GB` : "–"} good={diag ? diag.server.disk_gb.free > 5 : undefined} />
            <Row k={t.diag.python} v={diag?.server.python ?? "–"} />
            <Row k={t.diag.os} v={diag?.server.os ?? "–"} />
            <Row k="google-genai" v={diag ? diag.tools["google-genai"] || t.diag.no : "–"} good={diag ? !!diag.tools["google-genai"] : undefined} />
            <Row k="librosa" v={diag ? diag.tools.librosa || t.diag.no : "–"} good={diag ? !!diag.tools.librosa : undefined} />
            <Row k="faster-whisper" v={diag ? diag.tools["faster-whisper"] || t.diag.no : "–"} good={diag ? !!diag.tools["faster-whisper"] : undefined} />
            <Row k="edge-tts" v={diag ? diag.tools["edge-tts"] || t.diag.no : "–"} good={diag ? !!diag.tools["edge-tts"] : undefined} />
            <Row k={t.diag.ffmpeg} v={diag?.tools.ffmpeg.replace("ffmpeg version ", "").split(" ")[0] || t.diag.no} good={diag ? !!diag.tools.ffmpeg && !!diag.tools.ffprobe : undefined} />
          </dl>
        </Item>

        <Item className="glass rounded-[28px] p-6 sm:p-8">
          <Title text={t.diag.data} />
          <dl className="mt-4">
            <Row k={t.diag.projects} v={diag?.totals.projects ?? "–"} />
            <Row k={t.diag.clips} v={diag?.totals.clips ?? "–"} />
            <Row k={t.diag.footage} v={diag ? `${diag.totals.clips_minutes} min · ${diag.totals.clips_gb} GB` : "–"} />
            <Row k={t.diag.dbSize} v={diag ? `${diag.storage.db_mb} MB` : "–"} />
            <Row k={t.diag.writable} v={diag ? (diag.storage.data_dir_writable ? t.diag.yes : t.diag.no) : "–"} good={diag?.storage.data_dir_writable} />
            <Row k={t.diag.steps} v={diag ? diag.steps.join(" → ") : "–"} />
            <Row k={t.diag.jobs} v={diag ? t.diag.jobsValue(!!diag.jobs.running, diag.jobs.queued) : "–"} />
            <Row k={t.diag.limits} v={diag ? `${diag.limits.max_clips} × ${diag.limits.max_clip_seconds} s · ${diag.limits.max_clip_mb} MB` : "–"} />
          </dl>
          <p className="kicker mt-6">{t.diag.config}</p>
          <dl className="mt-2">
            <Row k={t.diag.geminiKey} v={diag ? (diag.config.gemini_key ? t.diag.yes : t.diag.no) : "–"} good={diag ? !!diag.config.gemini_key : undefined} />
            <Row k={t.diag.geminiModel} v={diag ? String(diag.config.gemini_model || t.diag.unset) : "–"} />
            <Row k={t.diag.elevenKey} v={diag ? (diag.config.elevenlabs_key ? t.diag.yes : t.diag.no) : "–"} good={diag ? !!diag.config.elevenlabs_key : undefined} />
            <Row k={t.diag.tts} v={diag ? String(diag.config.tts_provider || t.diag.unset) : "–"} />
            {diag?.config.elevenlabs_key && diag.elevenlabs && (
              <>
                {(["ro", "en"] as const).map((l) => {
                  const v = diag.elevenlabs?.voices?.[l];
                  return <Row key={l} k={t.diag.elevenVoice(l.toUpperCase())} v={v ? (v.ok ? `${v.name} · ${v.category}` : v.error) : "–"} good={v ? v.ok : undefined} />;
                })}
                <Row
                  k={t.diag.elevenCredits}
                  v={diag.elevenlabs.limit ? `${(diag.elevenlabs.limit - (diag.elevenlabs.used ?? 0)).toLocaleString("ro")} / ${diag.elevenlabs.limit.toLocaleString("ro")} · ${diag.elevenlabs.tier}` : diag.elevenlabs.subscription_error || "–"}
                  good={diag.elevenlabs.limit ? diag.elevenlabs.limit - (diag.elevenlabs.used ?? 0) > 1500 : undefined}
                />
                <Row k={t.diag.elevenModel} v={diag.elevenlabs.model ?? "–"} />
              </>
            )}
            <Row k={t.diag.whisper} v={diag ? String(diag.config.whisper_model || t.diag.unset) : "–"} />
          </dl>
        </Item>
      </Stagger>

      <section className="glass mt-6 rounded-[28px] p-6 sm:p-9">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold">{t.diag.tests}</h2>
          <p className="num text-sm text-muted">
            {passed} {t.diag.ok} · {failed} {t.diag.fail} · {TESTS.length} · {t.diag.testsHint}
          </p>
        </div>
        <ol className="mt-4">
          {TESTS.map((id) => {
            const s = tests[id];
            return (
              <li key={id} className="grid grid-cols-[1.75rem_1fr_auto] items-start gap-3 border-t border-line py-3 sm:grid-cols-[1.75rem_minmax(0,22rem)_1fr_auto]">
                <StatusDot status={s.status} />
                <span>{t.diag.t[id]}</span>
                <span className={`num col-span-2 col-start-2 text-[0.8rem] break-all sm:col-span-1 sm:col-start-3 ${s.status === "fail" ? "text-coral" : "text-muted"}`}>{s.detail}</span>
                <span className="num row-start-1 text-right text-[0.8rem] text-muted sm:col-start-4">{s.ms !== undefined ? `${s.ms} ms` : ""}</span>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ManualUpload onDone={load} />

        <section className="glass rounded-[28px] p-6 sm:p-9">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold">{t.diag.recent}</h2>
          {diag && diag.recent_projects.length === 0 && <p className="mt-4 text-muted">{t.diag.empty}</p>}
          <ul className="mt-4">
            {diag?.recent_projects.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 border-t border-line py-3">
                <div className="min-w-0">
                  <p className="truncate">{p.name}</p>
                  <p className="num mt-0.5 text-[0.78rem] text-muted">
                    {p.id} · {p.status} · {p.clips} {t.diag.clips.toLowerCase()} · {Math.round(p.seconds)} s · {mb(p.bytes)} · {p.created_at.slice(0, 16).replace("T", " ")}
                  </p>
                </div>
                <Link href={`/rezultat/?id=${p.id}`} className="shrink-0 text-sm text-amber underline decoration-amber/40 underline-offset-4">
                  {t.diag.open}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Upload de mână: arată exact ce a citit serverul din clip și cât a durat. */
function ManualUpload({ onDone }: { onDone: () => void }) {
  const { t } = useLang();
  const inputRef = useRef<HTMLInputElement>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [results, setResults] = useState<{ clip: ServerClip; ms: number; mbps: number }[]>([]);
  const [job, setJob] = useState<Status | null>(null);
  const [prepared, setPrepared] = useState<Record<string, PreparedClip>>({});
  const [heard, setHeard] = useState<Record<string, AudioClip>>({});
  const [seen, setSeen] = useState<FrameVision[]>([]);
  const [visionInfo, setVisionInfo] = useState("");
  const [chosen, setChosen] = useState<Moment[]>([]);
  const [reel, setReel] = useState<Reel | null>(null);
  const [recap, setRecap] = useState<Recap | null>(null);

  async function preprocess() {
    if (!projectId) return;
    setError("");
    try {
      const s = await processAndWait(projectId, setJob);
      if (s.status !== "done") setError(s.error);
      const a = await getAnalysis(projectId);
      setPrepared(a.preprocess?.clips ?? {});
      setHeard(a.audio?.clips ?? {});
      setSeen(a.vision?.frames ?? []);
      setChosen(a.moments?.items ?? []);
      setReel(a.reel ?? null);
      setRecap(a.recap ?? null);
      setVisionInfo(a.vision ? `${a.vision.gemini ? `Gemini ${a.vision.model}` : t.diag.localOnly} · ${a.vision.requests} ${t.diag.requests} · ${a.vision.seconds} s${a.vision.errors[0] ? ` · ${a.vision.errors[0]}` : ""}` : "");
    } catch (e) {
      setError(e instanceof ApiError ? `${e.status} · ${e.detail}` : String(e));
    }
    setJob(null);
    onDone();
  }

  async function upload(file: File) {
    setError("");
    setProgress(0);
    try {
      let id = projectId;
      if (!id) {
        id = (await createProject({ ...TEST_PROJECT, name: "Diagnostic manual" })).id;
        setProjectId(id);
      }
      const start = performance.now();
      const clip = await uploadClip(id, file, setProgress);
      const ms = performance.now() - start;
      setResults((r) => [{ clip, ms, mbps: file.size / 1e6 / (ms / 1000) }, ...r]);
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? (e.status ? `${e.status} · ${e.detail}` : t.diag.offline) : String(e));
    }
    setProgress(null);
  }

  async function cleanup() {
    if (projectId) await deleteProject(projectId).catch(() => {});
    setProjectId(null);
    setResults([]);
    setPrepared({});
    setHeard({});
    setSeen([]);
    setChosen([]);
    setReel(null);
    setRecap(null);
    onDone();
  }

  return (
    <section className="glass rounded-[28px] p-6 sm:p-9">
      <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold">{t.diag.manual}</h2>
      <p className="mt-2 text-muted">{t.diag.manualHint}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button onClick={() => inputRef.current?.click()} disabled={progress !== null} className="btn btn-ghost">
          ↑ {t.diag.choose}
        </button>
        {projectId && results.length > 0 && (
          <button onClick={preprocess} disabled={job !== null || progress !== null} className="btn btn-ghost">
            {job ? `${t.diag.running} ${job.step} ${job.message} · ${Math.round(job.progress * 100)}%` : t.diag.preprocess}
          </button>
        )}
        {projectId && (
          <button onClick={cleanup} disabled={job !== null} className="btn btn-ghost text-coral">
            {t.diag.deleteTest}
          </button>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="video/mp4,video/quicktime,.mp4,.mov"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
      </div>

      {progress !== null && (
        <div className="mt-5 h-[4px] overflow-hidden rounded-full bg-white/10">
          <div className="h-full origin-left bg-gradient-to-r from-amber to-coral transition-transform duration-200" style={{ transform: `scaleX(${progress})` }} />
        </div>
      )}
      {error && (
        <p className="num mt-4 text-sm text-coral" role="alert">
          {error}
        </p>
      )}

      {reel && projectId && <ReelView projectId={projectId} reel={reel} />}
      {recap && projectId && <RecapView projectId={projectId} recap={recap} />}

      <ul className="mt-5 space-y-4">
        {results.map(({ clip, ms, mbps }) => (
          <motion.li key={clip.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="inset-tint grid grid-cols-[6rem_1fr] gap-x-4 gap-y-3 rounded-[18px] p-3">
            <img src={fileUrl(clip.thumb_url)} alt="" className="aspect-square w-24 rounded-[12px] object-cover" />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[0.85rem]">
              <dt className="col-span-2 truncate font-medium">{clip.name}</dt>
              <Mini k={t.diag.resolution} v={`${clip.width}×${clip.height}`} />
              <Mini k={t.diag.orientation} v={clip.orientation} />
              <Mini k={t.diag.duration} v={`${clip.duration} s`} />
              <Mini k={t.diag.fps} v={clip.fps} />
              <Mini k={t.diag.codec} v={clip.codec} />
              <Mini k={t.diag.audio} v={clip.has_audio ? t.diag.yes : t.diag.no} />
              <Mini k={t.diag.size} v={mb(clip.size)} />
              <Mini k={t.diag.speed} v={`${mbps.toFixed(1)} MB/s`} />
              <Mini k={t.diag.serverTime} v={`${(ms / 1000).toFixed(1)} s`} />
            </dl>
            {prepared[clip.id] && <PreparedView projectId={projectId!} c={prepared[clip.id]} />}
            {heard[clip.id] && <AudioView c={heard[clip.id]} />}
            {chosen.some((m) => m.clip === clip.id) && <MomentsView moments={chosen.filter((m) => m.clip === clip.id)} />}
            {seen.some((f) => f.clip === clip.id) && <VisionView projectId={projectId!} frames={seen.filter((f) => f.clip === clip.id)} info={visionInfo} />}
          </motion.li>
        ))}
      </ul>
    </section>
  );
}

/** Ce a ieșit din F3 pentru un clip: rezoluție, timp, cadrele extrase și sunetul. */
function PreparedView({ projectId, c }: { projectId: string; c: PreparedClip }) {
  const { t } = useLang();
  return (
    <div className="col-span-2 border-t border-line pt-3">
      <p className="kicker">{t.diag.output}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[0.85rem]">
        <Mini k={t.diag.resolution} v={`${c.width}×${c.height}`} />
        <Mini k={t.diag.fps} v={c.fps} />
        <Mini k={t.diag.frames} v={`${c.frames.length} · ${c.frame_every} s`} />
        <Mini k={t.diag.procTime} v={`${c.seconds} s`} />
        <Mini k={t.diag.realtime} v={`${(c.duration / c.seconds).toFixed(1)}×`} />
        <Mini k="WAV" v={`${(c.audio_bytes / 1024).toFixed(0)} KB`} />
      </dl>
      <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
        {c.frames.slice(0, 12).map((f) => (
          <img key={f} src={projectFile(projectId, f)} alt="" className="h-14 shrink-0 rounded-[6px]" />
        ))}
      </div>
      <audio controls preload="none" src={projectFile(projectId, c.audio)} className="mt-2 h-9 w-full" />
    </div>
  );
}

/** Ce a găsit F4 în sunetul unui clip, cu curba lui de energie și drop-urile marcate. */
function AudioView({ c }: { c: AudioClip }) {
  const { t } = useLang();
  return (
    <div className="col-span-2 border-t border-line pt-3">
      <p className="kicker">{t.diag.audioOut}</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[0.85rem]">
        <Mini k="BPM" v={c.tempo ? Math.round(c.tempo) : "–"} />
        <Mini k={t.diag.beats} v={c.beats.length} />
        <Mini k={t.diag.energy} v={`${c.mean.toFixed(2)} / ${c.peak.toFixed(2)}`} />
        <Mini k={t.diag.drops} v={c.drops.length ? c.drops.map((d) => `${d.t} s`).join(", ") : "–"} />
      </dl>
      {c.energy.length > 1 && (
        <div className="mt-3">
          <EnergyCurve data={c.energy} moments={c.drops.map((d) => ({ id: String(d.t), t: d.t }))} height={90} axis />
        </div>
      )}
    </div>
  );
}

/** F7: reel-ul randat, cu lista tăieturilor (unde cade fiecare, din ce clip și cât de tare e sunetul acolo). */
/** F8: recap-ul cu voce, scriptul ales (și celelalte variante) și cuvintele subtitrate. */
function RecapView({ projectId, recap }: { projectId: string; recap: Recap }) {
  const { t } = useLang();
  return (
    <div className="inset-tint mt-5 grid gap-4 rounded-[18px] p-3 sm:grid-cols-[10rem_1fr]">
      <video src={projectFile(projectId, recap.file)} poster={projectFile(projectId, recap.poster)} controls playsInline className="aspect-[9/16] w-40 rounded-[12px] bg-black" />
      <div>
        <p className="kicker">{t.diag.recapOut}</p>
        <p className="num mt-1 text-[0.78rem] text-muted">
          {recap.real_duration} s · script {recap.script.source}
          {recap.script.error ? ` (${recap.script.error})` : ""} · {recap.tts.provider} {recap.tts.voices.join(", ")}
          {recap.tts.model ? ` · ${recap.tts.model}` : ""}
          {recap.tts.speed > 1 ? ` · ${recap.tts.speed}×` : ""} · whisper {recap.whisper} · {recap.words_source} · {mb(recap.bytes)} · {recap.seconds} s
        </p>
        {recap.tts.fallback && (
          <p className="mt-1 text-[0.78rem] text-amber">
            {t.diag.ttsFallback}: {recap.tts.fallback}
          </p>
        )}
        <ol className="mt-3 space-y-1 text-[0.82rem]">
          {recap.lines.map((l) => (
            <li key={l.start} className="grid grid-cols-[5.6rem_1fr] gap-2">
              <span className="num text-muted">
                {l.start.toFixed(1)}–{l.end.toFixed(1)} s
              </span>
              <span>{l.text}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[0.78rem] text-muted">
          {t.diag.heard}: <span className="text-ink">{recap.heard || "–"}</span>
        </p>
        {recap.script.variants.length > 1 && (
          <details className="mt-2 text-[0.78rem] text-muted">
            <summary className="cursor-pointer">{t.diag.otherVariants}</summary>
            {recap.script.variants.map(
              (v, i) =>
                i !== recap.script.chosen && (
                  <p key={i} className="mt-1">
                    {v.lines.map((l) => l.text).join(" / ")}
                  </p>
                ),
            )}
          </details>
        )}
      </div>
    </div>
  );
}

function ReelView({ projectId, reel }: { projectId: string; reel: Reel }) {
  const { t } = useLang();
  return (
    <div className="inset-tint mt-5 grid gap-4 rounded-[18px] p-3 sm:grid-cols-[10rem_1fr]">
      <video src={projectFile(projectId, reel.file)} poster={projectFile(projectId, reel.poster)} controls playsInline className="aspect-[9/16] w-40 rounded-[12px] bg-black" />
      <div>
        <p className="kicker">{t.diag.reelOut}</p>
        <p className="num mt-1 text-[0.78rem] text-muted">
          {reel.width}×{reel.height} · {reel.fps} fps · {reel.real_duration} s · {mb(reel.bytes)} · {reel.seconds} s
        </p>
        <ol className="mt-3 space-y-1 text-[0.8rem]">
          {reel.cuts.map((c) => (
            <li key={c.at} className="num grid grid-cols-[3.4rem_3.2rem_6rem_1fr_2.4rem] gap-2 text-muted">
              <span className="text-ink">{c.at.toFixed(2)}</span>
              <span>+{c.duration.toFixed(2)}</span>
              <span className={c.fx?.length ? "text-amber" : ""}>
                {c.motion}
                {c.speed !== 1 ? ` ×${c.speed}` : ""}
              </span>
              <span className="truncate">
                {c.transition !== "none" && c.transition !== "cut" ? `${c.transition} → ` : ""}
                {c.name} @ {c.src.toFixed(1)} s{c.fx?.length ? ` · ${c.fx.join(", ")}` : ""}
              </span>
              <span className="text-right text-amber">{c.hype.toFixed(1)}</span>
            </li>
          ))}
          {reel.card && (
            <li className="num grid grid-cols-[3.4rem_3.2rem_6rem_1fr_2.4rem] gap-2 text-muted">
              <span className="text-ink">{reel.card.at.toFixed(2)}</span>
              <span>+{reel.card.duration.toFixed(2)}</span>
              <span className="text-amber">final</span>
              <span className="truncate">{t.diag.reelCard}</span>
              <span />
            </li>
          )}
        </ol>
      </div>
    </div>
  );
}

/** F6: momentele alese din clip, cu intervalul pe beat și din ce vine scorul. */
function MomentsView({ moments }: { moments: Moment[] }) {
  const { t, lang } = useLang();
  return (
    <div className="col-span-2 border-t border-line pt-3">
      <p className="kicker">{t.diag.momentsOut}</p>
      <ul className="mt-2 space-y-1.5 text-[0.82rem]">
        {moments.map((m) => (
          <li key={m.id} className="grid grid-cols-[2.6rem_6.5rem_1fr] gap-2">
            <span className="num text-amber">{m.hype.toFixed(1)}</span>
            <span className="num text-muted">{m.start.toFixed(2)}–{m.end.toFixed(2)} s</span>
            <span className="text-muted">
              {t.diag.sound} {Math.round(m.audio * 100)}% · {t.diag.image} {Math.round(m.visual * 100)}%{m.drop ? " · drop" : ""}
              {m.tags.length ? ` · ${m.tags.map((k) => TAG_LABELS[k]?.[lang] ?? k).join(", ")}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** F5: fiecare cadru trimis la analiză, cu scorul, etichetele și motivul; cadrele proaste apar estompate. */
function VisionView({ projectId, frames, info }: { projectId: string; frames: FrameVision[]; info: string }) {
  const { t, lang } = useLang();
  return (
    <div className="col-span-2 border-t border-line pt-3">
      <p className="kicker">{t.diag.visionOut}</p>
      <p className="num mt-1 text-[0.78rem] text-muted">{info}</p>
      <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {frames.map((f) => (
          <li key={f.frame} className={`overflow-hidden rounded-[10px] border border-white/10 ${f.bad ? "opacity-40" : ""}`} title={f.reason}>
            <div className="relative">
              <img src={projectFile(projectId, f.frame)} alt="" className="aspect-video w-full object-cover" />
              <span className="chip num absolute top-1.5 left-1.5 !px-2 !py-0.5 !text-[0.72rem]">{f.score.toFixed(1)}</span>
              <span className="num absolute top-1.5 right-1.5 rounded bg-black/60 px-1.5 text-[0.68rem]">{f.t} s</span>
            </div>
            <p className="px-2 py-1.5 text-[0.72rem] leading-snug text-muted">
              {f.bad ? `✕ ${t.diag.badFrame}` : f.tags.map((k) => TAG_LABELS[k]?.[lang] ?? k).join(" · ") || "–"}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Title({ text, state }: { text: string; state?: boolean | null }) {
  return (
    <h2 className="flex items-center gap-3 font-[family-name:var(--font-display)] text-xl font-semibold">
      {state !== undefined && <span className={`h-2.5 w-2.5 rounded-full ${state === null ? "bg-white/20" : state ? "bg-ok shadow-[0_0_12px_#5bd69a]" : "bg-coral shadow-[0_0_12px_#ff5a36]"}`} />}
      {text}
    </h2>
  );
}

function Row({ k, v, good }: { k: string; v: React.ReactNode; good?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-t border-line py-2.5 text-[0.92rem]">
      <dt className="text-muted">{k}</dt>
      <dd className={`num truncate text-right ${good === false ? "text-coral" : good ? "text-ok" : ""}`}>{v}</dd>
    </div>
  );
}

function Mini({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted">{k}</dt>
      <dd className="num">{v}</dd>
    </div>
  );
}

function StatusDot({ status }: { status: TestState["status"] }) {
  if (status === "running") return <span className="spin mt-0.5 h-5 w-5 rounded-full border-2 border-white/10 border-t-amber" />;
  const style = { pending: "border-white/15 text-muted", ok: "border-ok/40 bg-ok/10 text-ok", fail: "border-coral/50 bg-coral/10 text-coral" }[status];
  return <span className={`mt-0.5 grid h-5 w-5 place-items-center rounded-full border text-[0.65rem] ${style}`}>{status === "ok" ? "✓" : status === "fail" ? "✕" : ""}</span>;
}
