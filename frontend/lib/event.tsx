"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { DEFAULT_STYLE, type EditStyle } from "@/lib/api";

export type EventForm = {
  name: string;
  artist: string;
  date: string;
  city: string;
  tickets: string;
  about: string;
  language: 0 | 1 | 2; // ro / en / ambele
  tone: 0 | 1 | 2; // energic / elegant / amuzant
  theme: 0 | 1 | 2; // atmosferă / nostalgie / anunț artist
  style: EditStyle; // cum vrea editul (editorul AI)
};

export type Clip = {
  id: string;
  name: string;
  duration: number;
  thumb: string; // object URL sau imagine demo
  file?: File; // lipsește la clipurile demo
  progress?: number; // 0–1 în faza curentă (comprimare sau upload)
  phase?: "compress" | "upload" | "done" | "error";
  sent?: File; // fișierul comprimat (sau originalul), păstrat pentru reîncercare
  sentSize?: number;
  compressed?: boolean;
  serverId?: string; // setat după ce serverul l-a primit
  error?: string;
};

const EMPTY: EventForm = { name: "", artist: "", date: "", city: "", tickets: "", about: "", language: 0, tone: 0, theme: 0, style: DEFAULT_STYLE };

const EventContext = createContext<{
  form: EventForm;
  setForm: (f: EventForm) => void;
  clips: Clip[];
  setClips: (fn: (c: Clip[]) => Clip[]) => void;
}>({ form: EMPTY, setForm: () => {}, clips: [], setClips: () => {} });

export function EventProvider({ children }: { children: ReactNode }) {
  const [form, setFormState] = useState<EventForm>(EMPTY);
  // Clipurile stau doar în memorie: fișierele nu se pot salva în localStorage.
  const [clips, setClips] = useState<Clip[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem("ag-event");
    if (saved) {
      const f = JSON.parse(saved);
      setFormState({ ...EMPTY, ...f, style: { ...DEFAULT_STYLE, ...(f.style || {}) } });
    }
  }, []);

  const setForm = (f: EventForm) => {
    setFormState(f);
    localStorage.setItem("ag-event", JSON.stringify(f));
  };

  return <EventContext.Provider value={{ form, setForm, clips, setClips }}>{children}</EventContext.Provider>;
}

export const useEvent = () => useContext(EventContext);
