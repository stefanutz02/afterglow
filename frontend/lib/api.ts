import type { StyleSpec } from "@/lib/presets";
// Clientul pentru backend-ul de pe Contabo. Local: NEXT_PUBLIC_API_URL=http://localhost:8710 în .env.local.
export const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://api-afterglow.erainnovations.ro";

export const LANGUAGES = ["ro", "en", "both"] as const;
export const TONES = ["energic", "elegant", "amuzant"] as const;
export const THEMES = ["atmosfera", "nostalgie", "anunt"] as const;
export const MAX_CLIP_MB = 500;

/** Vocabularul editorului AI (identic cu backend/editor.py). „cut”, „static”, „normal” sunt mereu permise. */
// aceleași ca în backend/presets.py și backend/editor.py
export const PRESET_IDS = ["mainstage", "warehouse", "sunset", "velocity", "cinematic", "pov"] as const;
export type PresetId = (typeof PRESET_IDS)[number];
export const PRESET_NAMES: Record<PresetId, string> = {
  mainstage: "Mainstage", warehouse: "Warehouse", sunset: "Sunset", velocity: "Velocity", cinematic: "Cinematic", pov: "POV",
};
export const GRADE_IDS = ["golden", "cold_mono", "pastel", "punchy", "teal_orange", "natural"] as const;
export const FONT_IDS = ["bricolage", "anton", "bebas", "montserrat", "archivo", "space", "playfair", "caveat", "inter"] as const;

/** Ce schimbă organizatorul peste preset: un StyleSpec parțial (câmpurile din backend/presets.py). */
type Mutable<T> = { -readonly [K in keyof T]: T[K] extends readonly (infer U)[] ? U[] : T[K] extends readonly [infer A, infer B] ? [A, B] : T[K] };
export type StyleOverrides = Partial<Mutable<StyleSpec>>;

/** Stilul editului: presetul (sau „auto”: îl alege Gemini), ce se schimbă peste el și descrierea liberă (doar pentru conținut). */
export type EditStyle = {
  preset: "auto" | PresetId;
  overrides: StyleOverrides;
  brief: string;
  /** durata reel/recap în secunde; 0 = automat (~18 s). Limitată de cel mai lung clip (o singură pistă audio) */
  length?: number;
  /** „Made with Afterglow AI” arsă în video */
  ai_label?: boolean;
  /** F15: stilul subtitrărilor din recap */
  subtitles?: SubtitleStyle;
};
export const SUBTITLE_STYLES = ["pop", "bold", "minimal", "karaoke"] as const;
export type SubtitleStyle = (typeof SUBTITLE_STYLES)[number];
export const DEFAULT_STYLE: EditStyle = { preset: "auto", overrides: {}, brief: "", length: 0, ai_label: true, subtitles: "pop" };
export const LENGTH_OPTIONS = [0, 15, 30, 45, 60] as const;

export type ProjectInput = {
  name: string;
  artist: string;
  date: string;
  city: string;
  tickets: string;
  about?: string;
  language: (typeof LANGUAGES)[number];
  tone: (typeof TONES)[number];
  theme: (typeof THEMES)[number];
  edit_style?: EditStyle;
};

export type ServerClip = {
  id: string;
  name: string;
  size: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  has_audio: boolean;
  orientation: "vertical" | "horizontal";
  thumb_url: string;
  created_at: string;
  prepared?: boolean; // F3 făcut deja în fundal, imediat după upload
};

export type Project = ProjectInput & { id: string; status: string; created_at: string; updated_at: string; clips: ServerClip[] };

/** Eroare de la API: `status` 0 = serverul nu a răspuns deloc. `detail` e mesajul serverului, în română. */
export class ApiError extends Error {
  constructor(public status: number, public detail: string) {
    super(detail || `HTTP ${status}`);
  }
}

function detailOf(body: string) {
  try {
    const d = JSON.parse(body).detail;
    // erorile de validare FastAPI vin ca listă: [{loc: ["body", "name"], msg: "..."}]
    if (Array.isArray(d)) return d.map((e) => `${e.loc?.at(-1)}: ${e.msg}`).join("; ");
    return typeof d === "string" ? d : JSON.stringify(d);
  } catch {
    return body.slice(0, 200);
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  } catch {
    throw new ApiError(0, "");
  }
  if (!res.ok) throw new ApiError(res.status, detailOf(await res.text()));
  return res.status === 204 ? (undefined as T) : res.json();
}

