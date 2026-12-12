"use client";

import { useEffect } from "react";
import { gsap, still } from "@/lib/gsap";

/** Reflectorul din aură urmărește cursorul, cu întârziere, ca o lumină de scenă. Doar pe mouse. */
export function Spotlight() {
  useEffect(() => {
    if (still() || !matchMedia("(pointer: fine)").matches) return;
    const root = document.documentElement;
    const aura = document.querySelector(".aura");
    const pos = { x: innerWidth / 2, y: innerHeight * 0.3 };
    const apply = () => {
      root.style.setProperty("--mx", `${pos.x}px`);
      root.style.setProperty("--my", `${pos.y}px`);
    };
    const xTo = gsap.quickTo(pos, "x", { duration: 1.4, ease: "power3", onUpdate: apply });
    const yTo = gsap.quickTo(pos, "y", { duration: 1.4, ease: "power3", onUpdate: apply });
    const move = (e: PointerEvent) => {
      aura?.classList.add("lit");
      xTo(e.clientX);
      yTo(e.clientY);
    };
    addEventListener("pointermove", move, { passive: true });
    return () => removeEventListener("pointermove", move);
  }, []);
  return null;
}
