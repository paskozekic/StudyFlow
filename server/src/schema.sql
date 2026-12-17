CREATE TABLE IF NOT EXISTS courses (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#2E75B6'
);

CREATE TABLE IF NOT EXISTS obligations (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'ispit',
  due_date DATE NOT NULL,
  effort_hours REAL NOT NULL,
  priority INTEGER NOT NULL DEFAULT 2,
  material TEXT,
  source_uid TEXT
);

-- Tjedni prozori u kojima student može učiti (0 = nedjelja). Vremena su 'HH:MM', kraj može biti '24:00'.
CREATE TABLE IF NOT EXISTS availability_windows (
  id SERIAL PRIMARY KEY,
  weekday INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL
);

-- Tjedni prozori kad student NE može učiti (npr. svaki ponedjeljak 10–12); isti oblik kao dostupnost.
CREATE TABLE IF NOT EXISTS busy_windows (
  id SERIAL PRIMARY KEY,
  weekday INTEGER NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL
);

-- Konkretni zauzeti blokovi (predavanje, posao, put…) koji se oduzimaju od dostupnosti.
CREATE TABLE IF NOT EXISTS unavailability (
  id SERIAL PRIMARY KEY,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'obveza',
  note TEXT,
  source_uid TEXT
);
-- Termini učenja, start_at/end_at su lokalni 'YYYY-MM-DDTHH:MM'.
CREATE TABLE IF NOT EXISTS study_sessions (
  id SERIAL PRIMARY KEY,
  obligation_id INTEGER NOT NULL REFERENCES obligations(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  hours REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned'
);
-- Osvrti na kolegij: koliko je trebalo učiti za ispit, kolokvij ili labos i treba li se pripremati.
-- topic je 'opcenito' ili vrsta obveze, preparation 'ne', 'malo' ili 'da', difficulty od 1 do 5.
CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  author TEXT,
  topic TEXT NOT NULL DEFAULT 'opcenito',
  title TEXT,
  hours REAL,
  difficulty INTEGER,
  preparation TEXT,
  comment TEXT,
  created_at TEXT NOT NULL
);
-- Podaci o kolegiju u osvrtu: broj domaćih zadaća i labosa sa satima pripreme za svaku te
-- priprema za predavanja ('ne', 'malo' ili 'da', uz sate tjedno).
-- Dodaju se i bazama u kojima tablica već postoji.
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS homework_count INTEGER;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS homework_hours REAL;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS lab_count INTEGER;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS lab_hours REAL;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS lecture_prep TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS lecture_hours REAL;
-- Pojedinačno ocijenjene zadaće i labosi kao JSON popis s vrstom, nazivom, satima i težinom.
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS items TEXT;
-- Postavke aplikacije kao ključ i vrijednost, npr. poveznica na FER kalendar.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
