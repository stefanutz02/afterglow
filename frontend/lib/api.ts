// Clientul pentru backend-ul de pe Contabo. Local: NEXT_PUBLIC_API_URL=http://localhost:8710 în .env.local.
export const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://api-afterglow.erainnovations.ro";

export const LANGUAGES = ["ro", "en", "both"] as const;
export const TONES = ["energic", "elegant", "amuzant"] as const;
export const MAX_CLIP_MB = 500;

export type ProjectInput = {
  name: string;
  artist: string;
  date: string;
  city: string;
  tickets: string;
  language: (typeof LANGUAGES)[number];
  tone: (typeof TONES)[number];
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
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
export const getProject = (id: string) => request<Project>(`/projects/${encodeURIComponent(id)}`);
export const deleteProject = (id: string) => request<void>(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
export const deleteClip = (projectId: string, clipId: string) => request<void>(`/projects/${projectId}/clips/${clipId}`, { method: "DELETE" });

export const fileUrl = (path: string) => `${API_URL}${path}`;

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
  tools: { ffmpeg: string; ffprobe: string };
  storage: { data_dir: string; data_dir_writable: boolean; db_mb: number };
  totals: { projects: number; clips: number; clips_gb: number; clips_minutes: number };
  limits: { max_clips: number; max_clip_seconds: number; max_clip_mb: number; extensions: string[] };
  config: Record<string, string | boolean>;
  recent_projects: { id: string; name: string; status: string; created_at: string; clips: number; seconds: number; bytes: number }[];
};
