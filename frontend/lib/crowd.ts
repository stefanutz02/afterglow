// Evenimente cu public: participanții cu bilet valid urcă clipuri, organizatorul generează aftermovie-ul și reel-urile.
// Fără conturi: organizatorul are o cheie secretă (în link și în localStorage), participantul o sesiune după validarea biletului.
import { API_URL, ApiError } from "@/lib/api";

export const VIBES = ["trap", "house", "techno", "groove", "chill"] as const;
export type Vibe = (typeof VIBES)[number];
export const CATEGORY_KINDS = ["artist", "zona", "altele"] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];
export const REEL_LENGTHS = [0, 15, 30, 45, 60] as const;
export const AFTERMOVIE_LENGTHS = [60, 90, 120, 180] as const;

export type Category = { id: string; name: string; kind: CategoryKind; vibe: "auto" | "original" | Vibe; track: string; clips?: number };
export type CrowdClip = {
  id: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  size: number;
  created_at: string;
  category: string;
  hidden: boolean;
  orientation: "vertical" | "horizontal";
  thumb_url: string;
  by?: string;
};
export type PublicEvent = {
  id: string;
  name: string;
  date: string;
  city: string;
  description: string;
  language: "ro" | "en";
  status: "open" | "closed";
  max_clips: number;
  categories: Pick<Category, "id" | "name" | "kind">[];
  clips: number;
  contributors: number;
};
export type Track = {
  id: string;
  title: string;
  artist: string;
  genre: string;
  vibe: Vibe;
  bpm: number;
  key: string;
  duration: number;
  url: string;
  source: string;
  license: string;
  license_url: string;
};
export type Job = { status: string; step: string; progress: number; error: string };
export type AdminEvent = Omit<PublicEvent, "categories" | "clips"> & {
  created_at: string;
  categories: Category[];
  attendees: number;
  logged_in: number;
  clips: CrowdClip[];
  job: Job | null;
  analysis: { clips: number; moments: number; frames: number; footage: number; multicam: number } | null;
  stale: boolean;
  music: Track[];
  admin_key?: string;
};
export type TrackCredit = Pick<Track, "id" | "title" | "artist" | "source" | "license" | "license_url" | "bpm" | "vibe"> & { chapter?: string };
export type RenderRequest = { kind: "reel" | "aftermovie"; category: string; variants: number; preset: string; length: number; music: string };
export type Render = {
  id: string;
  kind: "reel" | "aftermovie";
  variant: number;
  status: "queued" | "processing" | "done" | "error";
  progress: number;
  error: string;
  created_at: string;
  finished_at: string;
  category: string;
  params: RenderRequest & { batch: string };
  file?: string;
  poster?: string;
  duration?: number;
  width?: number;
  height?: number;
  bytes?: number;
  title?: string;
  preset?: string;
  preset_name?: string;
  why?: string;
  track?: TrackCredit | null;
  chapters?: TrackCredit[];
  clips?: number;
  contributors?: number;
  seconds?: number;
};
export type Me = { label: string; max_clips: number; status: "open" | "closed"; clips: CrowdClip[] };
export type ImportResult = { added: number; updated: number; skipped: number; total: number };

function detail(text: string) {
  try {
    const d = JSON.parse(text).detail;
    if (Array.isArray(d)) return d.map((e) => `${e.loc?.at(-1)}: ${e.msg}`).join("; ");
    return typeof d === "string" ? d : JSON.stringify(d);
  } catch {
    return text.slice(0, 200);
  }
}

async function call<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  if (init.body && !(init.body instanceof FormData)) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, "");
  }
  if (!res.ok) throw new ApiError(res.status, detail(await res.text()));
  return res.status === 204 ? (undefined as T) : res.json();
}

const ev = (id: string) => `/events/${encodeURIComponent(id)}`;

export const crowdUrl = (path: string) => `${API_URL}${path}`;
export const renderFile = (eventId: string, name: string, download = false) => `${API_URL}/api${ev(eventId)}/files/${name}${download ? "?download=1" : ""}`;

// organizatorul
export const createEvent = (data: { name: string; date: string; city: string; description: string; language: "ro" | "en"; max_clips: number; categories: Omit<Category, "id" | "track">[] }) =>
  call<AdminEvent & { admin_key: string }>("/events", { method: "POST", body: JSON.stringify(data) });
export const getAdmin = (id: string, key: string) => call<AdminEvent>(`${ev(id)}/admin`, { token: key });
export const patchEvent = (id: string, key: string, data: Partial<Pick<AdminEvent, "name" | "date" | "city" | "description" | "max_clips">> & { categories?: Category[] }) =>
  call<AdminEvent>(ev(id), { method: "PATCH", body: JSON.stringify(data), token: key });
