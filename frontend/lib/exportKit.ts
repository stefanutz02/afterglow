// F16: tot kitul într-un ZIP: video-urile, coperțile, textele, calendarul (.ics, se importă în Google / Apple Calendar),
// cadrele pentru carusel și „de ce am ales” fiecare moment. Se face în browser, deci merge și pe proiectul demo static.
import { projectFile, type Analysis, type Kit, type Week, type WeekItem } from "@/lib/api";
import { makeZip, type ZipEntry } from "@/lib/zip";

export const NETWORKS = { tiktok: "TikTok", reels: "Instagram Reels", shorts: "YouTube Shorts" } as const;

type Labels = { generated: string; calTitle: string };

/** Textele pentru rețele și calendarul, ca text simplu (și fișierul „texte.txt” din arhivă). */
export function kitText(eventName: string, kit: Kit, l: Labels): string {
  const posts = (Object.keys(NETWORKS) as (keyof typeof NETWORKS)[]).map((id) => {
    const p = kit.posts[id];
    const tags = p.hashtags.map((h) => `#${h}`).join(" ");
    return `\n## ${NETWORKS[id]}\n\n${[p.title, p.text, tags].filter(Boolean).join("\n\n")}`;
  });
  const days = kit.calendar.map((d) => `${d.day} ${d.n} · ${d.where} ${d.time} · ${d.title}${d.text ? `\n${d.text}` : ""}${d.link ? `\n${d.link}` : ""}\n`);
  return [`${eventName} · Afterglow`, `(${l.generated})`, ...posts, `\n## ${l.calTitle}\n`, ...days].join("\n");
}

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Calendarul pe 7 zile ca .ics: câte un eveniment de 15 min la ora postării, cu textul în descriere. Ora e locală (fără fus). */
export function kitIcs(eventName: string, kit: Kit): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const events = kit.calendar.flatMap((d, i) => {
    const [h, m] = d.time.split(":").map(Number);
    const day = d.date.replace(/-/g, "");
    const pad = (n: number) => String(n).padStart(2, "0");
    const end = h * 60 + m + 15;
    return [
      "BEGIN:VEVENT",
      `UID:${day}-${i}-${eventName.replace(/\W+/g, "").toLowerCase()}@afterglow`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${day}T${pad(h)}${pad(m)}00`,
      `DTEND:${day}T${pad(Math.floor(end / 60) % 24)}${pad(end % 60)}00`,
      `SUMMARY:${icsText(`${d.where}: ${d.title}`)}`,
      `DESCRIPTION:${icsText([d.what, d.text, d.link].filter(Boolean).join("\n\n"))}`,
      "END:VEVENT",
    ];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Afterglow//Kit//RO", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${icsText(`${eventName} · Afterglow`)}`, ...events, "END:VCALENDAR", ""].join("\r\n");
}

const csvCell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

function momentsCsv(a: Analysis): string {
  const used = new Set((a.reel?.cuts ?? []).map((c) => c.moment));
  const rows = (a.moments?.items ?? []).map((m) =>
    [m.id, m.name, m.start.toFixed(2), m.end.toFixed(2), m.hype, Math.round(m.audio * 100), Math.round(m.visual * 100), m.tags.join(" "), used.has(m.id) ? "da" : "nu", m.reason].map(csvCell).join(","),
  );
  return ["id,clip,start_s,end_s,hype,sunet_%,imagine_%,etichete,in_reel,motiv", ...rows].join("\n") + "\n";
}

export const slug = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "afterglow";

/** Fișierele din arhivă: [cale în proiect (sau null = text generat), nume în arhivă]. */
export function zipPlan(a: Analysis): { files: [string, string][]; carousel: string[] } {
  const files: [string, string][] = [];
  if (a.reel) files.push([a.reel.file, "video/hype-reel.mp4"]);
  if (a.recap) files.push([a.recap.file, "video/recap-voce.mp4"]);
  if (a.cover?.files) {
    files.push([a.cover.files.story, "coperta/coperta-9x16.jpg"], [a.cover.files.feed, "coperta/coperta-4x5.jpg"]);
  } else if (a.reel) {
    files.push([a.reel.poster, "coperta/coperta.jpg"]);
  }
  const carousel = a.kit?.calendar.find((d) => d.asset === "carousel")?.images ?? [];
  carousel.forEach((f, i) => files.push([f, `carusel/${String(i + 1).padStart(2, "0")}.jpg`]));
  return { files, carousel };
}

/** Descarcă fișierele proiectului și face arhiva. `onProgress` primește 0–1 după octeții descărcați. */
export async function exportZip(id: string, a: Analysis, eventName: string, l: Labels, onProgress: (f: number) => void = () => {}): Promise<{ blob: Blob; name: string; entries: string[] }> {
  const root = `${slug(eventName)}-afterglow`;
  const enc = new TextEncoder();
  const entries: ZipEntry[] = [];
  const v = a.edit?.version ?? 0;
  const { files } = zipPlan(a);
  for (let i = 0; i < files.length; i++) {
    const [rel, name] = files[i];
    const res = await fetch(`${projectFile(id, rel)}?v=${v}-${a.cover?.version ?? 0}`);
    if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
    entries.push({ name: `${root}/${name}`, data: new Uint8Array(await res.arrayBuffer()) });
    onProgress((i + 1) / (files.length + 1));
  }
  if (a.kit) {
    entries.push({ name: `${root}/texte.txt`, data: enc.encode(kitText(eventName, a.kit, l)) });
    entries.push({ name: `${root}/calendar.ics`, data: enc.encode(kitIcs(eventName, a.kit)) });
  }
  if (a.moments) entries.push({ name: `${root}/momente.csv`, data: enc.encode("\uFEFF" + momentsCsv(a)) }); // BOM: Excel citește diacriticele
  onProgress(1);
  return { blob: makeZip(entries), name: `${root}.zip`, entries: entries.map((e) => e.name) };
}

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- F21: kitul pe 7 zile, câte un folder pe zi ----------

export const WEEK_NAMES: Record<string, string> = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube Shorts", facebook: "Facebook" };

export type WeekLabels = {
  generated: string;
  day: string;
  kinds: Record<string, string>;
  assets: Record<string, string>;
  title: string;
  caption: string;
  hashtags: string;
  alt: string;
  link: string;
  file: string;
  sticker: string;
  storyText: string;
  readme: (event: string, start: string, platforms: string) => string;
};

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Numele fișierelor unei postări în folderul zilei: video.mp4, carusel-01.jpg…, story.jpg / story.mp4. */
export function weekFileNames(item: WeekItem): string[] {
  const ext = (f: string) => f.slice(f.lastIndexOf("."));
  if (item.kind === "carousel") return item.files.map((f, i) => `carusel-${pad2(i + 1)}${ext(f)}`);
  return item.files.map((f) => `${item.kind === "story" ? "story" : "video"}${ext(f)}`);
}

export function weekDayFolder(d: Week["days"][number]): string {
  return `ziua-${d.n}_${d.weekday.toLowerCase()}-${d.date}`.normalize("NFKD").replace(/[̀-ͯ]/g, "");
}

/** Textul unei zile: fiecare postare, la ce oră, pe ce platformă, ce fișier, caption-ul și hashtag-urile, gata de copiat. */
export function weekDayText(eventName: string, d: Week["days"][number], l: WeekLabels): string {
  const out = [`${eventName} · ${l.day} ${d.n} · ${d.weekday} ${d.date}`, `(${l.generated})`, ""];
  for (const it of d.items) {
    const files = weekFileNames(it).join(", ");
    for (const p of it.posts) {
      out.push(`=== ${p.time} · ${WEEK_NAMES[p.platform]} · ${l.kinds[it.kind]}${it.kind === "video" ? ` (${l.assets[it.asset] ?? it.asset})` : ""} ===`);
      out.push(`${l.file}: ${files}`);
      if (it.kind === "story") {
        if (it.text) out.push(`${l.storyText}: ${it.text}`);
        if (it.note) out.push(`${l.sticker}: ${it.note}`);
        if (it.link) out.push(`${l.link}: ${it.link}`);
      } else {
        if (p.title) out.push(`${l.title}: ${p.title}`);
        out.push(`${l.caption}:`, p.caption ?? "");
        if (p.hashtags?.length) out.push("", p.hashtags.map((h) => `#${h}`).join(" "));
        if (p.alt) out.push(`${l.alt}: ${p.alt}`);
        if (p.link) out.push(`${l.link}: ${p.link}`);
      }
      out.push("");
    }
  }
  return out.join("\n");
}

/** Calendarul (.ics): câte un eveniment de 15 min pentru fiecare postare, cu caption-ul în descriere. */
export function weekIcs(eventName: string, w: Week, l: WeekLabels): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const events: string[] = [];
  w.days.forEach((d) =>
    d.items.forEach((it) =>
      it.posts.forEach((p, i) => {
        const [h, m] = p.time.split(":").map(Number);
        const end = h * 60 + m + 15;
        const day = d.date.replace(/-/g, "");
        events.push(
          "BEGIN:VEVENT",
          `UID:${day}-${it.key}-${p.platform}-${i}@afterglow`,
          `DTSTAMP:${stamp}`,
          `DTSTART:${day}T${pad2(h)}${pad2(m)}00`,
          `DTEND:${day}T${pad2(Math.floor(end / 60) % 24)}${pad2(end % 60)}00`,
          `SUMMARY:${icsText(`${WEEK_NAMES[p.platform]}: ${l.kinds[it.kind]} · ${eventName}`)}`,
          `DESCRIPTION:${icsText([p.title, p.caption ?? it.text, p.hashtags?.map((x) => `#${x}`).join(" "), it.note, `${l.file}: ${weekDayFolder(d)}/${weekFileNames(it).join(", ")}`].filter(Boolean).join("\n\n"))}`,
          "END:VEVENT",
        );
      }),
    ),
  );
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Afterglow//Week//RO", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${icsText(`${eventName} · Afterglow`)}`, ...events, "END:VCALENDAR", ""].join("\r\n");
}

