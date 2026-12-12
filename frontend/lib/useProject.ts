"use client";

import { useEffect, useState } from "react";
import { DEMO_ID, getProject, isDemo, type Project } from "./api";

const KEY = "ag-project";

export const rememberProject = (id: string) => !isDemo(id) && localStorage.setItem(KEY, id);

/** Proiectul din ?id= (sau ultimul creat în browserul ăsta) + dacă s-a terminat încărcarea.
 *  Fără proiect (sau cu `?id=demo`), ecranele arată proiectul demo Hackstage, procesat real și copiat static (F12). */
export function useProjectLoad(): [Project | null, boolean] {
  const [project, setProject] = useState<Project | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const id = new URLSearchParams(location.search).get("id") ?? localStorage.getItem(KEY) ?? DEMO_ID;
    getProject(id)
      .then((p) => {
        setProject(p);
        rememberProject(p.id);
      })
      .catch(() => (isDemo(id) ? undefined : getProject(DEMO_ID).then(setProject).catch(() => {}))) // proiect șters sau API oprit: demo
      .finally(() => setLoaded(true));
  }, []);

  return [project, loaded];
}

export const useProject = () => useProjectLoad()[0];