export const getHealth = () => request<Record<string, unknown>>("/health");
export const getDiagnostics = () => request<Diagnostics>("/diagnostics");

export const createProject = (data: ProjectInput) => request<Project>("/projects", { method: "POST", body: JSON.stringify(data) });
export const getProject = (id: string) => (isDemo(id) ? demoJson<Project>("project.json") : request<Project>(`/projects/${encodeURIComponent(id)}`));
export const deleteProject = (id: string) => request<void>(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
export const deleteClip = (projectId: string, clipId: string) => request<void>(`/projects/${projectId}/clips/${clipId}`, { method: "DELETE" });

export const fileUrl = (path: string) => `${API_URL}${path}`;
export const projectFile = (projectId: string, rel: string) =>
  isDemo(projectId) ? `${DEMO_BASE}/${rel}` : `${API_URL}/api/projects/${projectId}/files/${rel}`;

// ---------- F12: modul demo ----------
// Un proiect HACKSTAGE procesat de pipeline-ul real, copiat static (scripts/demo-snapshot.sh): se încarcă instant
// și merge chiar dacă serverul sau Wi-Fi-ul sălii cad în timpul pitch-ului. Se schimbă doar citirea, ecranele sunt aceleași.
export const DEMO_ID = "demo";
const DEMO_BASE = "/demo/project";
export const isDemo = (id?: string | null) => id === DEMO_ID;
const demoJson = <T,>(name: string) =>
  fetch(`${DEMO_BASE}/${name}`).then((r) => {
    if (!r.ok) throw new ApiError(r.status, "");
    return r.json() as Promise<T>;
  });
const demoOnly = () => Promise.reject(new ApiError(409, "Proiectul demo nu se poate modifica. Creează un eveniment ca să încerci cu clipurile tale."));
const DEMO_STATUS: Status = { status: "done", step: "texts", steps: [], progress: 1, message: "", error: "", elapsed_s: 0, queue: 0 };

export type Status = {
  status: "created" | "uploaded" | "queued" | "processing" | "done" | "error";
  step: string;
  steps: string[]; // pașii pe care serverul îi face deja, în ordine
  progress: number; // 0–1 în pasul curent
  message: string; // ex. „2/6” clipuri gata
  error: string;
  elapsed_s: number;
  queue: number;
  /** secunde rămase, estimate din procesările trecute (F11) */
  eta_s?: number | null;
  /** pașii pe care îi face jobul curent (o reeditare sare peste analiză) */
  planned?: string[];
};

export type PreparedClip = {
  name: string;
  video: string;
  audio: string;
  audio_bytes: number;
  frames: string[];
  frame_every: number;
  width: number;
  height: number;
  fps: number;
  duration: number;
  seconds: number;
};

export type AudioClip = {
  name: string;
  duration: number;
  tempo: number;
  beats: number[]; // secunde
  energy: number[]; // 0–1 pe secundă, normalizat pe tot proiectul
  drops: { t: number; strength: number }[];
  mean: number;
  peak: number;
  peak_db: number;
};

export const TAG_LABELS: Record<string, { ro: string; en: string }> = {
  fireworks: { ro: "Artificii", en: "Fireworks" },
  confetti: { ro: "Confetti", en: "Confetti" },
  lights: { ro: "Lumini", en: "Lights" },
  crowd: { ro: "Mulțime", en: "Crowd" },
  hands_up: { ro: "Mâini sus", en: "Hands up" },
  artist: { ro: "Artist", en: "Artist" },
  wide: { ro: "Cadru larg", en: "Wide shot" },
  people: { ro: "Oameni", en: "People" },
};

export type FrameVision = {
  clip: string;
  frame: string; // cale relativă, pentru projectFile()
  t: number;
  energy: number;
  score: number; // 0–10
  tags: string[];
  bad: boolean;
  reason: string;
  source: "gemini" | "local";
};

/** F6: un moment ales, cu intervalul din clip (aliniat la beat) și poziția pe curba proiectului. */
export type Moment = {
  id: string; // „01”, „02”... în ordine cronologică
  clip: string;
  name: string;
  start: number;
  end: number;
  t: number;
  hype: number; // 0–10
  audio: number; // 0–1
  visual: number; // 0–1
  drop: boolean;
  tags: string[];
  reason: string;
  frame: string;
  bad: boolean;
  source: "gemini" | "local";
  /** F17: alte telefoane care au filmat același moment (clipuri sincronizate după sunet), cu scorul lor */
  angles?: { clip: string; name: string; t: number; hype: number | null; frame: string | null }[];
};

/** F17: clipurile filmate în același timp; `offsets` = secunda la care pornește fiecare pe timeline-ul clipului `ref`. */
export type SyncResult = {
  pairs: { a: string; b: string; offset: number; corr: number; ratio: number; overlap: number }[];
  groups: { ref: string; offsets: Record<string, number>; span: number; corr: number }[];
};

/** F13: coperta, 9:16 (story) și 4:5 (feed). */
export type Cover = {
  files: { story: string; feed: string };
  moment: string;
  clip: string;
  t: number;
  title: string;
  kicker: string;
  meta: string;
  frame: string;
  reason: string;
  /** ales de cod (true) sau de organizator */
  auto: boolean;
  /** momentele potrivite pentru copertă, cele mai bune primele */
  choices: string[];
  version: number;
  seconds: number;
  error?: string;
};

/** F7: hype reel-ul randat și de unde vine fiecare bucată. */
export type Reel = {
  file: string;
  poster: string;
  anchor: string;
  audio_start: number;
  duration: number;
  real_duration: number;
  width: number;
  height: number;
  fps: number;
  has_audio: boolean;
  bytes: number;
  seconds: number;
  cuts: {
    at: number;
    duration: number;
    role: string;
    moment: string;
    clip: string;
    name: string;
    src: number;
    hype: number;
    tags: string[];
    flash: boolean;
    /** tranziția spre bucata asta, terminată fix pe beat */
    transition: string;
    motion: string;
    fx: string[];
    speed: number;
    drop?: boolean;
    /** „plate” = carton negru cu text (Cinematic) */
    kind?: "shot" | "plate";
    peak?: boolean;
    /** corecția de expunere (eq brightness) și luminozitatea sursei */
    gain?: number;
    luma?: number;
  }[];
  /** cine a decis montajul: editorul AI (Gemini) sau algoritmul de rezervă */
  source: "gemini" | "algoritm";
  error?: string;
  concept: string;
  style: EditStyle;
  /** presetul folosit; `choice` = ce a ales organizatorul („auto” = l-a ales Gemini) */
  preset?: PresetId;
  preset_name?: string;
  choice?: "auto" | PresetId;
  spec?: Record<string, unknown>;
  duplicates?: string[];
  grade: string;
  font: string;
  version: number;
  texts: { text: string; start: number; end: number; position: string; animation: string; size: string; accent: string }[];
  tempo: number;
  beats: number[];
  /** finalul de 2 s (eveniment + bilete), doar la reel-uri de cel puțin 10 s */
  card: { at: number; duration: number; clip: string; src: number; line?: string } | null;
};

export type RecapLine = { start: number; end: number; text: string };

export type Recap = {
  file: string;
  poster: string;
  duration: number;
  script: { source: "gemini" | "local"; error?: string; variants: { lines: RecapLine[] }[]; chosen: number };
  /** replicile puse pe timeline, după durata reală a vocii */
  lines: RecapLine[];
  words: { text: string; start: number; end: number }[];
  words_source: "whisper" | "whisper parțial" | "estimat";
  subtitles?: SubtitleStyle;
  heard: string;
  tts: { provider: "edge" | "elevenlabs"; voices: string[]; speed: number; model?: string | null; fallback?: string | null };
  whisper: string;
  width: number;
  height: number;
  fps: number;
  has_audio: boolean;
  real_duration: number;
  bytes: number;
  seconds: number;
};

/** Ce a înțeles AI-ul despre eveniment (căutat pe web la începutul procesării); intră în toate textele. */
export type EventContext = {
  kind: string;
  kind_name: string;
  summary: string;
  audience: string;
  vocabulary: string[];
  avoid: string[];
  cta: string;
  link_label: string;
  sources: { title: string; url: string }[];
  source: "web" | "gemini" | "manual" | "local";
  error: string;
};

export type Analysis = {
  context?: EventContext;
  preprocess?: { clips: Record<string, PreparedClip>; seconds: number; footage_seconds: number };
  audio?: {
    clips: Record<string, AudioClip>;
    anchor: string;
    bpm: number;
    beats: number;
    drops: number;
    timeline: { energy: number[]; offsets: Record<string, number> };
    sync?: SyncResult;
    seconds: number;
  };
  moments?: {
    items: Moment[];
    candidates: number;
    target: number;
    weights: { audio: number; visual: number; drop_bonus: number };
    multicam?: boolean;
    seconds: number;
  };
  edit?: Omit<Reel, "file" | "poster" | "width" | "height" | "fps" | "has_audio" | "real_duration" | "bytes">;
  reel?: Reel;
  recap?: Recap;
  vision?: { frames: FrameVision[]; model: string; gemini: number; local: number; cached: number; requests: number; errors: string[]; seconds: number };
  kit?: Kit;
  week?: Week;
  cover?: Cover;
  timings?: Record<string, number>;
};

/** F9: textele pentru rețele și calendarul pe 7 zile. Structura o decide codul, textele Gemini. */
export type KitPost = { text: string; hashtags: string[]; title?: string; video: "reel" | "recap"; limit: number };
export type KitDay = {
  date: string;
  day: string;
  n: number;
  asset: "reel" | "recap" | "peak" | "carousel" | "crowd" | "story" | "tickets" | "thanks";
  where: string;
  time: string;
  what: string;
  moment: string | null;
  image: string | null;
  images: string[];
  tickets: boolean;
  link?: string;
  title: string;
  text: string;
};
export type Kit = {
  source: "gemini" | "local";
  error?: string;
  tone: (typeof TONES)[number];
  language: "ro" | "en";
  posts: { tiktok: KitPost; reels: KitPost; shorts: KitPost };
  calendar: KitDay[];
  seconds: number;
};

export const startProcessing = (id: string) => (isDemo(id) ? Promise.resolve(DEMO_STATUS) : request<Status>(`/projects/${id}/process`, { method: "POST" }));
/** „Editează din nou”: salvează stilul; serverul reface doar editul AI, reel-ul și recap-ul. */
export type QuickPreview = {
  file: string;
  seconds: number;
  reused_content: boolean;
  preset: PresetId;
  preset_name: string;
  concept: string;
  source: string;
  texts: string[];
  end_line: string;
  cuts: number;
  spec: Record<string, unknown>;
};
/** „Previzualizare rapidă”: primele 6 s la 360p, cu stilul din formular; proiectul nu se schimbă. */
export const quickPreview = (id: string, style: EditStyle): Promise<QuickPreview> => isDemo(id) ? demoOnly() : request<QuickPreview>(`/projects/${id}/preview`, { method: "POST", body: JSON.stringify(style) });

export const reedit = (id: string, style: EditStyle): Promise<Status> =>
  isDemo(id) ? demoOnly() : request<Status>(`/projects/${id}/edit`, { method: "POST", body: JSON.stringify(style) });
/** F9 / F14: rescrie textele și calendarul, opțional cu alt ton (video-urile rămân). */
/** F21: planul de postare pe 7 zile: pe fiecare zi, ce se postează (video / carusel / story), fișierele și textele pe platformă. */
export const WEEK_PLATFORMS = ["tiktok", "instagram", "youtube", "facebook"] as const;
export type WeekPlatform = (typeof WEEK_PLATFORMS)[number];
export type WeekPost = { platform: WeekPlatform; time: string; caption?: string; hashtags?: string[]; title?: string; alt?: string; link?: string };
export type WeekItem = {
  key: string;
  kind: "video" | "carousel" | "story";
  asset: string;
  files: string[];
  poster: string;
  duration?: number;
  preset?: string;
  track?: { id: string; title: string; artist: string; license?: string };
  text?: string;
  note?: string;
  link?: string;
  error?: string;
  posts: WeekPost[];
};
export type Week = {
  version: number;
  start: string;
  platforms: WeekPlatform[];
  tone: string;
  design: { font: string; grade: string; accent: string };
  language: string;
  source: "gemini" | "local";
  error: string;
  days: { n: number; date: string; weekday: string; theme: string; items: WeekItem[] }[];
  seconds: number;
};
export type WeekRequest = { start: string; platforms: WeekPlatform[]; tone: string; font: string; grade: string; accent: string };
/** Corectează ce a înțeles AI-ul despre eveniment: salvează descrierea și caută din nou (câteva secunde). */
export const updateContext = (id: string, about: string): Promise<EventContext> =>
  isDemo(id) ? demoOnly() : request<EventContext>(`/projects/${encodeURIComponent(id)}/context`, { method: "POST", body: JSON.stringify({ about }) });
export const makeWeek = (id: string, body: WeekRequest): Promise<Status> =>
  isDemo(id) ? demoOnly() : request<Status>(`/projects/${encodeURIComponent(id)}/week`, { method: "POST", body: JSON.stringify(body) });

export const rewriteTexts = (id: string, tone?: (typeof TONES)[number]): Promise<Status> =>
  isDemo(id) ? demoOnly() : request<Status>(`/projects/${id}/texts`, { method: "POST", body: JSON.stringify({ tone: tone ?? null }) });
/** F13: reface coperta cu alt moment și / sau alt titlu (gol = numele evenimentului). Răspunde direct (~1 s). */
export const makeCover = (id: string, moment?: string | null, title?: string | null): Promise<Cover> =>
  isDemo(id) ? demoOnly() : request<Cover>(`/projects/${id}/cover`, { method: "POST", body: JSON.stringify({ moment: moment ?? null, title: title ?? null }) });
/** F17: ce clipuri au fost filmate în același timp, după sunet (fără să proceseze proiectul). */
export const syncClips = (id: string) => request<SyncResult & { clips: number; seconds: number }>(`/projects/${id}/sync`, { method: "POST" });
export const getStatus = (id: string) => (isDemo(id) ? Promise.resolve(DEMO_STATUS) : request<Status>(`/projects/${id}/status`));
export const getAnalysis = (id: string) => (isDemo(id) ? demoJson<Analysis>("analysis.json") : request<Analysis>(`/projects/${id}/analysis`));

/** Așteaptă (polling la 1 s) până jobul pornit iese din coadă / procesare, cel mult `timeoutS`.
 *  `onTick` vede fiecare status intermediar (testele verifică pe el estimarea și pașii planificați). */
export async function waitDone(id: string, s: Status, onTick: (s: Status) => void = () => {}, timeoutS = 600): Promise<Status> {
  for (let i = 0; s.status === "queued" || s.status === "processing"; i++) {
    if (i >= timeoutS) throw new Error(`jobul nu s-a terminat în ${timeoutS} s (${s.status}, pasul ${s.step || "–"})`);
    onTick(s);
    await new Promise((r) => setTimeout(r, 1000));
    s = await getStatus(id);
  }
  return s;
}

/** Pornește procesarea și așteaptă să termine; `onTick` primește statusul la fiecare secundă. */
export async function processAndWait(id: string, onTick: (s: Status) => void = () => {}, timeoutS = 600): Promise<Status> {
  let s = await startProcessing(id);
  for (let i = 0; i < timeoutS && (s.status === "queued" || s.status === "processing"); i++) {
    onTick(s);
    await new Promise((r) => setTimeout(r, 1000));
    s = await getStatus(id);
  }
  onTick(s);
  return s;
}

/** Urcă un clip; `onProgress` primește 0–1 pe măsură ce pleacă octeții. */
export function uploadClip(projectId: string, file: File, onProgress: (p: number) => void): Promise<ServerClip> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/api/projects/${projectId}/clips`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve(JSON.parse(xhr.responseText)) : reject(new ApiError(xhr.status, detailOf(xhr.responseText))));
    xhr.onerror = () => reject(new ApiError(0, ""));
    const body = new FormData();
    body.append("file", file);
    xhr.send(body);
  });
}

export type Diagnostics = {
  version: string;
  uptime_s: number;
  server: { python: string; os: string; cpus: number; load: number[]; memory_mb: { total?: number; available?: number }; disk_gb: { total: number; free: number } };
  tools: { ffmpeg: string; ffprobe: string; librosa: string; numpy: string; "google-genai": string; "faster-whisper"?: string; "edge-tts"?: string };
  steps: string[];
  storage: { data_dir: string; data_dir_writable: boolean; db_mb: number };
  totals: { projects: number; clips: number; clips_gb: number; clips_minutes: number };
  limits: { max_clips: number; max_clip_seconds: number; max_clip_mb: number; extensions: string[] };
  config: Record<string, string | boolean>;
  elevenlabs?: {
    ok: boolean;
    error?: string;
    model?: string;
    tier?: string;
    used?: number;
    limit?: number;
    subscription_error?: string;
    voices?: Record<string, { ok: boolean; name?: string; category?: string; error?: string }>;
  };
  jobs: { running: string | null; queued: number };
  recent_projects: { id: string; name: string; status: string; created_at: string; clips: number; seconds: number; bytes: number }[];
};
