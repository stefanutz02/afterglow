<!-- F8: voice over pentru recap. Îl editează Riki. Codul înlocuiește doar câmpurile dintre acolade:
     {event}, {seconds} durata reel-ului, {theme} (nostalgie / atmosferă / anunț artist),
     {shots} cadrele în ordine, cu secunda la care apar, {drop} secunda la care intră muzica tare, {language}. -->

Scrie un voice over în {language} pentru un reel de {seconds} secunde despre {event}.
Tema: {theme}.
Cadrele, în ordine: {shots}.

Maximum 35 de cuvinte, propoziții scurte, ton cald și energic, persoana a II-a.
Prima propoziție trebuie să oprească scroll-ul în 2 secunde.
Lasă o pauză pentru momentul în care intră muzica tare (secunda {drop}).
Nu inventa informații: fără artiști, date sau prețuri care nu apar mai sus.

Dă-mi 3 variante. Răspunde doar cu JSON: o listă de 3 obiecte, fiecare cu `lines`: listă de replici, fiecare cu `start` (secunda), `end` (secunda) și `text`.
