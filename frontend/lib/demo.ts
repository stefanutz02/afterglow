// Proiectul demo HACKSTAGE (F12). Are aceeași formă pe care o va trimite backend-ul în project.json,
// ca ecranele să poată trece pe date reale fără să se schimbe.

import type { Lang } from "./i18n";

type Bi = Record<Lang, string>;

export type Moment = {
  id: string;
  t: number; // secunda pe curba de energie
  clip: string;
  range: string;
  img: string;
  score: number;
  tags: Bi[];
  why: Bi;
};

export const DURATION = 283; // 4:43 de material
export const BPM = 128;
export const CUTS = 32;
export const CANDIDATES = 142;

export const clips = [
  { name: "IMG_4021.MOV", duration: 42, img: "/demo/c1.jpg" },
  { name: "IMG_4027.MOV", duration: 58, img: "/demo/c2.jpg" },
  { name: "drop_final.mp4", duration: 31, img: "/demo/c3.jpg" },
  { name: "crowd_2.mp4", duration: 47, img: "/demo/c6.jpg" },
  { name: "IMG_4040.MOV", duration: 25, img: "/demo/c4.jpg" },
  { name: "artificii.MOV", duration: 49, img: "/demo/c7.jpg" },
];

const tag = (ro: string, en: string): Bi => ({ ro, en });
const DROP = tag("Drop", "Drop");
const LIGHTS = tag("Lumini", "Lights");
const HANDS = tag("Mâini sus", "Hands up");
const CROWD = tag("Mulțime", "Crowd");
const CONFETTI = tag("Confetti", "Confetti");

export const moments: Moment[] = [
  {
    id: "01", t: 9, clip: "artificii.MOV", range: "0:09–0:12", img: "/demo/c7.jpg", score: 7.2, tags: [LIGHTS, HANDS],
    why: {
      ro: "Luminile se aprind pe toată scena chiar la intrarea artistului: un început puternic pentru recap.",
      en: "The lights flood the whole stage right as the artist walks on: a strong opening for the recap.",
    },
  },
  {
    id: "02", t: 51, clip: "IMG_4021.MOV", range: "0:51–0:55", img: "/demo/c1.jpg", score: 9.4, tags: [DROP, LIGHTS],
    why: {
      ro: "Drop-ul principal: volumul crește cu 38% față de restul clipului, iar luminile se aprind pe tot ecranul.",
      en: "The main drop: loudness jumps 38% above the rest of the clip and the lights fill the whole frame.",
    },
  },
  {
    id: "03", t: 76, clip: "IMG_4027.MOV", range: "0:04–0:08", img: "/demo/c2.jpg", score: 7.6, tags: [CROWD, HANDS],
    why: {
      ro: "Inimi făcute cu mâinile în primul rând, pe o frază lentă: bun pentru recap, sub voce.",
      en: "Heart hands in the front row over a slow phrase: good under the voiceover in the recap.",
    },
  },
  {
    id: "04", t: 118, clip: "drop_final.mp4", range: "0:28–0:31", img: "/demo/c3.jpg", score: 8.1, tags: [CONFETTI],
    why: {
      ro: "Confetti exact pe primul beat după pauză. Momentul ideal pentru prima secundă a reel-ului.",
      en: "Confetti right on the first beat after the break. The ideal first second for the reel.",
    },
  },
  {
    id: "05", t: 178, clip: "IMG_4040.MOV", range: "0:16–0:20", img: "/demo/c4.jpg", score: 8.7, tags: [HANDS, CROWD],
    why: {
      ro: "Publicul cântă refrenul: se aud vocile mulțimii, nu doar boxele, și peste 60% din cadru sunt mâini ridicate.",
      en: "The crowd sings the chorus: you hear voices, not just speakers, and over 60% of the frame is raised hands.",
    },
  },
  {
    id: "06", t: 236, clip: "crowd_2.mp4", range: "0:12–0:16", img: "/demo/c6.jpg", score: 9.1, tags: [CONFETTI, LIGHTS],
    why: {
      ro: "Tunurile de confetti pornesc exact pe beat, iar spectrul de culori e cel mai bogat din tot materialul.",
      en: "The confetti cannons fire right on the beat, with the richest colour range in all the footage.",
    },
  },
];

export const byScore = [...moments].sort((a, b) => b.score - a.score);

