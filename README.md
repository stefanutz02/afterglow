# Afterglow

**Concertul s-a terminat. Content-ul abia începe.**

Organizatorul urcă 3–10 clipuri filmate cu telefonul la concert, iar Afterglow scoate în câteva minute un kit de promovare pe o săptămână: hype reel tăiat pe beat, recap cu voce și subtitrări, texte pentru TikTok, Instagram Reels și YouTube Shorts și un calendar de postare pe 7 zile.

Uneltele de clipuri existente aleg momentele după ce se *vorbește*. La un concert aproape nu se vorbește. Afterglow alege după **energia muzicii și a publicului** (beat-uri, volum, drop-uri, plus lumini, artificii și mâini sus în imagine), **taie pe beat** și **arată de ce** a ales fiecare moment, pe curba de energie.

Făcut de [Era Innovations](https://erainnovations.ro) la Hackstage.ai 2026.

**Versiunea curentă: 0.17.1** · istoricul complet în `CHANGELOG.md`.

## Screenshot-uri (v0.17.1)

| Prima pagină | Eveniment + upload |
|---|---|
| ![Prima pagină](screenshots/v0.17.1/00-landing.png) | ![Cum alegem momentele](screenshots/v0.17.1/00-landing-cum.png) |
| ![Ce primești](screenshots/v0.17.1/00-landing-kit.png) | ![Eveniment](screenshots/v0.17.1/01-eveniment.png) |
| **Procesare live** | **Rezultat** |
| ![Procesare](screenshots/v0.17.1/02-procesare.png) | ![Rezultat](screenshots/v0.17.1/03-rezultat.png) |
| **Kit de postare** | **Pe telefon** |
| ![Kit](screenshots/v0.17.1/04-kit.png) | ![Mobil](screenshots/v0.17.1/05-mobil-rezultat.png) |
| ![Diagnostic](screenshots/v0.17.1/06-diagnostic.png) | |

## Structura

```
frontend/   Next.js 16 (export static), Tailwind 4, Motion + GSAP. Sticlă lichidă, interfață RO / EN.
backend/    FastAPI. Toate rutele încep cu /api/.
```

Frontend-ul e un site static (HTML/CSS/JS) găzduit pe DirectAdmin. Backend-ul rulează separat pe serverul Contabo (`https://api-afterglow.erainnovations.ro/api/...`); frontend-ul îl găsește prin `NEXT_PUBLIC_API_URL`.

Evenimentul (F1) se salvează în baza de date de pe server. Clipurile, procesarea și rezultatele merg încă pe proiectul demo HACKSTAGE (procesarea e simulată) până la F2+.

## Frontend

```bash
cd frontend
npm install
npm run dev          # http://localhost:3000
npm run build        # site-ul static în frontend/out/
```

Link-uri utile pentru demo:

- `/eveniment/#demo` încarcă direct clipurile demo.
- `?lang=en` la orice pagină deschide varianta în engleză.
- `/diagnostic/` (link în footer) testează API-ul funcție cu funcție și arată starea serverului.

### Publicare pe DirectAdmin

1. `bash frontend/scripts/zip.sh` face build-ul și scoate `zips/afterglow-frontend-v<versiune>.zip` (opțional, cu `NEXT_PUBLIC_API_URL` setat în `frontend/.env.local`, vezi `.env.example`). Folderul `zips/` nu intră în repo.
2. În DirectAdmin → File Manager → `public_html/`: urci zip-ul, apoi **Extract** direct acolo (zip-ul conține fișierele site-ului, inclusiv `.htaccess`, fără un folder în plus).
3. Ștergi zip-ul din `public_html/` și verifici prima pagină, `/eveniment/` și `/rezultat/`.

### Screenshot-uri

```bash
cd frontend && npm run build && bash scripts/screenshots.sh
```

Le pune în `screenshots/v<versiune>/` (folderul nu intră în repo). Folosește Google Chrome în mod headless.

## Backend

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
DATA_DIR=./data .venv/bin/uvicorn main:app --reload --port 8710   # http://localhost:8710/api/docs
```

Pentru frontend-ul local legat de API-ul local: `NEXT_PUBLIC_API_URL=http://localhost:8710` în `frontend/.env.local`.

| Rută | Ce face |
|---|---|
| `GET /api/health` | starea serverului: versiune, FFmpeg, `DATA_DIR` |
| `POST /api/projects` | creează evenimentul (F1): `name` (obligatoriu), `artist`, `date`, `city`, `tickets`, `language` (`ro`/`en`/`both`), `tone` (`energic`/`elegant`/`amuzant`), `theme` (`atmosfera`/`nostalgie`/`anunt`: ideea clipului), `edit_style` (stilul editului, vezi mai jos) |
| `GET /api/projects/{id}` | evenimentul salvat, cu clipurile lui |
| `DELETE /api/projects/{id}` | șterge proiectul și fișierele lui |
| `POST /api/projects/{id}/clips` | urcă un clip (F2, multipart `file`): MP4/MOV, max 60 s, 500 MB, 10 pe proiect. Pregătirea (F3) pornește imediat în fundal; clipul are `prepared: true` când e gata |
| `GET /api/projects/{id}/clips/{clip}/thumb` | thumbnail-ul făcut de server |
| `DELETE /api/projects/{id}/clips/{clip}` | șterge un clip |
| `POST /api/projects/{id}/process` | pornește procesarea în fundal (F3 acum, pașii următori pe rând) |
| `GET /api/projects/{id}/status` | statusul pentru polling: pas, progres, eroare, timp |
| `GET /api/projects/{id}/analysis` | rezultatele (`project.json`): fișiere preprocesate, analiza audio (BPM, beat-uri, curba de energie, drop-uri, clipul ancoră), scorurile Gemini pe cadre, momentele alese (hype score, interval pe beat, motiv), timpi |
| `GET /api/projects/{id}/files/{cale}` | fișiere generate din `work/` și `out/` (ex. `out/reel.mp4`, `out/recap.mp4`); `?download=1` pentru descărcare |
| `POST /api/projects/{id}/preview` | „Previzualizare rapidă”: primele 6 s la 360p cu stilul din formular (refolosește ordinea și textele de la ultimul edit, deci 2–3 s), fără să schimbe proiectul; fișierul e `out/preview.mp4` |
| `POST /api/projects/{id}/edit` | „Editează din nou”: primește un `edit_style` nou (alt preset, alte overrides) și reface doar editul, reel-ul și recap-ul (analiza clipurilor rămâne) |
| `GET /api/editor` | preseturile (cu tot `StyleSpec`-ul lor), look-urile și fonturile |
| `GET /api/diagnostics` | server, unelte, totaluri, limite, ce chei sunt setate (fără valori) |

Baza de date e SQLite, un singur fișier: `DATA_DIR/afterglow.db` (pe server `/srv/afterglow/data/afterglow.db`), creat automat la pornire.

**Upload pe internet slab.** Browserul comprimă fiecare clip înainte să-l urce (`frontend/lib/compress.ts`, biblioteca mediabunny pe WebCodecs, cu accelerare hardware unde există): MP4 H.264, 720 pe latura scurtă, ~2,5 Mbps, AAC 128 kbps, fps-ul original (max 30). Un clip 4K de 254 MB ajunge la ~7,5 MB, iar sunetul rămâne același pentru analiza de energie. Clipurile deja mici, browserele fără WebCodecs și orice eroare de conversie urcă originalul, fără să blocheze. Clipurile urcă pe rând, cu progres real și stare pe fiecare: „comprim”, „urc”, „gata”, „eroare · Reîncearcă” (reîncercarea urcă doar clipul picat). Comprimarea clipului următor merge în paralel cu upload-ul celui curent, iar serverul pregătește fiecare clip imediat ce a ajuns.

Prompturile pentru Gemini sunt în `backend/prompts/` (se pot edita fără restart): `vision.md` (cadre, F5), `editor.md` (editorul AI), `voiceover.md` (scriptul recap-ului, F8), `captions.md` (texte, F9).

**Editorul: stilul îl decide codul, prin preset; Gemini decide doar conținutul.** Cele 6 preseturi sunt în `backend/presets.py`: Mainstage (intro lent → drop, cald), Warehouse (4/4 sec, alb-negru, strobe pe drop), Sunset (relaxat, pastel, POV), Velocity (rapid, speed ramp, punch-in pe drop), Cinematic (cadre lungi, carton negru cu text), POV (ca filmat de un fan, caption sus). Fiecare preset e un `StyleSpec` (ritm în beat-uri, tranziții și cât de des, mișcare și viteză, efecte, look, grain, font, text, final). Gemini (`backend/editor.py`, `prompts/editor.md`) vede 3 cadre din fiecare moment și alege doar ordinea (cadru larg → oameni → vârful pe drop → final), ce cadre să evite, momentul de pe drop și textele; la „AI alege” alege și presetul, cu o propoziție de ce. Codul construiește planul pe beat cu reguli fixe anti-„AI slop”: cel puțin 75% tăieturi seci (fără tranziții xfade), whip ca mișcare de cameră cu motion blur, efecte doar pe drop și pe cel mult 1 din 5 cadre, primul cadru curat, fiecare moment o singură dată (momentele aproape identice se detectează și ele), expunerea potrivită între tăieturi, look-uri temperate (saturație max. 1,12), zoom sub-pixel cu `perspective` (fără jitter), text sobru care intră și iese pe beat, fără clișee (filtrate și în cod). `edit_style` = `{preset: "auto" | id, overrides: {...câmpuri StyleSpec}, brief}`; câmpurile vechi din v0.13 se traduc automat. Comparația preseturilor pe proiectul demo: `python backend/scripts/render_previews.py <id> <folder> --sheets`.

**Galeria și „Personalizează”** (`frontend/components/EditStyle.tsx`): fiecare preset are o previzualizare reală de 6 s (360×640, sub 400 KB, randată cu pipeline-ul nostru pe proiectul demo) care pornește la hover sau la atingere. Le regenerezi cu `python backend/scripts/render_previews.py <id> <folder> --previews frontend/public/presets` (scrie `.mp4` + coperta `.jpg`). „Personalizează” deschide tot `StyleSpec`-ul presetului, pe grupe (ritm, tranziții, mișcare și viteză, efecte, culoare, text, final); ce schimbi devine `overrides`. Textele goale le scrie AI-ul; descrierea liberă alege doar conținutul. „Salvează ca Presetul meu” ține setările în browser (localStorage) și le pune primul în galerie; proiectul își păstrează oricum stilul. Valorile preseturilor din frontend sunt în `frontend/lib/presets.ts`, generat din `backend/presets.py`; `/diagnostic/` verifică dacă sunt la zi. Modelul se alege cu `GEMINI_MODEL` (implicit `gemini-3.5-flash-lite`).

Recap-ul (F8) e același montaj ca hype reel-ul, cu voice over: Gemini scrie scriptul, vocea vine din edge-tts (`TTS_PROVIDER=edge`, implicit, gratuit) sau ElevenLabs (`TTS_PROVIDER=elevenlabs` + `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID_RO`, `ELEVENLABS_VOICE_ID_EN`, opțional `ELEVENLABS_MODEL`, implicit `eleven_multilingual_v2`; dacă ElevenLabs pică, se folosește edge-tts, eticheta video rămâne doar „Made with AI” și motivul apare în `/diagnostic/`). `/api/diagnostics` arată dacă vocile ElevenLabs există, modelul și creditele rămase, fără să consume credite. Vocile edge se pot schimba cu `EDGE_VOICE_RO` / `EDGE_VOICE_EN`. Subtitrările au timpii din faster-whisper (`WHISPER_MODEL`, implicit `small` pe ≥ 6 nuclee, altfel `base`). Replicile generate se țin în cache, deci o reprocesare nu mai consumă credite ElevenLabs.

Variabile în `.env`: `FRONTEND_ORIGINS` (domeniile frontend-ului, separate prin virgulă, pentru CORS), `DATA_DIR`, plus cheile pentru Gemini și ElevenLabs.

### Pe server (Contabo, Ubuntu)

Public la `https://api-afterglow.erainnovations.ro` (înregistrare `A` spre server). nginx face reverse proxy (`backend/nginx.conf`, certificat Let's Encrypt prin certbot) spre uvicorn pe `127.0.0.1:8710` (portul 8000 e ocupat de alt site), pornit cu pm2 sub numele `afterglow-api`. Codul e în `/srv/afterglow/app`, mediul Python în `/srv/afterglow/venv`, cheile în `/srv/afterglow/.env`.

Update după un push:

```bash
cd /srv/afterglow/app && git pull
uv pip install --python /srv/afterglow/venv/bin/python -r backend/requirements.txt
pm2 restart afterglow-api
curl -s https://api-afterglow.erainnovations.ro/api/health
```

Backup la baza de date: `sqlite3 /srv/afterglow/data/afterglow.db ".backup /srv/afterglow/data/afterglow-$(date +%F-%H%M).db"`.

Dacă s-a schimbat `backend/nginx.conf`: copiezi doar ce s-a schimbat în `/etc/nginx/sites-available/api-afterglow.conf` (fișierul de pe server are și blocurile SSL adăugate de certbot, nu-l suprascrie), apoi `nginx -t && systemctl reload nginx`.

## Versiuni

`MAJOR.MINOR.PATCH`: MINOR pentru un lot de funcții noi, PATCH pentru reparații, `1.0.0` = versiunea predată.

**La fiecare versiune nouă se actualizează obligatoriu `CHANGELOG.md` și `README.md`** (versiunea curentă, screenshot-urile, instrucțiunile care s-au schimbat), iar `version` din `frontend/package.json` crește odată cu ele.

## Unelte AI și open-source

Claude Code (scrierea codului), Gemini API (analiza cadrelor, editorul AI al montajului, scripturi, texte), Google Fonts (9 fonturi OFL, inclusiv Inter), ElevenLabs (voce, elevenlabs.io), edge-tts, faster-whisper, librosa, FFmpeg, mediabunny (comprimare video în browser, MPL-2.0), Next.js, Tailwind CSS, Motion, GSAP (ScrollTrigger, animații), FastAPI, nginx, certbot (Let's Encrypt). Fotografiile demo sunt de pe Unsplash. Conținutul generat cu AI e etichetat „Made with AI” pe video și „Generat cu AI” în interfață.

## Echipa: Era Innovations

Stefan (dezvoltare), Riki (produs, testare, conținut), Vlad (pitch, business).
