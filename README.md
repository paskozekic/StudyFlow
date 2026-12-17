# StudyFlow

Pametni planer učenja za studente. Student unese kolegije, ispite i rokove te koliko sati
učenja procjenjuje. StudyFlow od toga i od raspoloživog vremena složi dnevni raspored. Kad
student propusti termin, plan se sam preraspodijeli.

Namijenjeno studentima FER-a (Fakultet elektrotehnike i računarstva, Sveučilište u Zagrebu).

## Funkcionalnosti

- **FER raspored preko poveznice ili .ics datoteke**: zalijepi poveznicu na svoj FER kalendar i StudyFlow ga automatski osvježava pri svakom otvaranju (najviše jednom na sat), bez lozinke. Može i jednokratni uvoz .ics datoteke. Predavanja, laboratoriji i ostali termini postaju zauzeto vrijeme, a međuispiti i ispiti se nude kao obveze s predloženim brojem sati učenja; kolegiji se stvaraju sami. Ponovni uvoz zamjenjuje buduće termine i ažurira datume ispita bez duplikata.
- **Unos obveza**: kolegiji, ispiti, kolokviji, zadaće i projekti s rokom, procjenom sati, prioritetom i opisom gradiva.
- **Slobodno i zauzeto vrijeme na isti način**: u istom prozoru preklopnik „Slobodno / Zauzeto”; oba su tjedni termini po danima (npr. pon 9–12 i 15–21) s brzim postavljanjem za radne dane, vikend ili sve dane. Zauzeto se oduzima od slobodnog. Jednokratno zauzeto (klik u kalendar, uvezeni FER termini) veže se uz točan datum.
- **Pametno planiranje**: sati se raspoređuju ravnomjerno do dana prije roka i slažu u konkretne slobodne termine, u blokovima do 2 h uz izmjenu predmeta. Kad vremena nema dovoljno, prednost imaju hitnije obveze i one višeg prioriteta.
- **Profil učenja**: doba dana kad se najbolje koncentriraš, dnevno ograničenje radnim danom i vikendom, uzastopno učenje bez pauze i pauze, najviše kolegija na dan, dani za ponavljanje, dani odmora u tjednu (0–3: nedjelja, pa subota, pa srijeda; uče se samo ako inače ne stane do roka) i tempo; napredno po vrsti obveze (sati, početak pripreme, učenje bez pauze). Ograničenje se prekoračuje samo kad inače ne stane do roka, i takvi su dani označeni. Nespremljene izmjene čuvaju se kao nacrt u pregledniku dok ih ne spremiš ili odbaciš.
- **Dinamička prilagodba**: „Nije odrađeno” na terminu odmah preraspoređuje plan od trenutnog vremena nadalje (može i isti dan navečer) i javlja kamo je učenje premješteno. Termini neodrađeni do kraja dana sami postaju propušteni.
- **Procjena sati po ECTS-u i osvrtima**: za FER predmete poznati su ECTS bodovi i sati nastave (FERWeb). Samostalni rad je ECTS × 27,5 h bez nastave, a od toga se za ispit predlaže 40 %, za kolokvij 25 %, za projekt 30 % i za seminar 15 %. Svaki osvrt sa satima za tu vrstu obveze vrijedi koliko i ECTS procjena, pa s više osvrta procjena sve više prati stvarno iskustvo. Procjena se nudi pri unosu obveze i uvozu ispita s FER-a; sati upisani u profilu za vrstu obveze imaju prednost.
- **Osvrti na kolegije**: prostor u stilu recenzija gdje se za svaki kolegij zapisuje koliko je trebalo učiti za ispit, kolokvij, labos ili zadaću, treba li se pripremati i kolika je težina (1–5), uz komentar. Neobavezno se upisuje i koliko kolegij ima domaćih zadaća i laboratorijskih vježbi te treba li se pripremati za predavanja, svaki put uz sate pripreme (po zadaći, po labosu, tjedno za predavanja). Zadaće i labosi mogu se ocijeniti generalno (broj i sati) ili individualno, svaka s nazivom, satima i težinom. Po kolegiju se vidi prosjek sati i uobičajena priprema po temi, a prosjek se nudi kao procjena sati pri unosu nove obveze. Osim vlastitih kolegija, osvrt se može napisati na bilo koji od ~430 FER predmeta (popis prijediplomskih programa i diplomskih profila u `server/src/ferCourses.js`); predmet tada postaje kolegij.
- **Čišćenje podataka s poništavanjem**: brisanje budućeg, prošlog, svega ili odabranog razdoblja, po vrsti (termini učenja, predavanja, laboratorijske vježbe, pauze, ostala zauzeća, obveze, tjedni termini), uz pregled broja prije brisanja. Zadnje čišćenje može se poništiti. Dok je FER kalendar povezan poveznicom, on ima prednost: osvježavanje ponovno dodaje obrisane buduće termine i ispite iz njega.
- **Praćenje napretka**: odrađeni sati, pripremljenost po obvezi i upozorenje kad do roka nema dovoljno vremena.

## Tehnologije

| Sloj     | Tehnologija                         |
| -------- | ----------------------------------- |
| Frontend | React + Vite (`client/`)            |
| Backend  | Node.js + Express (`server/`)       |
| Baza     | PostgreSQL (`server/src/schema.sql`) |

## Pokretanje

Potrebni su Node.js 22 ili noviji i Docker Desktop (za PostgreSQL).

