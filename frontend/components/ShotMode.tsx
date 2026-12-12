"use client";

import { MotionGlobalConfig } from "motion/react";

// ?shot în URL: animațiile Motion sar direct la starea finală.
// Chrome headless (scripts/screenshots.sh) nu rulează requestAnimationFrame, deci altfel ar rămâne invizibile.
if (typeof window !== "undefined" && new URLSearchParams(location.search).has("shot")) {
  MotionGlobalConfig.skipAnimations = true;
}

export function ShotMode() {
  return null;
}
