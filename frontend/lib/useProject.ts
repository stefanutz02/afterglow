"use client";

import { useEffect, useState } from "react";
import { getProject, type Project } from "./api";

const KEY = "ag-project";

export const rememberProject = (id: string) => localStorage.setItem(KEY, id);

/** Proiectul din ?id= (sau ultimul creat în browserul ăsta). Fără proiect, ecranele rămân pe demo. */
export function useProject() {
  const [project, setProject] = useState<Project | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(location.search).get("id") ?? localStorage.getItem(KEY);
    if (!id) return;
    getProject(id)
      .then((p) => {
        setProject(p);
        rememberProject(p.id);
      })
      .catch(() => {}); // proiect șters sau API oprit: rămânem pe demo
  }, []);

  return project;
}
