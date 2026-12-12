// Generat din backend/presets.py (python: presets.catalog). Nu edita de mână: regenerează când se schimbă presetele.
// /diagnostic/ verifică dacă e la zi față de /api/editor.

export const PRESET_SPECS = {
  "mainstage": {
    "beats_intro": [
      4,
      8
    ],
    "beats_main": [
      1,
      2
    ],
    "burst": 4,
    "burst_beats": 1,
    "pace": 0.0,
    "faster_on_drop": true,
    "transitions": [
      "whip",
      "flash"
    ],
    "transition_rate": "rare",
    "intro": "none",
    "chapters": false,
    "motion": "push_in",
    "slow_intro": 0.5,
    "speed_ramp": true,
    "punch_on_drop": false,
    "fx": [],
    "fx_intensity": 1.0,
    "fx_drop_only": true,
    "grade": "golden",
    "grade_intensity": 1.0,
    "grain": 0.0,
    "vignette": true,
    "bloom": true,
    "font": "anton",
    "text_size": "xl",
    "uppercase": true,
    "text_position": "top",
    "text_animation": "fade",
    "text_mode": "title",
    "max_texts": 1,
    "accent": "",
    "texts": [],
    "card": true,
    "end_line": ""
  },
  "warehouse": {
    "beats_intro": [
      2,
      2
    ],
    "beats_main": [
      2,
      2
    ],
    "burst": 4,
    "burst_beats": 1,
    "pace": 0.0,
    "faster_on_drop": true,
    "transitions": [
      "strobe"
    ],
    "transition_rate": "normal",
    "intro": "none",
    "chapters": false,
    "motion": "static",
    "slow_intro": 1.0,
    "speed_ramp": false,
    "punch_on_drop": false,
    "fx": [
      "freeze"
    ],
    "fx_intensity": 1.0,
    "fx_drop_only": true,
    "grade": "cold_mono",
    "grade_intensity": 1.0,
    "grain": 0.6,
    "vignette": false,
    "bloom": false,
    "font": "space",
    "text_size": "s",
    "uppercase": true,
    "text_position": "lower_left",
    "text_animation": "cut",
    "text_mode": "stamp",
    "max_texts": 2,
    "accent": "",
    "texts": [],
    "card": true,
    "end_line": ""
  },
  "sunset": {
    "beats_intro": [
      3,
      4
    ],
    "beats_main": [
      2,
      4
    ],
    "burst": 0,
    "burst_beats": 1,
    "pace": 0.0,
    "faster_on_drop": true,
    "transitions": [],
    "transition_rate": "normal",
    "intro": "fade_white",
    "chapters": false,
    "motion": "slow_push",
    "slow_intro": 0.75,
    "speed_ramp": false,
    "punch_on_drop": false,
    "fx": [],
    "fx_intensity": 1.0,
    "fx_drop_only": true,
    "grade": "pastel",
    "grade_intensity": 1.0,
    "grain": 0.25,
    "vignette": false,
    "bloom": false,
    "font": "caveat",
    "text_size": "l",
    "uppercase": false,
    "text_position": "top",
    "text_animation": "fade",
    "text_mode": "pov",
    "max_texts": 1,
    "accent": "",
    "texts": [],
    "card": true,
    "end_line": ""
  },
  "velocity": {
    "beats_intro": [
      2,
      2
    ],
    "beats_main": [
      1,
      2
    ],
    "burst": 4,
    "burst_beats": 1,
    "pace": 0.0,
    "faster_on_drop": true,
    "transitions": [
      "zoom_punch"
    ],
    "transition_rate": "normal",
    "intro": "none",
    "chapters": false,
    "motion": "static",
    "slow_intro": 1.0,
    "speed_ramp": true,
    "punch_on_drop": true,
    "fx": [
      "rgb_split",
      "shake"
    ],
    "fx_intensity": 1.0,
    "fx_drop_only": true,
    "grade": "punchy",
    "grade_intensity": 1.0,
    "grain": 0.0,
    "vignette": false,
    "bloom": false,
    "font": "montserrat",
    "text_size": "l",
    "uppercase": true,
    "text_position": "center",
    "text_animation": "word_by_word",
    "text_mode": "words",
    "max_texts": 2,
    "accent": "",
    "texts": [],
    "card": true,
    "end_line": ""
  },
  "cinematic": {
    "beats_intro": [
      4,
      8
    ],
    "beats_main": [
      4,
      6
    ],
    "burst": 0,
    "burst_beats": 1,
    "pace": 0.0,
    "faster_on_drop": false,
    "transitions": [],
    "transition_rate": "normal",
    "intro": "fade_black",
    "chapters": true,
    "motion": "slow_push",
    "slow_intro": 0.5,
    "speed_ramp": false,
    "punch_on_drop": false,
    "fx": [],
    "fx_intensity": 1.0,
    "fx_drop_only": true,
    "grade": "teal_orange",
    "grade_intensity": 1.0,
    "grain": 0.0,
    "vignette": true,
    "bloom": false,
    "font": "playfair",
    "text_size": "m",
    "uppercase": false,
    "text_position": "center",
    "text_animation": "fade",
    "text_mode": "plates",
    "max_texts": 1,
    "accent": "",
    "texts": [],
    "card": true,
    "end_line": ""
  },
  "pov": {
    "beats_intro": [
      2,
      2
    ],
    "beats_main": [
      2,
      2
    ],
    "burst": 0,
    "burst_beats": 1,
    "pace": 0.0,
    "faster_on_drop": false,
    "transitions": [],
    "transition_rate": "normal",
    "intro": "none",
    "chapters": false,
    "motion": "static",
    "slow_intro": 1.0,
    "speed_ramp": false,
    "punch_on_drop": false,
    "fx": [],
    "fx_intensity": 1.0,
    "fx_drop_only": true,
    "grade": "natural",
    "grade_intensity": 1.0,
    "grain": 0.0,
    "vignette": false,
    "bloom": false,
    "font": "inter",
    "text_size": "s",
    "uppercase": false,
    "text_position": "top",
    "text_animation": "cut",
    "text_mode": "caption",
    "max_texts": 1,
    "accent": "",
    "texts": [],
    "card": true,
    "end_line": ""
  }
} as const;

export type StyleSpec = {
  beats_intro: readonly [number, number];
  beats_main: readonly [number, number];
  burst: number;
  burst_beats: number;
  pace: number;
  faster_on_drop: boolean;
  transitions: readonly string[];
  transition_rate: "rare" | "normal" | "often";
  intro: "none" | "fade_white" | "fade_black";
  chapters: boolean;
  motion: "static" | "push_in" | "slow_push";
  slow_intro: number;
  speed_ramp: boolean;
  punch_on_drop: boolean;
  fx: readonly string[];
  fx_intensity: number;
  fx_drop_only: boolean;
  grade: string;
  grade_intensity: number;
  grain: number;
  vignette: boolean;
  bloom: boolean;
  font: string;
  text_size: "s" | "m" | "l" | "xl";
  uppercase: boolean;
  text_position: "top" | "center" | "lower" | "lower_left";
  text_animation: "fade" | "cut" | "slide_up" | "typewriter" | "word_by_word" | "pop";
  text_mode: string;
  max_texts: number;
  accent: string;
  texts: readonly string[];
  card: boolean;
  end_line: string;
};