/** Arhiva: un folder pe zi cu fișierele de postat și „postari.txt”, plus calendarul și un fișier de pornire. */
export async function exportWeek(id: string, w: Week, eventName: string, l: WeekLabels, onProgress: (f: number) => void = () => {}): Promise<{ blob: Blob; name: string; entries: string[] }> {
  const root = `${slug(eventName)}-kit-7-zile`;
  const enc = new TextEncoder();
  const entries: ZipEntry[] = [];
  const jobs: [string, string][] = [];
  for (const d of w.days) {
    const folder = `${root}/${weekDayFolder(d)}`;
    for (const it of d.items) weekFileNames(it).forEach((name, i) => jobs.push([it.files[i], `${folder}/${name}`]));
    entries.push({ name: `${folder}/postari.txt`, data: enc.encode(weekDayText(eventName, d, l)) });
  }
  for (let i = 0; i < jobs.length; i++) {
    const [rel, name] = jobs[i];
    const res = await fetch(`${projectFile(id, rel)}?w=${w.version}`);
    if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
    entries.push({ name, data: new Uint8Array(await res.arrayBuffer()) });
    onProgress((i + 1) / (jobs.length + 1));
  }
  entries.push({ name: `${root}/calendar.ics`, data: enc.encode(weekIcs(eventName, w, l)) });
  entries.push({ name: `${root}/CITESTE-MA.txt`, data: enc.encode(l.readme(eventName, w.start, w.platforms.map((p) => WEEK_NAMES[p]).join(", "))) });
  onProgress(1);
  return { blob: makeZip(entries), name: `${root}.zip`, entries: entries.map((e) => e.name) };
}
