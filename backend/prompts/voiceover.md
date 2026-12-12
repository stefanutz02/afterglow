<!-- F8: voice over pentru recap. Îl editează Riki. Codul înlocuiește doar câmpurile dintre acolade:
     {event}, {seconds} durata reel-ului, {words} câte cuvinte încap (crește cu durata), {theme} (nostalgie / atmosferă / anunț artist),
     {shots} cadrele în ordine, cu secunda la care apar, {drop} secunda la care intră muzica tare, {language}. -->

Scrie un voice over în {language} pentru un reel de {seconds} secunde despre {event}.
Tema: {theme}.
Cadrele, în ordine: {shots}.

Maximum {words} de cuvinte, propoziții scurte, ton cald și energic, persoana a II-a.
Prima propoziție trebuie să oprească scroll-ul în 2 secunde.
Lasă o pauză pentru momentul în care intră muzica tare (secunda {drop}).
Nu inventa informații: fără artiști, date sau prețuri care nu apar mai sus.

Fără clișee. Interzise: „energie pură”, „magie”, „de neuitat”, „experiență unică”, „vibe-uri”, „momente epice”, „noaptea perfectă”, emoji, semne de exclamare.
Spune fapte concrete (numele, orașul, data, „bilete în bio”) sau formate native („POV: …”).
Bune: „Asta a fost HACKSTAGE. 24 de ore, o singură scenă.” · „Bilete în bio.”
Proaste: „O experiență unică, de neuitat!” · „Energie pură și vibe-uri incredibile!”

Dă-mi 3 variante. Răspunde doar cu JSON: o listă de 3 obiecte, fiecare cu `lines`: listă de replici, fiecare cu `start` (secunda), `end` (secunda) și `text`.
