// Studio: editorul de după randare. Planul are forma montajului din backend (editor.build); serverul îl validează la fiecare pas.
import { request, type Reel, type Status } from "@/lib/api";

export type PlanCut = Reel["cuts"][number] & { beat?: number };
export type PlanText = Reel["texts"][number] & { y?: number | null; uppercase?: boolean; mode?: string };
export type Plan = Omit<Reel, "file" | "poster" | "width" | "height" | "fps" | "has_audio" | "real_duration" | "bytes" | "cuts" | "texts" | "audio_start"> & {
  cuts: PlanCut[];
  texts: PlanText[];
  music?: { track?: string };
  sub_y?: number | null;
  manual?: boolean;
  audio_start: number | null;
  subtitles?: string;
};
export type ChatTurn = { role: "user" | "ai"; text: string; done?: string[]; error?: boolean };

const p = (id: string) => `/projects/${encodeURIComponent(id)}/studio`;
const body = (x: unknown) => ({ method: "POST", body: JSON.stringify(x) });

export const studioCheck = (id: string, plan: Plan) => request<Plan>(`${p(id)}/check`, body({ plan }));
export const studioPreview = (id: string, plan: Plan, at: number) =>
  request<{ file: string; start: number; duration: number; seconds: number; plan: Plan; version: number }>(`${p(id)}/preview`, body({ plan, at }));
export const studioChat = (id: string, message: string, plan: Plan, history: ChatTurn[]) =>
  request<{ reply: string; done: string[]; plan: Plan; focus: number }>(`${p(id)}/chat`, body({ message, plan, history: history.map((h) => ({ role: h.role, text: h.text })) }));
export const studioRender = (id: string, plan: Plan) => request<Status>(`${p(id)}/render`, body({ plan }));
export const studioReset = (id: string) => request<Status>(`${p(id)}/reset`, { method: "POST" });

/** Pozițiile textelor (aceleași ca în backend/reel.py): y relativ. */
export const TEXT_Y: Record<string, number> = { top: 0.23, center: 0.46, lower: 0.66, lower_left: 0.73 };
export const TEXT_SIZE: Record<string, number> = { s: 42, m: 60, l: 80, xl: 104 };
export const MOTIONS = ["static", "push_in", "slow_push", "punch_in", "pull_out"] as const;
export const TRANSITIONS = ["cut", "whip", "flash", "strobe", "zoom_punch"] as const;
export const FX = ["rgb_split", "shake", "glitch", "freeze"] as const;
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5] as const;

/** Look-ul aproximat în CSS, doar pentru previzualizarea live (randarea reală e în FFmpeg). */
export const GRADE_CSS: Record<string, string> = {
  golden: "sepia(0.22) saturate(1.2) contrast(1.06) brightness(1.03)",
  cold_mono: "grayscale(1) contrast(1.18)",
  pastel: "saturate(0.8) brightness(1.08) contrast(0.92)",
  punchy: "saturate(1.35) contrast(1.15)",
  teal_orange: "saturate(1.2) contrast(1.1) hue-rotate(-8deg)",
  natural: "none",
};
export const FONT_CSS: Record<string, string> = {
  bricolage: "var(--font-display), sans-serif",
  anton: "Anton, Impact, 'Arial Narrow', sans-serif",
  bebas: "'Bebas Neue', Impact, 'Arial Narrow', sans-serif",
  montserrat: "Montserrat, 'Helvetica Neue', Arial, sans-serif",
  archivo: "Archivo, 'Helvetica Neue', Arial, sans-serif",
  space: "'Space Grotesk', var(--font-sans), sans-serif",
  playfair: "'Playfair Display', Georgia, serif",
  caveat: "Caveat, 'Comic Sans MS', cursive",
  inter: "Inter, var(--font-sans), sans-serif",
};

export const cutAt = (plan: Plan, t: number) => {
  let i = 0;
  for (let k = 0; k < plan.cuts.length; k++) if (plan.cuts[k].at <= t + 1e-3) i = k;
  return i;
};
export const videoEnd = (plan: Plan) => plan.card?.at ?? plan.duration;
export const nearestBeat = (beats: number[], t: number) => beats.reduce((b, x) => (Math.abs(x - t) < Math.abs(b - t) ? x : b), t);

const DRAFT = (id: string) => `afterglow.studio.${id}`;
/** Ciorna din Studio rămâne în browser până la randare; se folosește doar dacă e pe aceeași versiune a montajului. */
export const saveDraft = (id: string, version: number, plan: Plan | null) =>
  plan ? localStorage.setItem(DRAFT(id), JSON.stringify({ version, plan })) : localStorage.removeItem(DRAFT(id));
export const loadDraft = (id: string, version: number): Plan | null => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT(id)) || "null");
    return d && d.version === version ? d.plan : null;
  } catch {
    return null;
  }
};

/** Duratele din pozițiile tăieturilor (ca în backend): fiecare cadru ține până la următorul, ultimul până la final. */
export function recompute(plan: Plan): Plan {
  const end = videoEnd(plan);
  const cuts = [...plan.cuts].sort((a, b) => a.at - b.at);
  return {
    ...plan,
    cuts: cuts.map((c, i) => ({ ...c, at: i === 0 ? 0 : c.at, duration: Math.round(((i + 1 < cuts.length ? cuts[i + 1].at : end) - (i === 0 ? 0 : c.at)) * 1000) / 1000 })),
  };
}

/** Textul pe cel mult 2 rânduri, cât mai egale (ca backend/reel.py). */
export function twoLines(text: string, short = 10): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (text.length <= short || words.length < 2) return [text];
  let best = 1;
  for (let i = 1; i < words.length; i++) {
    const d = Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
    if (d < Math.abs(words.slice(0, best).join(" ").length - words.slice(best).join(" ").length)) best = i;
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}
