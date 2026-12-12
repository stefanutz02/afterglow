"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "ro" | "en";

// *cuvânt* = accentul italic din titlu (vezi <Rich>)
const ro = {
  nav: { how: "Cum funcționează", example: "Exemplu", events: "Evenimente", results: "Rezultate", calendar: "Calendar", start: "Începe" },
  footer: {
    madeBy: "Făcut de",
    at: "la Hackstage.ai 2026",
    credits: "Fotografii demo: Unsplash · Voce: elevenlabs.io",
  },
  ai: { made: "Made with AI", generated: "Generat cu AI", voice: "Voce ElevenLabs" },
  landing: {
    kicker: "Pentru festivaluri, cluburi și artiști",
    title: ["Concertul s-a", "terminat. Content-ul", "*abia începe.*"],
    lead: "Urci clipurile filmate cu telefonul. Afterglow ascultă muzica și mulțimea, găsește momentele cu cea mai mare energie și îți dă ",
    leadStrong: "o săptămână de postări gata montate",
    cta: "Creează un aftermovie",
    demo: "Vezi exemplul HACKSTAGE",
    stats: [
      ["~3 min", "de la upload la video gata"],
      ["3 + 12", "video și postări dintr-un upload"],
      ["pe beat", "fiecare tăietură cade pe ritm"],
    ],
    scoreMeta: "drop · lumini · 0:51",
    caption: ["Tot publicul a cântat", "refrenul ăsta."],
    curve: "Curba de energie",
    moments: "momente",
    howKicker: "Cum funcționează",
    howTitle: "Alegem momentele după *energie*, nu după vorbe.",
    howLead: "Uneltele de clipuri aleg după ce se vorbește. La un concert aproape nu se vorbește, așa că noi ascultăm sunetul și ne uităm la mulțime.",
    steps: [
      ["Urci 3–10 clipuri", "Filmate cu telefonul, MP4 sau MOV, până la 60 s fiecare."],
      ["Ascultăm și privim", "Beat-uri, volum și drop-uri din sunet, plus lumini, artificii și mâini sus din imagine."],
      ["Primești kitul", "Hype reel pe beat, recap cu voce și subtitrări, texte pentru fiecare rețea și calendar pe 7 zile."],
    ],
  },
  event: {
    kicker: "Eveniment nou",
    title: "Adaugă clipurile. Noi găsim momentele *bune*.",
    steps: ["Detalii", "Clipuri", "Procesare", "Rezultat"],
    about: "Despre eveniment",
    name: "Numele evenimentului",
    artist: "Artist sau line-up",
    date: "Data",
    city: "Oraș și locație",
    tickets: "Link spre bilete (pentru call-to-action)",
    language: "Limba postărilor",
    languages: ["Română", "English", "Ambele"],
    tone: "Tonul",
    tones: ["Energic", "Elegant", "Amuzant"],
    clips: "Clipuri",
    clipsHint: "MP4 sau MOV, până la 60 s fiecare",
    drop: "Trage aici clipurile de la eveniment",
    dropSub: "sau alege din calculator",
    left: (n: number) => (n === 1 ? "încă 1 clip" : `încă ${n} clipuri`),
    full: "Ai ajuns la 10 clipuri",
    useDemo: "Folosește clipurile demo HACKSTAGE",
    remove: "Șterge clipul",
    tooLong: (f: string) => `${f} are peste 60 s și nu a fost adăugat.`,
    badType: (f: string) => `${f} nu e MP4 sau MOV.`,
    loaded: "material încărcat",
    estimate: "timp estimat de procesare",
    output: "3 video + 12 postări",
    outputLabel: "ce primești",
    submit: "Creează aftermovie-ul",
    needClips: "Adaugă cel puțin 3 clipuri",
    saving: "Salvez evenimentul",
    nameRequired: "Scrie numele evenimentului.",
    saveError: "Nu am putut salva evenimentul. Verifică internetul și încearcă din nou.",
  },
  processing: {
    title: "Ascultăm concertul. *Încă puțin.*",
    left: (s: string) => `~${s} rămase`,
    done: "Gata",
    stepsLabel: "Pași",
    steps: [
      ["Pregătesc clipurile", "720p · 30 fps"],
      ["Analizez sunetul", "beat-uri · BPM · drop-uri"],
      ["Caut momentele bune", "cadre analizate"],
      ["Montez pe beat", "hype reel + recap"],
      ["Generez vocea și subtitrările", "ElevenLabs · română"],
      ["Scriu postările", "TikTok, Instagram, Shorts"],
    ],
    curveTitle: "Sunet + mulțime + lumini, secundă cu secundă",
    found: "momente găsite",
    best: "cel mai mare scor",
    bpm: "BPM",
    foundTitle: "Momente găsite până acum",
    scoreHint: "scor 0–10 · sunet 60% + imagine 40%",
    searching: "se caută…",
    see: "Vezi rezultatul",
  },
  result: {
    ready: (t: string) => `Gata în ${t}`,
    title: "Aftermovie-ul tău e *gata.*",
    zip: "Descarcă tot (ZIP)",
    kit: "Vezi kitul de postare",
    tabs: ["Hype reel", "Recap", "Copertă"],
    curve: (d: string) => `Curba de energie · ${d} de material`,
    kept: (n: number, c: number) => `Am păstrat ${n} momente din ${c} de secunde candidate`,
    cuts: "tăieturi pe beat",
    avg: "scor mediu",
    whyTitle: "Momentele pe care le-am ales și de ce",
    whyHint: "sortate după scor",
    score: "scor",
    play: "Pornește previzualizarea",
    pause: "Pauză",
    download: "Descarcă",
    kitShort: "Kit postare",
  },
  kit: {
    kicker: (lang: string, tone: string) => `Kit de postare · ${lang} · ton ${tone}`,
    title: "Gata de postat. *Toată săptămâna.*",
    download: "Descarcă kitul",
    copy: "Copiază",
    copied: "Copiat",
    chars: "caractere",
    calTitle: "Calendarul de postare · 7 zile după eveniment",
    calHint: "orele sunt alese după când e publicul cel mai activ",
    today: "azi",
    tickets: "Link bilete",
    noVoice: "fără voce",
    withVoice: "voce + subtitrări",
    ctaTickets: "CTA bilete",
  },
  notFound: { title: "Pagina asta nu *există.*", back: "Înapoi la început" },
};

