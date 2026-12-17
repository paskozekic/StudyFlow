# StudyFlow - trenutačno stanje (2026-12-17)

## Napravljeno

- Profil učenja: doba dana, dnevna ograničenja, pauze, broj kolegija dnevno, dani za ponavljanje,
  dani odmora u tjednu (0–3: nedjelja, subota, srijeda), tempo i postavke po vrsti obveze.
  Nespremljene izmjene čuvaju se kao nacrt u pregledniku.
- Osvrti na kolegije: svi FER predmeti (431), ocjene po temi, broj zadaća i labosa s
  pripremom (generalno ili pojedinačno po zadaći i labosu), priprema za predavanja.
- Procjena sati po ECTS-u: samostalni rad = ECTS × 27,5 h − nastava, udio po vrsti obveze
  (ispit 40 %, kolokvij 25 %, projekt 30 %, seminar 15 %). Svaki osvrt vrijedi kao jedna
  ECTS procjena. Koristi se u novoj obvezi i pri uvozu ispita s FER-a.
- Čišćenje podataka s poništavanjem. Povezani FER kalendar vraća obrisane buduće stavke.
- Prozori se zatvaraju samo na X.

## Sljedeće

- Prije objave aplikacije na internetu: server dohvaća bilo koju `http`/`https` poveznicu,
  pa treba blokirati lokalne i privatne adrese (`server/src/importService.js`).
- Popis FER predmeta (`server/src/ferCourses.js`) ne osvježava se sam: za novu akademsku
  godinu treba ga ponovno skupiti s FERWeba.
- Neodgovoreno: treba li nakon brisanja učenja pauzirati planiranje (planer ih inače ponovno stvori).

## Odluke

- Jedna grana `main`, bez CI-ja. Prije pusha moraju proći testovi i build.
- `local/` i `.claude/` ne idu u repozitorij.
- Sati iz profila za vrstu obveze imaju prednost pred ECTS procjenom.
- Dani odmora i ostale postavke profila su želje: planer ih popušta samo kad inače ne stane do roka.

## Ključne datoteke

- `server/src/planner.js` - planer s profilom i danima odmora
- `server/src/estimate.js` - procjena sati po ECTS-u i osvrtima
- `server/src/ferCourses.js` - FER predmeti s ECTS-om i satima nastave
- `server/src/cleanupService.js` - čišćenje i poništavanje
- `client/src/components/ReviewsModal.jsx`, `ProfileModal.jsx`, `CleanupModal.jsx`

## Rezultati provjera

- `npm test` (baza u memoriji): 55/55
- `npm run test:pg -w server` (baza `studyflow_test`): 55/55
- `npm run build`: uspješno
- Sučelje provjereno u pregledniku na privremenoj bazi i (bez spremanja) na lokalnoj aplikaciji.
