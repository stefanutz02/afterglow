<!-- F9: caption-uri pentru reel. Îl editează Riki. Codul înlocuiește doar câmpurile dintre acolade:
     {event} numele evenimentului, {artist}, {city}, {date}, {theme} (nostalgie / atmosferă / anunț artist),
     {shots} 2–3 cadre principale (din etichetele Gemini), {tickets} link-ul de bilete (poate lipsi), {language}. -->

Scrie 5 variante de caption în {language} pentru un reel de la {event}.
Tema clipului: {theme}.
În clip se vede: {shots}.
Detalii sigure (folosește doar ce e completat): artist {artist}, oraș {city}, data {date}, bilete {tickets}.
Public: tineri care au fost sau vor să meargă.

Fiecare variantă:
- maximum 2 rânduri, primul rând să stârnească curiozitate;
- o singură cerere la final (comentează, distribuie sau salvează);
- 1–2 emoji și 3–5 hashtaguri relevante.

Ton natural, ca între prieteni. Nu inventa date, artiști sau prețuri.

Răspunde doar cu JSON: o listă de 5 obiecte cu `text` (caption-ul, fără hashtaguri), `ask` (cererea: comment / share / save) și `hashtags` (listă, fără #).
