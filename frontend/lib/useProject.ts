"use client";

import { useEffect, useState } from "react";
import { getProject, type Project } from "./api";

const KEY = "ag-project";

export const rememberProject = (id: string) => localStorage.setItem(KEY, id);

/** Proiectul din ?id= (sau ultimul creat în browserul ăsta) + dacă s-a terminat încărcarea. Fără proiect, ecranele rămân pe demo. */
export function useProjectLoad(): [Project | null, boolean] {
  const [project, setProject] = useState<Project | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const id = new URLSearchParams(location.search).get("id") ?? localStorage.getItem(KEY);
    if (!id) return setLoaded(true);
    getProject(id)
      .then((p) => {
        setProject(p);
        rememberProject(p.id);
      })
      .catch(() => {}) // proiect șters sau API oprit: rămânem pe demo
      .finally(() => setLoaded(true));
  }, []);

  return [project, loaded];
}

export const useProject = () => useProjectLoad()[0];