export const deleteEvent = (id: string, key: string) => call<void>(ev(id), { method: "DELETE", token: key });
export const importAttendees = (id: string, key: string, attendees: { ticket: string; email: string }[], replace = false) =>
  call<ImportResult>(`${ev(id)}/attendees`, { method: "POST", body: JSON.stringify({ attendees, replace }), token: key });
export function importCsv(id: string, key: string, file: File, replace = false) {
  const body = new FormData();
  body.append("file", file);
  return call<ImportResult>(`${ev(id)}/attendees/csv?replace=${replace}`, { method: "POST", body, token: key });
}
export const clearAttendees = (id: string, key: string) => call<void>(`${ev(id)}/attendees`, { method: "DELETE", token: key });
export const closeEvent = (id: string, key: string) => call<AdminEvent>(`${ev(id)}/close`, { method: "POST", token: key });
export const reopenEvent = (id: string, key: string) => call<AdminEvent>(`${ev(id)}/reopen`, { method: "POST", token: key });
export const analyzeEvent = (id: string, key: string) => call<AdminEvent>(`${ev(id)}/analyze`, { method: "POST", token: key });
export const eventStatus = (id: string, key: string) =>
  call<{ job: Job & { elapsed_s: number; eta_s: number | null }; renders: { id: string; status: string; progress: number }[] }>(`${ev(id)}/status`, { token: key });
export const patchClip = (id: string, key: string, clip: string, data: { category?: string; hidden?: boolean }) =>
  call<CrowdClip>(`${ev(id)}/clips/${clip}`, { method: "PATCH", body: JSON.stringify(data), token: key });
export const createRenders = (id: string, key: string, data: RenderRequest) => call<Render[]>(`${ev(id)}/renders`, { method: "POST", body: JSON.stringify(data), token: key });
export const listRenders = (id: string, key: string) => call<Render[]>(`${ev(id)}/renders`, { token: key });
export const deleteRender = (id: string, key: string, render: string) => call<void>(`${ev(id)}/renders/${render}`, { method: "DELETE", token: key });
export const getMusic = () => call<{ vibes: Record<Vibe, string>; tracks: Track[] }>("/music");
export function uploadTrack(id: string, key: string, file: File, vibe: Vibe) {
  const body = new FormData();
  body.append("file", file);
  return call<Track>(`${ev(id)}/music?vibe=${vibe}&title=${encodeURIComponent(file.name.replace(/\.[^.]+$/, ""))}`, { method: "POST", body, token: key });
}

// participantul
export const getEvent = (id: string) => call<PublicEvent>(ev(id));
export const login = (id: string, ticket: string, email: string) => call<Me & { token: string }>(`${ev(id)}/login`, { method: "POST", body: JSON.stringify({ ticket, email }) });
export const getMe = (id: string, token: string) => call<Me>(`${ev(id)}/me`, { token });
export const deleteCrowdClip = (id: string, token: string, clip: string) => call<void>(`${ev(id)}/clips/${clip}`, { method: "DELETE", token });

/** Urcă un clip într-o categorie (sesiunea participantului sau cheia organizatorului). */
export function uploadCrowdClip(id: string, token: string, category: string, file: File, onProgress: (p: number) => void): Promise<CrowdClip> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/api${ev(id)}/clips?category=${encodeURIComponent(category)}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve(JSON.parse(xhr.responseText)) : reject(new ApiError(xhr.status, detail(xhr.responseText))));
    xhr.onerror = () => reject(new ApiError(0, ""));
    const body = new FormData();
    body.append("file", file);
    xhr.send(body);
  });
}

// cheile, ținute în browser (fără conturi)
const KEYS = "afterglow.events";
export type SavedEvent = { id: string; key: string; name: string; at: string };
export function savedEvents(): SavedEvent[] {
  try {
    return JSON.parse(localStorage.getItem(KEYS) || "[]");
  } catch {
    return [];
  }
}
export function rememberEvent(e: SavedEvent) {
  const rest = savedEvents().filter((x) => x.id !== e.id);
  localStorage.setItem(KEYS, JSON.stringify([e, ...rest].slice(0, 20)));
}
export function forgetEvent(id: string) {
  localStorage.setItem(KEYS, JSON.stringify(savedEvents().filter((x) => x.id !== id)));
}
export const keyFor = (id: string) => savedEvents().find((x) => x.id === id)?.key ?? "";

const SESSION = (id: string) => `afterglow.ticket.${id}`;
export const sessionFor = (id: string) => (typeof localStorage === "undefined" ? "" : localStorage.getItem(SESSION(id)) || "");
export const saveSession = (id: string, token: string) => (token ? localStorage.setItem(SESSION(id), token) : localStorage.removeItem(SESSION(id)));

/** Linkul pe care organizatorul îl trimite participanților (pe email, în aplicația de bilete, pe ecranele de la festival). */
export const attendeeLink = (id: string) => `${location.origin}/incarca/?e=${id}`;
export const adminLink = (id: string, key: string) => `${location.origin}/festival/?e=${id}#k=${key}`;
