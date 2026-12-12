"use client";

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { CustomEase } from "gsap/CustomEase";
import { useGSAP } from "@gsap/react";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase, useGSAP);
  // aceleași curbe ca în CSS (--ease-out-soft, --ease-in-out-soft)
  CustomEase.create("glow-out", "0.23, 1, 0.32, 1");
  CustomEase.create("glow-in-out", "0.77, 0, 0.175, 1");
}

/** ?shot (screenshots.sh): Chrome headless nu rulează animațiile, deci arătăm direct starea finală. */
export const isShot = () => typeof window !== "undefined" && new URLSearchParams(location.search).has("shot");

export const reducedMotion = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Fără animații de intrare: captură de ecran sau reduced motion. */
export const still = () => isShot() || reducedMotion();

export { gsap, ScrollTrigger, SplitText, useGSAP };
