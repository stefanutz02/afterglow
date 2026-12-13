<!-- Ce fel de eveniment e (cercetarea de la începutul procesării). Îl editează Riki. Două părți, separate de linia cu JSON:
     prima merge la Gemini cu Google Search (răspuns liber, cu surse), a doua transformă ce s-a găsit în JSON.
     Câmpuri: {event}, {artist}, {city}, {date}, {link} linkul pus de organizator, {about} descrierea organizatorului,
     {language}, {kinds} tipurile permise, {found} ce a găsit prima cerere. -->

Caută pe web evenimentul de mai jos și spune-mi, în {language}, ce este de fapt.

- Numele: {event}
- Artist / invitați / line-up: {artist}
- Oraș și locație: {city}
- Data: {date}
- Linkul organizatorului: {link}
- Ce a scris organizatorul despre el: {about}

Vreau să știu: ce fel de eveniment e (festival de muzică, concert, hackathon, conferință, eveniment sportiv, de companie etc.), cine îl organizează, ce se întâmplă acolo, pentru cine e, cum vorbesc organizatorii și participanții despre el (cuvinte, ton), ce urmează după (ediție nouă, înscrieri, bilete, nimic), și unde duce linkul.
Dacă nu găsești nimic sigur despre exact acest eveniment, spune clar asta și deduce doar din nume și din descrierea organizatorului. Nu confunda cu alt eveniment cu nume asemănător.

<!-- JSON -->

Evenimentul: {event} ({city}, {date}). Descrierea organizatorului: {about}. Linkul: {link}.

Ce s-a găsit pe web:
{found}

Pe baza asta (descrierea organizatorului are prioritate dacă se contrazic), răspunde în JSON, cu textele în {language}:
- `kind`: unul dintre: {kinds}
- `summary`: 1–2 propoziții, ce e evenimentul, concret (fără laude)
- `audience`: pentru cine e, câteva cuvinte
- `vocabulary`: 3–8 cuvinte sau expresii pe care le folosesc chiar ei (ex. la un hackathon: „echipe”, „24 de ore”, „pitch”, „jurizare”)
- `avoid`: cuvinte care NU se potrivesc și pe care un AI le-ar folosi greșit (ex. la un hackathon: „petrecere”, „festival”, „DJ”, „bilete”)
- `cta`: îndemnul potrivit la finalul unui video, maximum 6 cuvinte (ex. „Bilete: link în bio” doar dacă chiar se vând bilete; altfel „Înscrieri la ediția următoare”, „Urmărește-ne pentru 2027”, „Mulțumim tuturor echipelor”)
- `link_label`: unde duce linkul organizatorului, 1–2 cuvinte („bilete”, „înscrieri”, „site”, „program”); gol dacă nu e link
