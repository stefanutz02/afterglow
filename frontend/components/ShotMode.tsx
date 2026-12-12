"use client";

import { useEffect } from "react";
import { MotionGlobalConfig } from "motion/react";

// ?shot în URL: animațiile Motion sar direct la starea finală.
// Chrome headless (scripts/screenshots.sh) nu rulează requestAnimationFrame, deci altfel ar rămâne invizibile.
const shot = typeof window !== "undefined" && new URLSearchParams(location.search).has("shot");
if (shot) {
  MotionGlobalConfig.skipAnimations = true;
  document.documentElement.classList.add("shot");
}

export function ShotMode() {
  // ?shot#ancoră: --screenshot iese negru pe o pagină derulată, așa că ascundem ce e înaintea ancorei
  useEffect(() => {
    if (!shot || !location.hash) return;
    const target = document.getElementById(location.hash.slice(1));
    if (!target) return;
    let el: Element | null = target;
    while (el && el.id !== "main") {
      let prev = el.previousElementSibling;
      while (prev) {
        (prev as HTMLElement).style.display = "none";
        prev = prev.previousElementSibling;
      }
      el = el.parentElement;
    }
    scrollTo(0, 0);
  }, []);
  return null;
}
