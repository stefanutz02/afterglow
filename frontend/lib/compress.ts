// Comprimare în browser înainte de upload (mediabunny + WebCodecs, cu accelerare hardware unde există):
// MP4 H.264, 720 pe latura scurtă, ~2,5 Mbps video, AAC 128 kbps, fps-ul original (max 30).
// Pe Wi-Fi-ul sălii, un clip 4K de 300 MB devine ~20 MB. Orice problemă = urcăm originalul, fără să blocăm.

export const SHORT_SIDE = 720;
const VIDEO_BPS = 2_500_000;
const AUDIO_BPS = 128_000;
const MAX_FPS = 30;

export type CompressResult = {
  file: File;
  compressed: boolean;
  /** de ce s-a urcat originalul (pentru UI / diagnostic); gol când s-a comprimat */
  reason: string;
};

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** `force`: comprimă și clipurile deja mici (doar pentru testul din /diagnostic/). */
export async function compressClip(file: File, onProgress: (p: number) => void, force = false): Promise<CompressResult> {
  const original = (reason: string): CompressResult => ({ file, compressed: false, reason });
  if (typeof window === "undefined" || typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    return original("browserul nu are WebCodecs");
  }
  try {
    // import dinamic: biblioteca se încarcă doar când chiar comprimăm
    const mb = await import("mediabunny");
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
    const video = await input.getPrimaryVideoTrack();
    if (!video) return original("fără pistă video");
    const audio = await input.getPrimaryAudioTrack();

    const w = await video.getDisplayWidth();
    const h = await video.getDisplayHeight();
    const duration = await input.computeDuration();
    const stats = await video.computePacketStats(120);
    const fps = stats.averagePacketRate;
    const short = Math.min(w, h);
    const bitrate = duration > 0 ? (file.size * 8) / duration : Infinity;

    // deja mic: nu câștigăm nimic, doar pierdem calitate
    if (!force && short <= SHORT_SIDE && bitrate < VIDEO_BPS * 1.6 && fps <= MAX_FPS + 0.5) return original("deja mic");

    const scale = Math.min(1, SHORT_SIDE / short);
    const width = even(w * scale);
    const height = even(h * scale);
    const videoQuality = new mb.Quality({ bitrate: VIDEO_BPS });
    const audioQuality = new mb.Quality({ bitrate: AUDIO_BPS });
    const okVideo = await mb.canEncodeVideo("avc", { width, height, quality: videoQuality });
    if (!okVideo) return original("browserul nu poate coda H.264");
    if (audio && !(await mb.canEncodeAudio("aac", { quality: audioQuality }))) return original("browserul nu poate coda AAC");

    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {
        width,
        height,
        fit: "fill", // dimensiunile au deja proporția originalului
        codec: "avc",
        quality: videoQuality,
        frameRate: fps > MAX_FPS + 0.5 ? MAX_FPS : undefined, // păstrăm fps-ul, dar nu peste 30
        forceTranscode: true,
      },
      // sunetul rămâne bun: analiza de energie (F4) depinde de el
      audio: { codec: "aac", quality: audioQuality, forceTranscode: true },
    });
    if (!conversion.isValid) return original("conversie imposibilă: " + conversion.discardedTracks.map((t) => t.reason).join(", "));
    conversion.onProgress = (p) => onProgress(Math.min(1, p));
    await conversion.execute();

    const buffer = output.target.buffer;
    if (!buffer || buffer.byteLength < 1000) return original("rezultat gol");
    if (!force && buffer.byteLength >= file.size * 0.9) return original("comprimat nu e mai mic");
    const name = file.name.replace(/\.[^.]+$/, "") + ".mp4";
    return { file: new File([buffer], name, { type: "video/mp4" }), compressed: true, reason: "" };
  } catch (e) {
    console.warn("comprimare: urc originalul", e);
    return original(e instanceof Error ? e.message : "eroare la comprimare");
  }
}
