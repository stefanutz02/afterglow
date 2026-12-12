// Clientul pentru backend-ul de pe Contabo. Local: NEXT_PUBLIC_API_URL=http://localhost:8710 în .env.local.
export const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://api-afterglow.erainnovations.ro";

export const LANGUAGES = ["ro", "en", "both"] as const;
export const TONES = ["energic", "elegant", "amuzant"] as const;

export type ProjectInput = {
  name: string;
  artist: string;
  date: string;
  city: string;
  tickets: string;
  language: (typeof LANGUAGES)[number];
  tone: (typeof TONES)[number];
};

export type Project = ProjectInput & { id: string; status: string; created_at: string; updated_at: string };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

export const createProject = (data: ProjectInput) => request<Project>("/projects", { method: "POST", body: JSON.stringify(data) });

export const getProject = (id: string) => request<Project>(`/projects/${encodeURIComponent(id)}`);