// Curba de energie: un punct pe secundă, 0–1. Deterministă, ca demo-ul să arate la fel de fiecare dată.
export const energy: number[] = (() => {
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const peaks = moments.map((m) => ({ t: m.t, h: (m.score - 5) / 5.2, w: m.score > 9 ? 9 : 6 }));
  const out: number[] = [];
  let wobble = 0;
  for (let s = 0; s <= DURATION; s++) {
    wobble = wobble * 0.82 + (rand() - 0.5) * 0.09;
    let v = 0.3 + 0.06 * Math.sin(s / 9) + wobble;
    if (s > 125 && s < 160) v -= 0.12; // pauza dintre piese
    for (const p of peaks) v += p.h * 0.62 * Math.exp(-((s - p.t) ** 2) / (2 * p.w ** 2));
    out.push(Math.min(1, Math.max(0.05, v)));
  }
  return out;
})();

export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export const posts: { id: string; short: string; name: string; text: Bi; tags: string; source: "reel" | "recap"; limit: number; title?: Bi }[] = [
  {
    id: "tiktok", short: "TT", name: "TikTok", source: "reel", limit: 2200,
    text: {
      ro: "POV: ai stat 24 de ore treaz și ai prins drop-ul ăsta 🔥 Ziua 1 la HACKSTAGE, în 18 secunde.",
      en: "POV: you stayed up 24 hours and caught this drop 🔥 Day 1 at HACKSTAGE in 18 seconds.",
    },
    tags: "#hackstage #bucuresti #festivalvibes #aftermovie #fyp",
  },
  {
    id: "reels", short: "IG", name: "Instagram Reels", source: "recap", limit: 2200,
    text: {
      ro: "350 de echipe. 24 de ore. Un singur drop care a ridicat toată sala. Recap-ul primei zile e aici. Ne vedem la ediția următoare: link în bio.",
      en: "350 teams. 24 hours. One drop that lifted the whole room. Day 1 recap is here. See you next edition: link in bio.",
    },
    tags: "#hackstage2026 #halo #recap",
  },
  {
    id: "shorts", short: "YT", name: "YouTube Shorts", source: "reel", limit: 100,
    title: {
      ro: "HACKSTAGE 2026: drop-ul de la 0:51 pe care l-a cântat toată sala",
      en: "HACKSTAGE 2026: the 0:51 drop the whole room sang",
    },
    text: {
      ro: "Ziua 1 la HACKSTAGE, București. Biletele pentru ediția următoare: hackstage.ai/2027",
      en: "Day 1 at HACKSTAGE, Bucharest. Tickets for the next edition: hackstage.ai/2027",
    },
    tags: "#shorts #hackstage",
  },
];

export const calendar: { day: Bi; date: number; img: string; title: Bi; where: string; time: string; tickets?: boolean }[] = [
  { day: { ro: "Dum", en: "Sun" }, date: 13, img: "/demo/c1.jpg", title: { ro: "Hype reel", en: "Hype reel" }, where: "TikTok", time: "19:00" },
  { day: { ro: "Lun", en: "Mon" }, date: 14, img: "/demo/c4.jpg", title: { ro: "Recap cu voce", en: "Voiced recap" }, where: "Reels", time: "18:30" },
  { day: { ro: "Mar", en: "Tue" }, date: 15, img: "/demo/c3.jpg", title: { ro: "Momentul confetti", en: "The confetti moment" }, where: "Shorts", time: "20:00" },
  { day: { ro: "Mie", en: "Wed" }, date: 16, img: "/demo/c6.jpg", title: { ro: "Carusel: top 5 cadre", en: "Carousel: top 5 shots" }, where: "Instagram", time: "12:00" },
  { day: { ro: "Joi", en: "Thu" }, date: 17, img: "/demo/c5.jpg", title: { ro: "Mulțimea cântă", en: "The crowd sings" }, where: "TikTok", time: "19:30" },
  { day: { ro: "Vin", en: "Fri" }, date: 18, img: "/demo/c2.jpg", title: { ro: "„Ai fost acolo?”", en: "“Were you there?”" }, where: "Stories", time: "21:00" },
  { day: { ro: "Sâm", en: "Sat" }, date: 19, img: "/demo/c7.jpg", title: { ro: "Anunț ediția 2027", en: "2027 edition teaser" }, where: "", time: "", tickets: true },
];

// Subtitrările recap-ului, cuvânt cu cuvânt (în aplicația reală vin din faster-whisper)
export const recapLines: Record<Lang, string[][]> = {
  ro: [["350 de echipe.", "24 de ore."], ["Un singur", "drop."], ["Tot publicul", "a cântat."]],
  en: [["350 teams.", "24 hours."], ["One single", "drop."], ["The whole crowd", "sang along."]],
};
