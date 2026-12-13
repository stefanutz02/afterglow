# Afterglow

**Concertul s-a terminat. Content-ul abia începe.**

Afterglow transformă clipurile filmate cu telefonul la un concert sau festival într-un **kit de promovare gata de postat pentru o săptămână**: hype reel tăiat pe beat, recap cu voce și subtitrări, texte pentru TikTok, Instagram Reels și YouTube Shorts și un calendar de postare pe 7 zile. Organizatorul urcă 3–10 clipuri; în câteva minute are tot.

**Aplicația live:** https://afterglow.erainnovations.ro  ·  **API:** https://api-afterglow.erainnovations.ro/api/health  ·  **Diagnostic live:** https://afterglow.erainnovations.ro/diagnostic/

Făcut de [Era Innovations](https://erainnovations.ro) la **Hackstage.ai 2026** (12–13 decembrie, HALO Events, București).  ·  Versiunea curentă: **0.23.1**

![Prima pagină](screenshots/readme/00-landing.jpg)

---

## Cuprins

1. [Problema](#problema)
2. [Soluția](#soluția)
3. [Ce face diferit](#ce-face-diferit)
4. [Rezultat real, făcut la Hackstage](#rezultat-real-făcut-la-hackstage)
5. [Ecranele](#ecranele) (inclusiv [Festival: aftermovie-ul filmat de public](#07--festival-aftermovie-ul-filmat-de-public-f19))
6. [Cum funcționează (pipeline-ul)](#cum-funcționează-pipeline-ul)
7. [Funcții și stadiu](#funcții-și-stadiu)
8. [Cum răspunde la criteriile de jurizare](#cum-răspunde-la-criteriile-de-jurizare)
9. [AI responsabil](#ai-responsabil)
10. [Arhitectură și stack](#arhitectură-și-stack)
11. [Rulare locală și deploy](#rulare-locală-și-deploy)
12. [API](#api)
13. [Unelte AI și open-source](#unelte-ai-și-open-source)
14. [Echipa](#echipa)

---

## Problema

După fiecare concert, organizatorul are zeci de clipuri de pe telefoane și o fereastră scurtă în care publicul încă vrea să vadă seara din nou. Un aftermovie bun cere un editor video, câteva ore de montaj, apoi texte separate pentru fiecare rețea și un plan de postare. Festivalurile mici și cluburile nu au omul ăsta, așa că momentul trece și postările vin târziu sau deloc. Iar fără postări bune după eveniment, ediția următoare se vinde mai greu.

Uneltele de clipuri cu AI care există (Opus Clip, Vizard, Submagic etc.) aleg momentele după **ce se vorbește**: transcriu vocea și caută fraze bune. La un concert aproape nu se vorbește. Acolo contează drop-ul, luminile și mulțimea care sare.

## Soluția

Organizatorul completează câteva detalii despre eveniment, urcă clipurile, iar Afterglow:

1. **ascultă muzica** fiecărui clip: beat-uri, BPM, volum, drop-uri și o curbă de energie secundă cu secundă;
2. **se uită la imagine** doar acolo unde energia e mare (Gemini vision): artificii, confetti, lumini, mâini sus, artistul pe scenă, cadre mișcate sau întunecate de evitat;
3. **alege momentele** cu un hype score (60% sunet, 40% imagine, bonus pe drop), din clipuri diferite, fără repetări;
4. **montează pe beat** un hype reel vertical 9:16, cu o singură pistă audio (clipul cel mai energic) și un stil ales din 6 preseturi sau de AI;
5. **face un recap cu voce**: Gemini scrie scriptul, ElevenLabs citește, muzica scade sub voce, faster-whisper dă timpii pentru subtitrările cuvânt cu cuvânt;
6. **scrie postările**: TikTok, Instagram Reels, YouTube Shorts (titlu + descriere), hashtag-uri, link de bilete și un **calendar pe 7 zile** (ce, unde, la ce oră, cu ce imagine);
7. **face coperta**: cel mai bun cadru + titlul mare, în 9:16 și 4:5;
8. **recunoaște clipurile filmate în același timp** de pe telefoane diferite (după sunet) și păstrează cel mai bun unghi;
9. **arată de ce** a ales fiecare moment, pe curba de energie, și dă **tot kitul într-un ZIP** (video, coperți, texte, calendar `.ics`).

## Ce face diferit

| | Unelte de clipuri existente | Afterglow |
|---|---|---|
| Cum aleg momentele | după transcrierea vocii | după **energia muzicii și a publicului** + ce se vede în cadru |
| Unde taie | la final de frază | **pe beat**, socotit în cadre |
| Explicație | o listă de clipuri | **curba de energie** cu momentele marcate și motivul fiecăruia |
| Ce livrează | un clip | **un kit pe o săptămână**: reel + recap cu voce + texte pe rețele + calendar |
| Stil | șabloane de subtitrări | 6 preseturi de montaj (ritm, tranziții, culoare, text) + reguli anti-„AI slop” |

**Demo-ul de la pitch:** am filmat Hackstage cu telefoanele, iar Afterglow face aftermovie-ul hackathonului. Asta rezolvă și drepturile pe muzică: folosim doar filmările noastre.

## Rezultat real, făcut la Hackstage

Montaj făcut de pipeline-ul real din 10 clipuri filmate de noi în sală (fără intervenție manuală):

| Hype reel | Recap cu voce |
|---|---|
| <img src="screenshots/readme/real-reel.jpg" width="300" alt="Hype reel Hackstage"> | <img src="screenshots/readme/real-recap.jpg" width="300" alt="Recap Hackstage"> |
| [▶ reel.mp4](https://api-afterglow.erainnovations.ro/api/projects/5073a0bb7138/files/out/reel.mp4) | [▶ recap.mp4](https://api-afterglow.erainnovations.ro/api/projects/5073a0bb7138/files/out/recap.mp4) |

Textul de deschidere („POV: ești la Hackstage 2026”) e scris de Gemini din datele evenimentului; eticheta AI apare tot timpul în colțul din dreapta sus. Vocea din acest recap e edge-tts (rezerva gratuită); varianta pentru demo folosește ElevenLabs.

## Ecranele

Capturile de mai jos (procesare, rezultat, kit) arată **proiectul demo Hackstage**: date reale, produse de pipeline, copiate static în site, ca să se deschidă instant și fără server (`/rezultat/?id=demo`). Interfața e bilingvă (RO / EN, comutator în bara de sus sau `?lang=en`), cu un design propriu: „lumina de după concert”, panouri de sticlă peste o aură caldă, curba de energie ca element principal pe aproape fiecare ecran.

### 00 · Prima pagină
Ce face produsul, în câteva secunde: telefonul din dreapta taie între momente pe ritmul muzicii.

![Prima pagină](screenshots/readme/00-landing.jpg)

**Cum alegem momentele:** secțiunea se fixează la scroll; curba de energie se desenează, iar momentele se aprind pe rând, cu scorul și motivul lor.

![Cum alegem momentele](screenshots/readme/00-landing-cum.jpg)

**Ce primești:** kitul complet (reel, recap, postări, calendar).

![Ce primești](screenshots/readme/00-landing-kit.jpg)

### 01 · Eveniment + upload
Detaliile evenimentului (nume, artist, dată, oraș, link de bilete, limbă, ton, ideea clipului), stilul montajului (galerie de preseturi cu previzualizări video reale, descriere liberă, „Personalizează”) și upload-ul. Browserul comprimă clipurile înainte să le urce (un clip 4K de 254 MB ajunge la ~7,5 MB), ca să meargă și pe Wi-Fi-ul unei săli pline; serverul începe pregătirea fiecărui clip imediat ce a ajuns.

![Eveniment](screenshots/readme/01-eveniment.jpg)

### 02 · Procesare live
Pașii reali de pe server, cu progres la fiecare secundă: pregătirea clipurilor, analiza sunetului, analiza cadrelor, montajul, vocea și textele. Curba de energie se desenează pe măsură ce e analizată, iar momentele găsite apar cu scorul lor. Dacă internetul cade, pagina reîncearcă singură, iar procesarea continuă pe server.

![Procesare](screenshots/readme/02-procesare.jpg)

### 03 · Rezultat
Playerul (hype reel / recap / copertă 9:16 sau 4:5, cu descărcare; coperta se poate reface cu alt cadru și alt titlu), curba de energie cu momentele păstrate și, pentru fiecare moment, **de ce l-am ales** (scor, etichete, clipul sursă, intervalul, „cel mai bun unghi din N” când mai multe telefoane au filmat același moment). De aici se poate reface montajul în alt stil fără să reanalizăm clipurile („Editează din nou”), cu o previzualizare rapidă de 6 s și 4 stiluri de subtitrare pentru recap. „Descarcă tot (ZIP)” dă tot kitul într-o arhivă.

![Rezultat](screenshots/readme/03-rezultat.jpg)

### 04 · Kit de postare
Textele pentru fiecare rețea, cu limitele lor de caractere și buton de copiere, plus calendarul pe 7 zile. Tot kitul se descarcă dintr-un click, ca ZIP: video-urile, coperțile, textele, calendarul `.ics` (se importă în Google / Apple Calendar), cadrele pentru carusel și `momente.csv`.

![Kit](screenshots/readme/04-kit.jpg)

### 04a · Ce fel de eveniment e (F22)
La începutul procesării, Afterglow **caută evenimentul pe web** (Gemini cu Google Search) și își face un rezumat: tipul (festival, concert, hackathon, conferință, sport…), publicul, cuvintele pe care le folosesc chiar organizatorii, ce cuvinte să evite și ce îndemn are sens la final. Rezumatul intră în tot ce scrie AI-ul: montajul, vocea, textele, kitul pe 7 zile și chatul din Studio. Așa, un hackathon nu mai e numit „petrecere”, iar finalul nu mai cere „bilete în bio” dacă nu se vând bilete: **AI-ul alege îndemnul** (înscrieri, ediția următoare, urmărește pagina, mulțumire), iar codul pune doar linkul, acolo unde se poate apăsa.

Organizatorul poate scrie o propoziție „Despre eveniment” la creare (are prioritate față de ce se găsește pe web) și vede pe ecranul de rezultat și pe kit **ce a înțeles AI-ul**, cu sursele. Dacă e greșit, îl corectează și textele făcute de atunci folosesc corectura.

![Ce am înțeles despre eveniment](screenshots/readme/13-context.jpg)

### 04b · Kitul real pe 7 zile (F21)
Organizatorul alege **ziua de start** și **platformele** (TikTok, Instagram, YouTube Shorts, Facebook), tonul și, opțional, designul (culoarea de accent, fontul, culorile). Afterglow face tot ce se postează în fiecare zi, fără să se repete:

- **un video diferit pe zi**: hype reel-ul, recap-ul cu voce, 3 reel-uri noi (publicul, drop-ul, atmosfera), fiecare cu momente încă nefolosite, altă piesă din biblioteca fără copyright și alt stil, plus **2 reel-uri cu motion graphics** făcute în cod (tipografie animată pe beat: „seara în cifre” cu cifrele reale și curba de energie, apoi anunțul de final cu biletele);
- **2 caruseluri** 4:5 (top momente, publicul), cu copertă, cadre numerotate și ultimul cadru cu cererea;
- **un story pe zi** (video sau imagine 9:16), cu loc liber pentru sticker-ul potrivit (sondaj, slider, link);
- **texte scrise pentru fiecare platformă** după regulile care aduc reach: hook în primele cuvinte (primele 125 de caractere pe Instagram), cuvinte cheie pentru căutare, hashtag-uri dozate pe rețea (3–5 TikTok, 5–8 Instagram, 2–3 YouTube, 1–3 Facebook), titlu YouTube sub 60 de caractere, o altă cerere în fiecare zi, linkul de bilete unde e clicabil, text alternativ la caruseluri; orele alese pe platformă și pe zi (weekend-ul mai devreme).

„Descarcă kitul” face un **ZIP cu un folder pe zi**: fișierele de postat și `postari.txt` (ora, platforma, fișierul, textul, hashtag-urile), plus `calendar.ics` cu câte o notificare pentru fiecare postare.

![Kitul pe 7 zile](screenshots/readme/11-kit-7-zile.jpg)

![Motion graphics, carusel și story](screenshots/readme/12-kit-materiale.jpg)

### 05 · Pe telefon
Tot fluxul merge pe mobil (organizatorul e de obicei încă la eveniment).

<img src="screenshots/readme/05-mobil-rezultat.jpg" width="320" alt="Rezultat pe telefon">

### 07 · Festival: aftermovie-ul filmat de public (F19)
Organizatorul creează evenimentul și categoriile (artiști, scene, zone), încarcă biletele (CSV sau API) și trimite linkul participanților. Fiecare participant intră cu **codul de bare de pe bilet + emailul** și urcă cel mult 10 clipuri, fiecare într-o categorie. Când închide încărcările, Afterglow analizează tot ce s-a strâns, iar organizatorul generează câte vrea: reel-uri 9:16 pe fiecare artist / zonă (mai multe variante deodată: alt stil, altă piesă, alte momente) și aftermovie-ul 16:9 pe capitole. Toate rămân în **biblioteca evenimentului**.

![Crearea evenimentului](screenshots/readme/07-festival.jpg)

![Panoul organizatorului: linkuri, bilete, generare, biblioteca](screenshots/readme/08-festival-panou.jpg)

| Participantul, pe telefon | Un cadru din aftermovie-ul 16:9 |
|---|---|
| <img src="screenshots/readme/09-incarca-mobil.jpg" width="300" alt="Pagina participantului"> | <img src="screenshots/readme/real-aftermovie.jpg" width="520" alt="Aftermovie 16:9"> |

### 10 · Studio: editezi montajul după randare
După randare, organizatorul deschide **Studio** din ecranul de rezultat. Previzualizarea merge **live în browser** (clipurile pregătite, sincronizate pe muzică, textele și subtitrările ca straturi), iar timeline-ul arată cadrele pe beat-uri: tragi o margine și se lipește de beat, apeși pe un cadru și alegi alt moment, altă parte din clip, viteza (slow-motion), mișcarea, intrarea și efectele. Textele și subtitrările se mută trăgându-le direct pe video. Muzica: sunetul filmat sau o piesă din biblioteca fără copyright, pornită din partea ei cea mai bună, cu tăieturile relipite pe beat-urile ei. Sau îi scrii **AI-ului** în chat („pune artificiile la început și textul mai jos”): el răspunde, face modificările și îți arată 5 secunde randate exact înainte să randezi tot. Modificările nerandate rămân în browser; „Revino la montajul AI” anulează tot.

![Studio: previzualizare live, chat cu AI, timeline pe beat](screenshots/readme/10-studio.jpg)

### 06 · Diagnostic
Pagină publică de verificare: testează API-ul funcție cu funcție (creare proiect, upload, procesare, montaj, voce) și arată starea serverului: unelte, chei setate (fără valori), credite ElevenLabs rămase, ultimele procesări.

![Diagnostic](screenshots/readme/06-diagnostic.jpg)

### În engleză

![Prima pagină în engleză](screenshots/readme/00-landing-en.jpg)

## Cum funcționează (pipeline-ul)

```mermaid
flowchart LR
    A[Clipuri de pe telefon] -->|comprimare în browser| B[Upload]
    B --> C[FFmpeg<br/>720p · 30 fps · WAV · cadre la 2 s]
    C --> D[librosa<br/>beat-uri · BPM · energie · drop-uri]
    D --> E[Gemini vision<br/>doar pe cadrele cu energie mare]
    E --> F[Hype score<br/>60% sunet + 40% imagine]
    F --> G[Editor<br/>preset + Gemini pentru ordine și texte]
    G --> H[Hype reel 9:16<br/>tăieturi pe beat]
    H --> I[Recap<br/>script → voce → ducking → whisper → subtitrări]
    I --> J[Kit<br/>texte pe rețele + calendar 7 zile]
```

Detalii care contează:

- **Energia** = 60% loudness (RMS, normalizat pe proiect) + 40% onset strength, pe secundă. Clipul **ancoră** (cel cu cea mai mare energie medie) dă singura pistă audio a reel-ului, ca muzica să nu sară între telefoane.
- **Gemini e apelat doar pe cadrele din secundele cu energie mare** (maxim 36 pe proiect, 6 pe cerere) și rezultatele se țin în cache. Fără Gemini, un scor local (luminozitate, contrast, claritate) ține pipeline-ul în viață.
- **Stilul îl decide codul, conținutul Gemini.** Preseturile (Mainstage, Warehouse, Sunset, Velocity, Cinematic, POV) fixează ritmul în beat-uri, tranzițiile, mișcarea, culoarea și textul. Gemini vede 3 cadre din fiecare moment și alege doar ordinea poveștii, momentul de pe drop și textele.
- **Reguli anti-„AI slop” în cod:** cel puțin 75% tăieturi seci, efecte doar pe drop și pe cel mult 1 din 5 cadre, fiecare moment o singură dată (și momentele aproape identice sunt detectate), expunere potrivită între tăieturi, zoom sub-pixel fără tremur, text sobru pe beat, fără clișee („energie pură”, „de neuitat” etc. sunt filtrate în cod, nu doar în prompt).
- **Recap-ul** e același montaj cu voce (A/B cu și fără voice over). Muzica scade sub voce (sidechain), whisper dă timpii, iar textul subtitrărilor e cel din script (fără greșeli de transcriere).
- **Kitul (F9):** structura săptămânii o decide codul (ziua 1 reel pe TikTok, ziua 2 recap pe Reels, ziua 3 drop-ul pe Shorts, carusel, publicul, întrebare în Stories, bilete), iar Gemini scrie textele. Codul taie la limitele fiecărei rețele, scoate clișeele și pune link-ul de bilete unde trebuie.
- **Multi-cameră (F17):** curba de onset a fiecărui clip (~43 de valori pe secundă) e corelată cu a celorlalte pe toate decalajele (FFT, corelație Pearson pe zona comună). O potrivire contează doar dacă vârful e clar peste vârfurile date de ritmul repetitiv (de cel puțin 1,6 ori) și zona comună are minim 5 s. Clipurile potrivite intră pe un timeline comun; două momente la sub 4 s unul de altul pe el sunt același moment din unghiuri diferite și rămâne doar unul.
- **Coperta (F13):** cadrul îl alege codul (scor vizual, artificii / lumini / mulțime, expunere bună), titlul e în fontul și look-ul editului, cu gradient jos pentru lizibilitate; mărimea titlului se măsoară cu fontul real.
- **Subtitrări (F15):** Pop, Bold galben, Minimal alb, Karaoke (ASS, randate de libass). Schimbarea doar a stilului reface doar recap-ul.
- **Durata reel-ului / recap-ului** se poate alege (automat ~18 s, 15, 30, 45, 60 s), limitată de cel mai lung clip, pentru că muzica vine dintr-un singur clip.
- **Evenimente cu public (F19):** fiecare eveniment are un proiect intern, deci trece prin același pipeline (preprocesare, sunet, Gemini, momente), cu bugetul de cadre Gemini mărit (plafonat la 150) și multi-camera căutată doar în interiorul fiecărei categorii (perechile cresc cu n²). Un reel pe categorie folosește doar clipurile ei; variantele schimbă presetul, piesa și momentele (scorurile vizuale ușor amestecate). Aftermovie-ul 16:9: un capitol pe categorie, lungimea după câte clipuri are, numele categoriei pe primul cadru, crossfade între capitole și, la final, câți oameni au filmat. Clipurile verticale apar întregi peste o copie blurată.
- **Muzica (F19):** 32 de piese fără copyright din Mixkit (Stock Music Free License: liberă pe rețele și în proiecte comerciale, fără atribuire), alese de noi din ~150 după cât de clar e beat-ul, în 5 stiluri: hip-hop / trap, house / EDM, techno, funk / party, chill. Fiecare categorie primește un stil (ales de organizator sau dedus din tempoul și energia clipurilor ei); montajul se taie pe beat-urile piesei. La aftermovie, piesa capitolului următor are tempo apropiat (sau dublu / jumătate) și tonalitate vecină pe roata Camelot, ca trecerile să sune bine. Organizatorul poate urca și piese proprii (cu drepturi) sau poate păstra sunetul filmat.
- **Biletele:** codul de bare și emailul se păstrează doar ca HMAC-SHA256 cu o cheie a serverului (nu în clar); importul acceptă CSV-ul casei de bilete (separatorul și coloanele se ghicesc) sau JSON prin API. Cel mult 8 încercări greșite în 10 minute pe IP. Organizatorul nu are cont: cheia lui secretă e în link (după `#`, deci nu ajunge în logurile serverului) și în browser.
- **Totul rulează pe CPU**, pe un singur server, 720p / 30 fps, H.264. Un job odată, restul la coadă.

## Funcții și stadiu

| ID | Funcție | Stadiu |
|---|---|---|
| F1 | Proiect eveniment (nume, artist, dată, oraș, bilete, limbă, ton, ideea clipului) | ✅ |
| F2 | Upload multiplu cu comprimare în browser, progres și reîncercare pe fiecare clip | ✅ |
| F3 | Preprocesare FFmpeg (720p/30 fps, WAV, cadre), pornită imediat după upload | ✅ |
| F4 | Analiză audio: beat-uri, BPM, energie, drop-uri, clip ancoră | ✅ |
| F5 | Analiză vizuală cu Gemini pe cadrele cu energie mare | ✅ |
| F6 | Hype score și selecția momentelor, aliniate pe beat | ✅ |
| F7 | Hype reel 9:16 pe beat, 6 preseturi de stil, editor AI | ✅ |
| F8 | Recap cu voce (ElevenLabs / edge-tts), ducking, subtitrări cuvânt cu cuvânt | ✅ |
| F9 | Texte pentru TikTok / Reels / Shorts + calendar pe 7 zile + rescriere cu alt ton | ✅ |
| F10 | Ecranul de rezultat cu curba și „de ce am ales asta” pe datele reale | ✅ |
| F11 | Progres live cu estimare de timp din procesările anterioare | ✅ |
| F12 | Mod demo: proiectul Hackstage procesat, încărcat instant, merge și fără server | ✅ |
| F13 | Coperta: cel mai bun cadru + titlu mare, 9:16 și 4:5, alt cadru / titlu la alegere | ✅ |
| F14 | Rescrie textele cu alt ton (video-urile rămân) | ✅ |
| F15 | Stiluri de subtitrare: Pop, Bold galben, Minimal alb, Karaoke | ✅ |
| F16 | Export ZIP: video, coperți, texte, calendar `.ics`, carusel, momente | ✅ |
| F17 | Multi-cameră: clipurile filmate în același timp, sincronizate după sunet, cel mai bun unghi | ✅ |
| F20 | Studio: editorul de după randare (timeline pe beat, cadre, viteză, texte și subtitrări mutate pe video, muzică) + chat cu AI cu previzualizare de 5 s | ✅ |
| F22 | Evenimentul căutat pe web (tip, public, vocabular, ce evităm, îndemnul de final), folosit în toate textele; „Despre eveniment” și corectura organizatorului | ✅ |
| F21 | Kitul real pe 7 zile: platforme și zi de start la alegere, 7 video-uri diferite (3 variante noi + 2 motion graphics), 2 caruseluri, 7 story-uri, texte pe platformă optimizate pentru reach, ZIP pe zile + calendar | ✅ |
| F19 | Evenimente cu public: bilete (CSV / API), participanții urcă pe categorii, reel-uri cu variante + aftermovie 16:9, bibliotecă, muzică fără copyright | ✅ |
| — | Durată la alegere pentru reel/recap, eticheta AI opțională | ✅ |
| — | „Editează din nou” în alt stil fără reanaliză + previzualizare rapidă de 6 s | ✅ |
| — | Pagina `/diagnostic/` cu teste automate pe fiecare funcție | ✅ |

**Nu facem (intenționat):** conturi, plăți, editor de video de la zero (Studio editează montajul făcut de AI, pe beat), postare directă pe rețele, aplicație mobilă. Ce urmează după hackathon: montaj multi-cameră pe aceeași pistă audio (tăieturi între unghiuri în timpul aceluiași moment), brand kit (logo-uri de sponsori), programare automată a postărilor.

## Cum răspunde la criteriile de jurizare

- **Impact (30%).** Un organizator mic nu își permite un editor după fiecare eveniment. Afterglow îi dă în câteva minute ce ar fi luat o zi: conținut pentru o săptămână, chiar în fereastra în care publicul încă vrea să vadă seara din nou și în care se vând biletele pentru ediția următoare.
- **Funcționalitate (25%).** Fluxul merge cap-coadă pe servere reale: upload → analiză → reel → recap cu voce → texte. Rezultatul de mai sus e făcut de pipeline, nu de mână. `/diagnostic/` rulează teste live pe fiecare pas.
- **Originalitate (20%).** Alegem momentele după energia muzicii și a publicului, nu după vorbire; tăiem pe beat; explicăm fiecare alegere pe curba de energie; livrăm un plan pe o săptămână, nu un clip.
- **Aplicabilitate (15%).** Cost aproape zero pe proiect (Gemini doar pe cadrele importante, totul pe CPU), merge din browser, pe telefon, fără cont. Se potrivește festivalurilor, cluburilor, conferințelor, nunților: orice eveniment cu muzică.
- **Prezentare (10%).** Interfață bilingvă, gândită pentru telefon, cu un mod demo care merge chiar dacă internetul sălii cade.

## AI responsabil

- **Etichetare:** pe video apare „Made with Afterglow AI” (implicit pornită), iar în interfață textele generate au eticheta „Generat cu AI”.
- **Fără voci sau chipuri clonate:** folosim doar voci generice ElevenLabs (create cu Voice Design sau din biblioteca standard), plus edge-tts ca rezervă.
- **Muzică doar cu permisiune:** demo-ul folosește filmările noastre de la Hackstage; la evenimentele cu public, muzica implicită e din biblioteca Mixkit (licență liberă), iar sunetul filmat (care poate conține muzică protejată) e doar la alegere, cu avertisment.
- **Datele participanților:** codurile de bilet și emailurile nu se păstrează în clar (HMAC) și nu ajung la niciun AI.
- **Fără date personale reale** trimise la AI: testăm cu date fictive; Gemini primește doar cadre și datele publice ale evenimentului.
- **Fără conținut inventat:** prompturile și codul interzic artiști, date, prețuri sau cifre care nu sunt în formular.
- **Transparență:** fiecare moment ales are scorul și motivul afișate.

## Arhitectură și stack

```
frontend/   Next.js 16 (export static), Tailwind 4, Motion, GSAP. Găzduit pe DirectAdmin.
backend/    Python 3.12, FastAPI, SQLite, FFmpeg, librosa, Gemini, ElevenLabs, faster-whisper. Pe Contabo (Ubuntu).
```

- **Frontend static** (`output: "export"`): fără server Node; parametrii merg în query (`?id=`). Cheamă backend-ul prin `NEXT_PUBLIC_API_URL`.
- **Backend** la `https://api-afterglow.erainnovations.ro`, în spatele nginx (HTTPS cu Let's Encrypt), uvicorn pe `127.0.0.1:8710`, pornit cu pm2. Toate rutele încep cu `/api/`.
- **Date:** SQLite (`DATA_DIR/afterglow.db`) pentru proiecte și clipuri; fișierele în `DATA_DIR/projects/<id>/` (`raw/` originale, `work/` normalizate și cadre, `out/` video-urile finale); rezultatele pipeline-ului în `project.json`.
- **Joburi lungi** în fundal (un worker), status în SQLite, frontend-ul face polling la 1 s.
- **Prompturi** în `backend/prompts/*.md` (`vision.md`, `editor.md`, `voiceover.md`, `captions.md`), editabile fără restart; Gemini răspunde în JSON validat cu Pydantic.

## Rulare locală și deploy

### Frontend

```bash
cd frontend
npm install
npm run dev          # http://localhost:3000
npm run build        # site-ul static în frontend/out/
```

Link-uri utile: `/rezultat/?id=demo` deschide proiectul demo Hackstage (merge și fără server); `/eveniment/#demo` încarcă clipurile demo; `?lang=en` deschide varianta în engleză; `/diagnostic/` testează API-ul.

**Publicare pe DirectAdmin:** `bash frontend/scripts/zip.sh` face build-ul și scoate `zips/afterglow-frontend-v<versiune>.zip`; în File Manager → `public_html/` urci zip-ul și dai **Extract** acolo (conține și `.htaccess`).

**Screenshot-uri:** `cd frontend && npm run build && bash scripts/screenshots.sh` (Chrome headless). Cele din README sunt în `screenshots/readme/`.

**Proiectul demo:** `python3 frontend/scripts/demo-snapshot.py [id] [--texts]` copiază un proiect procesat de pe server în `frontend/public/demo/project/`.

### Backend

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
DATA_DIR=./data .venv/bin/uvicorn main:app --reload --port 8710   # http://localhost:8710/api/docs
```

Pentru frontend-ul local legat de API-ul local: `NEXT_PUBLIC_API_URL=http://localhost:8710` în `frontend/.env.local`. Ai nevoie de FFmpeg (cu libx264 și libass) în `PATH`.

Variabile în `.env`: `FRONTEND_ORIGINS` (CORS), `DATA_DIR`, `GEMINI_API_KEY`, `GEMINI_MODEL` (implicit `gemini-3.5-flash-lite`), `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID_RO`, `ELEVENLABS_VOICE_ID_EN`, `ELEVENLABS_MODEL` (implicit `eleven_multilingual_v2`), `TTS_PROVIDER` (`edge` | `elevenlabs`), `WHISPER_MODEL`. Fără chei, aplicația merge în continuare: scor vizual local, montaj algoritmic, voce edge-tts, texte simple.

### Pe server (Contabo, Ubuntu)

Codul în `/srv/afterglow/app`, mediul Python în `/srv/afterglow/venv`, cheile în `/srv/afterglow/.env`. Update după un push:

```bash
cd /srv/afterglow/app && git pull
uv pip install --python /srv/afterglow/venv/bin/python -r backend/requirements.txt
pm2 restart afterglow-api --update-env
curl -s https://api-afterglow.erainnovations.ro/api/health
```

Dacă s-a schimbat `backend/nginx.conf`: copiezi doar ce s-a schimbat în `/etc/nginx/sites-available/api-afterglow.conf` (are blocurile SSL de la certbot), apoi `nginx -t && systemctl reload nginx`. Backup la bază: `sqlite3 /srv/afterglow/data/afterglow.db ".backup /srv/afterglow/data/afterglow-$(date +%F-%H%M).db"`.

## API

| Rută | Ce face |
|---|---|
| `GET /api/health` | starea serverului: versiune, FFmpeg, `DATA_DIR` |
| `POST /api/projects` | creează evenimentul (F1): `name`, `artist`, `date`, `city`, `tickets`, `language` (`ro`/`en`/`both`), `tone` (`energic`/`elegant`/`amuzant`), `theme` (`atmosfera`/`nostalgie`/`anunt`), `edit_style` |
| `GET /api/projects/{id}` | evenimentul, cu clipurile lui |
| `DELETE /api/projects/{id}` | șterge proiectul și fișierele lui |
| `POST /api/projects/{id}/clips` | urcă un clip (multipart `file`): MP4/MOV, max 60 s, 500 MB, 10 pe proiect; pregătirea pornește imediat |
| `GET /api/projects/{id}/clips/{clip}/thumb` | thumbnail-ul clipului |
| `DELETE /api/projects/{id}/clips/{clip}` | șterge un clip |
| `POST /api/projects/{id}/process` | pornește procesarea completă în fundal |
| `GET /api/projects/{id}/status` | pentru polling: pas, progres, eroare, timp scurs, **`eta_s`** (secunde rămase, estimate din procesările trecute), pașii planificați |
| `GET /api/projects/{id}/analysis` | rezultatele (`project.json`): preprocesare, audio (BPM, beat-uri, curbă, drop-uri, ancoră), scoruri Gemini, momente (hype score, interval, motiv), montaj, reel, recap, **kit** |
| `GET /api/projects/{id}/files/{cale}` | fișiere generate din `work/` și `out/` (ex. `out/reel.mp4`); `?download=1` pentru descărcare |
| `POST /api/projects/{id}/edit` | „Editează din nou”: alt `edit_style`, refăcute doar montajul, reel-ul și recap-ul |
| `POST /api/projects/{id}/preview` | previzualizare rapidă: primele 6 s la 360p, fără să schimbe proiectul |
| `POST /api/projects/{id}/texts` | (re)scrie textele și calendarul, opțional cu alt `tone`; video-urile rămân |
| `POST /api/projects/{id}/cover` | reface coperta (9:16 + 4:5): `moment` (id-ul momentului, gol = cel mai bun cadru), `title` (gol = numele evenimentului) |
| `POST /api/projects/{id}/sync` | multi-cameră: ce clipuri au fost filmate în același timp și cu ce decalaj (doar citește clipurile pregătite) |
| `GET /api/editor` | preseturile, look-urile și fonturile |
| `POST /api/events` | F19: creează evenimentul cu public (`name`, `date`, `city`, `description`, `language`, `max_clips`, `categories: [{name, kind: artist/zona/altele, vibe}]`); răspunsul conține `admin_key` (o singură dată) |
| `GET /api/events/{id}` | public: numele, categoriile, dacă se mai poate urca |
| `GET /api/events/{id}/admin` · `PATCH` · `DELETE` | organizatorul (`Authorization: Bearer <admin_key>`): tot evenimentul, clipurile, analiza |
| `POST /api/events/{id}/attendees` · `/attendees/csv` | importul biletelor: JSON `{attendees: [{ticket, email}], replace}` sau CSV multipart |
| `POST /api/events/{id}/login` | participantul: `{ticket, email}` → sesiune |
| `GET /api/events/{id}/me` · `POST /api/events/{id}/clips?category=` | clipurile participantului; upload într-o categorie (max. `max_clips`) |
| `PATCH /api/events/{id}/clips/{clip}` | organizatorul: `{category, hidden}` |
| `POST /api/events/{id}/close` · `/reopen` · `/analyze` | închide încărcările și analizează; redeschide; analizează din nou |
| `POST /api/events/{id}/renders` · `GET` · `DELETE /renders/{r}` | generează `{kind: reel/aftermovie, category, variants, preset, length, music: auto/original/vibe:stil/id}`; biblioteca |
| `GET /api/events/{id}/files/{r}.mp4` | video-urile și posterele din bibliotecă |
| `POST /api/events/{id}/music` · `GET /api/music` | piesa organizatorului; biblioteca de muzică |
| `GET /api/diagnostics` | server, unelte, totaluri, limite, chei setate (fără valori), starea ElevenLabs (voci, model, credite) |

`edit_style` = `{preset: "auto" | id, overrides: {...}, brief, length: 0 | 15 | 30 | 45 | 60, ai_label: true | false, subtitles: "pop" | "bold" | "minimal" | "karaoke"}`. Dacă la `/edit` se schimbă doar `subtitles`, se reface doar recap-ul.

## Unelte AI și open-source

Claude Code (scrierea codului), Gemini API (analiza cadrelor, editorul AI, scriptul vocii, textele de postare), ElevenLabs (voce, elevenlabs.io), Mixkit (muzica fără copyright pentru evenimentele cu public, Stock Music Free License), edge-tts (voce de rezervă), faster-whisper (timpii subtitrărilor), librosa (analiză audio), SciPy (corelația pentru multi-cameră), Pillow (măsurarea titlului copertei), FFmpeg (video), mediabunny (comprimare în browser, MPL-2.0), Next.js, Tailwind CSS, Motion, GSAP (animații), FastAPI, SQLite, nginx, certbot (Let's Encrypt), Google Fonts (fonturi OFL). Fotografiile de pe prima pagină sunt de pe Unsplash.

## Echipa

**ERA INNOVATIONS**: Stefan (dezvoltare), Riki (produs, testare, conținut, prompturi), Vlad (pitch, business).
