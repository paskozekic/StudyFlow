# StudyFlow - trenutačno stanje (2026-12-02)

## Napravljeno

- FER raspored preko poveznice koja se sama osvježava (uz dosadašnji uvoz .ics datoteke).
- Nove vrste obveza (laboratorij, seminar, ostalo) i boje aktivnosti u kalendaru.
- Ljepši unos tjednih termina. Maknut gumb „Preraspodijeli”.
- Upute za AI alate: `AGENTS.md`, `CLAUDE.md`, `.agents/`, `.cursor/`. Prečaci POCETAK i GOTOVO.

## Sljedeće

- Prije objave aplikacije na internetu: server dohvaća bilo koju `http`/`https` poveznicu,
  pa treba blokirati lokalne i privatne adrese (`server/src/importService.js`).

## Odluke

- Jedna grana `main`, bez CI-ja. Prije pusha moraju proći testovi i build.
- `local/` i `.claude/` ne idu u repozitorij.

## Ključne datoteke

- `server/src/importService.js` - uvoz i osvježavanje s poveznice
- `server/src/schema.sql` - nova tablica `settings`
- `client/src/components/ImportModal.jsx` - sučelje za FER raspored
- `server/test/subscription.test.js` - testovi pretplate

## Rezultati provjera

- `npm test` (baza u memoriji): 29/29
- `npm run test:pg -w server` (baza `studyflow_test`): 29/29
- `npm run build`: uspješno
- Sučelje nije ručno provjereno u pregledniku u sklopu ovog GOTOVO.
