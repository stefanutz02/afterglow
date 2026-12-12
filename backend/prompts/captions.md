<!-- F9: kitul de postare (texte pentru rețele + calendarul pe 7 zile). Îl editează Riki. Codul înlocuiește doar câmpurile dintre acolade:
     {event} numele evenimentului, {artist}, {city}, {date}, {tickets} link-ul de bilete („-” = lipsește),
     {theme} (nostalgie / atmosferă / anunț artist), {tone} (energic / elegant / amuzant), {shots} ce se vede în cele mai bune cadre,
     {plan} ce se postează în fiecare din cele 7 zile (zilele, rețelele și orele le decide codul), {language}.
     Codul taie textele prea lungi, scoate variantele cu clișee și pune singur link-ul de bilete pe Shorts și în ultima zi. -->

Scrie textele de postare în {language} pentru clipurile de la {event}.
Tema: {theme}. Tonul: {tone}.
În cele mai bune cadre se vede: {shots}.
Detalii sigure (folosește doar ce e completat, „-” înseamnă că lipsește): artist {artist}, oraș {city}, data {date}, bilete {tickets}.
Public: tineri care au fost sau vor să meargă.

1. `tiktok`: caption pentru hype reel (fără voce). Maximum 2 rânduri, primul rând oprește scroll-ul. O singură cerere la final (comentează, distribuie sau salvează).
2. `reels`: caption pentru recap-ul cu voce, pe Instagram. 2–3 propoziții, „link în bio” dacă există bilete.
3. `shorts`: `title` (maximum 90 de caractere, începe cu numele evenimentului, spune ce se întâmplă în clip) și `text` (o propoziție).
Fiecare cu `hashtags`: 3–5, fără #, relevante (evenimentul, orașul, genul), nu generice.

4. `days`: exact 7 obiecte, în ordinea din plan, fiecare cu `title` (2–5 cuvinte, ce e postarea) și `text` (caption-ul postării, 1–2 propoziții):
{plan}

Ton natural, ca între prieteni. 1–2 emoji în total pe caption, nu mai mult. Fără semne de exclamare multiple.
Interzise: „energie pură”, „magie”, „de neuitat”, „experiență unică”, „vibe-uri”, „momente epice”, „noaptea perfectă”.
Nu inventa date, artiști, prețuri sau numere (câți oameni au fost etc.).

Răspunde doar cu JSON: un obiect cu `tiktok`, `reels`, `shorts` (fiecare cu `title`, `text`, `hashtags`) și `days`.