type Dict = typeof ro;

const en: Dict = {
  nav: { how: "How it works", example: "Example", events: "Events", results: "Results", calendar: "Calendar", start: "Start" },
  footer: {
    madeBy: "Made by",
    at: "at Hackstage.ai 2026",
    credits: "Demo photos: Unsplash · Voice: elevenlabs.io",
  },
  ai: { made: "Made with AI", generated: "AI-generated", voice: "ElevenLabs voice" },
  landing: {
    kicker: "For festivals, clubs and artists",
    title: ["The show is", "over. The content", "*starts now.*"],
    lead: "Upload the clips you shot on your phone. Afterglow listens to the music and the crowd, finds the highest-energy moments and hands you ",
    leadStrong: "a week of ready-to-post edits",
    cta: "Create an aftermovie",
    demo: "Watch the HACKSTAGE example",
    stats: [
      ["~3 min", "from upload to finished video"],
      ["3 + 12", "videos and posts from one upload"],
      ["on beat", "every cut lands on the rhythm"],
    ],
    scoreMeta: "drop · lights · 0:51",
    caption: ["The whole crowd sang", "this chorus."],
    curve: "Energy curve",
    moments: "moments",
    howKicker: "How it works",
    howTitle: "We pick moments by *energy*, not by words.",
    howLead: "Clipping tools pick what people say. At a concert almost nobody talks, so we listen to the sound and watch the crowd.",
    steps: [
      ["Upload 3–10 clips", "Shot on a phone, MP4 or MOV, up to 60 s each."],
      ["We listen and watch", "Beats, loudness and drops from the audio, plus lights, fireworks and hands up from the picture."],
      ["Get the kit", "A hype reel on the beat, a voiced recap with subtitles, captions for every network and a 7-day calendar."],
    ],
  },
  event: {
    kicker: "New event",
    title: "Add your clips. We find the *good* moments.",
    steps: ["Details", "Clips", "Processing", "Result"],
    about: "About the event",
    name: "Event name",
    artist: "Artist or line-up",
    date: "Date",
    city: "City and venue",
    tickets: "Ticket link (for the call to action)",
    language: "Post language",
    languages: ["Română", "English", "Both"],
    tone: "Tone",
    tones: ["Energetic", "Elegant", "Funny"],
    clips: "Clips",
    clipsHint: "MP4 or MOV, up to 60 s each",
    drop: "Drop your event clips here",
    dropSub: "or choose from your computer",
    left: (n: number) => (n === 1 ? "1 more clip" : `${n} more clips`),
    full: "You've reached 10 clips",
    useDemo: "Use the HACKSTAGE demo clips",
    remove: "Remove clip",
    tooLong: (f: string) => `${f} is longer than 60 s and was not added.`,
    badType: (f: string) => `${f} is not MP4 or MOV.`,
    loaded: "footage uploaded",
    estimate: "estimated processing time",
    output: "3 videos + 12 posts",
    outputLabel: "what you get",
    submit: "Create the aftermovie",
    needClips: "Add at least 3 clips",
    saving: "Saving the event",
    nameRequired: "Enter the event name.",
    saveError: "We couldn't save the event. Check your connection and try again.",
  },
  processing: {
    title: "Listening to the show. *Almost there.*",
    left: (s: string) => `~${s} left`,
    done: "Done",
    stepsLabel: "Steps",
    steps: [
      ["Preparing the clips", "720p · 30 fps"],
      ["Analysing the sound", "beats · BPM · drops"],
      ["Finding the good moments", "frames analysed"],
      ["Cutting on the beat", "hype reel + recap"],
      ["Generating voice and subtitles", "ElevenLabs · English"],
      ["Writing the posts", "TikTok, Instagram, Shorts"],
    ],
    curveTitle: "Sound + crowd + lights, second by second",
    found: "moments found",
    best: "top score",
    bpm: "BPM",
    foundTitle: "Moments found so far",
    scoreHint: "score 0–10 · sound 60% + picture 40%",
    searching: "searching…",
    see: "See the result",
  },
  result: {
    ready: (t: string) => `Ready in ${t}`,
    title: "Your aftermovie is *ready.*",
    zip: "Download all (ZIP)",
    kit: "Open the posting kit",
    tabs: ["Hype reel", "Recap", "Cover"],
    curve: (d: string) => `Energy curve · ${d} of footage`,
    kept: (n: number, c: number) => `We kept ${n} moments out of ${c} candidate seconds`,
    cuts: "cuts on the beat",
    avg: "avg score",
    whyTitle: "The moments we picked and why",
    whyHint: "sorted by score",
    score: "score",
    play: "Play preview",
    pause: "Pause",
    download: "Download",
    kitShort: "Posting kit",
  },
  kit: {
    kicker: (lang: string, tone: string) => `Posting kit · ${lang} · ${tone} tone`,
    title: "Ready to post. *All week.*",
    download: "Download the kit",
    copy: "Copy",
    copied: "Copied",
    chars: "characters",
    calTitle: "Posting calendar · 7 days after the event",
    calHint: "times are picked for when your audience is most active",
    today: "today",
    tickets: "Ticket link",
    noVoice: "no voice",
    withVoice: "voice + subtitles",
    ctaTickets: "Ticket CTA",
  },
  notFound: { title: "This page doesn't *exist.*", back: "Back to start" },
};

const dicts: Record<Lang, Dict> = { ro, en };

const LangContext = createContext<{ lang: Lang; t: Dict; setLang: (l: Lang) => void }>({
  lang: "ro",
  t: ro,
  setLang: () => {},
});

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ro");

  useEffect(() => {
    // ?lang=en în link are prioritate (pentru link-uri trimise juriului)
    const saved = new URLSearchParams(location.search).get("lang") ?? localStorage.getItem("ag-lang");
    if (saved === "ro" || saved === "en") setLangState(saved);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = (l: Lang) => {
    setLangState(l);
    localStorage.setItem("ag-lang", l);
  };

  return <LangContext.Provider value={{ lang, t: dicts[lang], setLang }}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);

/** Transformă „text *accent*” în text cu cuvântul accentuat în serif italic. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("*").map((part, i) =>
        i % 2 ? (
          <span key={i} className="accent">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}