```bash
npm install
npm run db:up                            # PostgreSQL u Dockeru, na portu 5433
cp server/.env.example server/.env       # postavlja DATABASE_URL
npm run dev
```

Frontend je dostupan na http://localhost:5174, a API na http://localhost:3001. Tablice se
stvaraju automatski pri pokretanju servera, a podaci ostaju u Docker volumenu
`studyflow-data` i nakon ponovnog pokretanja. Baza se nakon toga sama pokreće s Dockerom.

Bez `server/.env` server koristi **bazu u memoriji** (pg-mem) – zgodno za brzo isprobavanje,
ali se podaci gube pri svakom ponovnom pokretanju.

U Windows PowerShellu u kojem je izvršavanje skripti isključeno umjesto `npm` koristi `npm.cmd`.

## Ostale naredbe

```bash
npm test         # testovi planera i API-ja (baza u memoriji)
npm run build    # produkcijska verzija frontenda (client/dist)
npm start        # server koji poslužuje API i izgrađeni frontend
```

Isti testovi na pravom PostgreSQL-u (testna baza se prije svakog testa briše, zato zasebna baza):

```bash
docker compose exec db createdb -U studyflow studyflow_test
TEST_DATABASE_URL=postgres://studyflow:studyflow@localhost:5433/studyflow_test npm run test:pg -w server
```

## Struktura

```
client/src/
  App.jsx                 jedna stranica: kalendar + gumbi koji otvaraju pop-up prozore
  components/Calendar.jsx mjesečni kalendar (termini učenja i rokovi)
  components/*Modal.jsx   pop-up prozori: dan, nova obveza, obveze, kolegiji, vrijeme, napredak
server/src/
  ics.js                  čitanje .ics datoteke i razvrstavanje FER termina (predavanje, laboratorij, ispit)
  importService.js        uvoz: pregled, zauzeto vrijeme, ispiti kao obveze, ponovni uvoz
  freeTime.js             slobodni intervali: prozori dostupnosti − zauzeto − prošlo vrijeme
  planner.js              koliko sati koji dan i u koje termine (čista funkcija)
  planService.js          povezuje planer s bazom, preraspoređuje plan od "sada"
  app.js                  REST API
  db.js, schema.sql       spajanje na PostgreSQL / pg-mem i shema
server/test/              testovi (node:test)
```

## API

| Metoda | Putanja                 | Opis                                         |
| ------ | ----------------------- | -------------------------------------------- |
| GET/POST | `/api/courses`        | kolegiji                                     |
| PUT/DELETE | `/api/courses/:id`  |                                              |
| GET/POST | `/api/obligations`    | obveze (spremanje pokreće preraspodjelu)     |
| PUT/DELETE | `/api/obligations/:id` |                                          |
| GET/PUT | `/api/profile`         | profil učenja (dnevno ograničenje, učenje bez pauze, pauze, raspodjela učenja, postavke po vrsti); spremanje preraspoređuje plan |
| GET/PUT | `/api/availability`    | tjedno slobodno `{ weekday, start_time, end_time }` (0 = nedjelja) |
| GET/PUT | `/api/busy`            | tjedno zauzeto, isti oblik kao `/api/availability` |
| GET    | `/api/unavailability?from=&to=` | zauzeti blokovi                     |
| POST   | `/api/unavailability`   | novi blok, opcionalno `repeat: { weekdays, until }` |
| PUT/DELETE | `/api/unavailability/:id` |                                         |
| GET    | `/api/sessions?from=&to=` | termini učenja u rasponu datuma           |
| PATCH  | `/api/sessions/:id`     | `{ status: planned \| done \| missed }`; `missed` preraspoređuje plan i vraća sljedeće termine |
| POST   | `/api/import/ics/preview` | `{ ics }` ili `{ url }` → što će se uvesti (termini, kolegiji, ispiti) |
| POST   | `/api/import/ics`       | uvoz; `exams: [{ uid, effort_hours }]` su ispiti za koje se planira učenje; s `url` se sprema poveznica |
| GET/DELETE | `/api/import/subscription` | spremljena poveznica i zadnje osvježavanje / prekid veze |
| POST   | `/api/import/sync`      | osvježi s poveznice (`{ force: true }` odmah, inače najviše jednom na sat); novi i obrisani ispiti se dodaju, odznačeni pri ručnom uvozu ne |
| POST   | `/api/cleanup/preview`  | `{ kinds, period: future \| past \| all \| range, from, to }` → što bi se obrisalo |
| POST   | `/api/cleanup`          | isti oblik; briše i pamti za poništavanje |
| GET    | `/api/cleanup/last`     | zadnje čišćenje koje se može poništiti |
| POST   | `/api/cleanup/undo`     | vraća zadnje čišćenje i preraspoređuje plan |
| GET/POST | `/api/reviews`        | osvrti na kolegije (najnoviji prvi) / novi osvrt (uz `course_id` ili `course_name` FER predmeta) |
| PUT/DELETE | `/api/reviews/:id`  | izmjena / brisanje osvrta |
| GET    | `/api/catalog`          | popis FER predmeta s ECTS bodovima i satima nastave |
| GET    | `/api/estimates`        | procjena sati po kolegiju i vrsti obveze (ECTS + osvrti) |
| POST   | `/api/plan/replan`      | ručna preraspodjela                          |
| GET    | `/api/progress`         | napredak i pripremljenost                    |

Prototip je trenutačno za jednog korisnika (bez prijave).
