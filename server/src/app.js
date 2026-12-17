import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPlanService } from './planService.js';
import { CLEANUP_KINDS, CLEANUP_PERIODS, createCleanupService } from './cleanupService.js';
import { addDays, diffDays, isISODate, weekday } from './dates.js';
import { isDateTime, isTime, toMinutes } from './freeTime.js';
import { COURSE_COLORS, ImportError, createImportService } from './importService.js';
import { FER_COURSES } from './ferCourses.js';
import { HOURS_PER_ECTS, TYPE_SHARE, catalogCourse, createEstimateService, selfStudyHours } from './estimate.js';
import { BLOCK_MINUTES, EMPTY_PROFILE, FOCUS_TIMES, PACES, getProfile, saveProfile } from './profile.js';

const OBLIGATION_TYPES = ['ispit', 'kolokvij', 'zadaca', 'laboratorij', 'projekt', 'seminar', 'ostalo'];
const SESSION_STATUSES = ['planned', 'done', 'missed'];
const UNAVAILABILITY_CATEGORIES = ['predavanje', 'laboratorij', 'ispit', 'posao', 'obveza', 'pauza', 'put', 'ostalo'];
const MAX_REPEAT_DAYS = 366;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fail = (message) => {
  throw new HttpError(400, message);
};

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'Nije pronađeno');
  return id;
}

function parseCourse(body) {
  const name = String(body?.name ?? '').trim();
  const color = String(body?.color ?? '#2E75B6');
  if (!name) fail('Naziv kolegija je obavezan');
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) fail('Boja mora biti u obliku #RRGGBB');
  return { name, color };
}

function parseObligation(body) {
  const o = {
    course_id: Number(body?.course_id),
    title: String(body?.title ?? '').trim(),
    type: body?.type ?? 'ispit',
    due_date: body?.due_date,
    effort_hours: Number(body?.effort_hours),
    priority: Number(body?.priority ?? 2),
    material: body?.material ? String(body.material).trim() : null,
  };
  if (!Number.isInteger(o.course_id)) fail('Odaberi kolegij');
  if (!o.title) fail('Naziv obveze je obavezan');
  if (!OBLIGATION_TYPES.includes(o.type)) fail('Nepoznata vrsta obveze');
  if (!isISODate(o.due_date)) fail('Neispravan datum roka');
  if (!(o.effort_hours > 0 && o.effort_hours <= 500)) fail('Procijenjeno vrijeme učenja mora biti veće od 0 i najviše 500 sati');
  if (![1, 2, 3].includes(o.priority)) fail('Prioritet mora biti 1, 2 ili 3');
  return o;
}

const REVIEW_TOPICS = ['opcenito', ...OBLIGATION_TYPES.filter((t) => t !== 'ostalo')];
const REVIEW_PREPARATION = ['ne', 'malo', 'da'];

const REVIEW_ITEM_KINDS = ['homework', 'lab']; // ujedno prefiks stupaca s brojem i satima

/** Zadaće i labosi ocijenjeni pojedinačno: [{ kind, title, hours, difficulty }]. */
function parseReviewItems(value) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) fail('Neispravan popis zadaća i labosa');
  const items = value.map((item) => {
    const hours = item?.hours === null || item?.hours === undefined || item?.hours === '' ? null : Number(item.hours);
    const difficulty =
      item?.difficulty === null || item?.difficulty === undefined || item?.difficulty === '' ? null : Number(item.difficulty);
    const kind = item?.kind;
    if (!REVIEW_ITEM_KINDS.includes(kind)) fail('Nepoznata vrsta stavke: zadaća ili labos');
    if (hours !== null && !(hours >= 0 && hours <= 100)) fail('Sati za pojedinu zadaću ili labos: od 0 do 100');
    if (difficulty !== null && ![1, 2, 3, 4, 5].includes(difficulty)) fail('Težina zadaće ili labosa mora biti od 1 do 5');
    return { kind, title: String(item?.title ?? '').trim().slice(0, 60) || null, hours, difficulty };
  });
  for (const kind of REVIEW_ITEM_KINDS) {
    if (items.filter((i) => i.kind === kind).length > 50) fail('Najviše 50 zadaća ili labosa');
  }
  return items;
}

const FER_NAMES = new Map(FER_COURSES.map(([, name]) => [name.toLocaleLowerCase('hr'), name]));

function parseReview(body) {
  const text = (value, max) => String(value ?? '').trim().slice(0, max) || null;
  const optional = (value) => (value === null || value === undefined || value === '' ? null : Number(value));
  const r = {
    course_id: body?.course_id === undefined || body?.course_id === null ? null : Number(body.course_id),
    // osvrt na FER predmet koji još nije među kolegijima: kolegij se stvara pri spremanju
    course_name: FER_NAMES.get(String(body?.course_name ?? '').trim().toLocaleLowerCase('hr')) ?? null,
    author: text(body?.author, 60),
    topic: body?.topic ?? 'opcenito',
    title: text(body?.title, 80),
    hours: body?.hours === null || body?.hours === undefined || body?.hours === '' ? null : Number(body.hours),
    difficulty: body?.difficulty === null || body?.difficulty === undefined || body?.difficulty === '' ? null : Number(body.difficulty),
    preparation: body?.preparation || null,
    comment: text(body?.comment, 2000),
    homework_count: optional(body?.homework_count),
    homework_hours: optional(body?.homework_hours),
    lab_count: optional(body?.lab_count),
    lab_hours: optional(body?.lab_hours),
    lecture_prep: body?.lecture_prep || null,
    lecture_hours: optional(body?.lecture_hours),
  };
  if (!Number.isInteger(r.course_id) && !r.course_name) fail('Odaberi kolegij ili FER predmet');
  if (!REVIEW_TOPICS.includes(r.topic)) fail('Nepoznata tema osvrta');
  if (r.hours !== null && !(r.hours >= 0 && r.hours <= 500)) fail('Sati pripreme: dopušteno je od 0 do 500');
  if (r.difficulty !== null && ![1, 2, 3, 4, 5].includes(r.difficulty)) fail('Težina mora biti od 1 do 5');
  if (r.preparation !== null && !REVIEW_PREPARATION.includes(r.preparation)) fail('Nepoznat odgovor o pripremi');
  for (const [key, label] of [['homework_count', 'Broj domaćih zadaća'], ['lab_count', 'Broj laboratorijskih vježbi']]) {
    if (r[key] !== null && !(Number.isInteger(r[key]) && r[key] >= 0 && r[key] <= 50)) fail(`${label}: cijeli broj od 0 do 50`);
  }
  for (const [key, label] of [['homework_hours', 'Sati po domaćoj zadaći'], ['lab_hours', 'Sati pripreme po labosu']]) {
    if (r[key] !== null && !(r[key] >= 0 && r[key] <= 100)) fail(`${label}: dopušteno je od 0 do 100`);
  }
  if (r.lecture_prep !== null && !REVIEW_PREPARATION.includes(r.lecture_prep)) fail('Nepoznat odgovor o pripremi za predavanja');
  if (r.lecture_hours !== null && !(r.lecture_hours >= 0 && r.lecture_hours <= 40)) {
    fail('Priprema za predavanja: dopušteno je od 0 do 40 sati tjedno');
  }
  if (r.lecture_prep === 'ne') r.lecture_hours = null; // bez pripreme nema ni sati

  // Pojedinačne ocjene zamjenjuju ukupni broj i sate te vrste, da sažeci rade jednako.
  const items = parseReviewItems(body?.items);
  for (const kind of REVIEW_ITEM_KINDS) {
    const own = items.filter((i) => i.kind === kind);
    if (!own.length) continue;
    const hours = own.filter((i) => i.hours !== null).map((i) => i.hours);
    r[`${kind}_count`] = own.length;
    r[`${kind}_hours`] = hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 100) / 100 : null;
  }
  r.items = items.length ? JSON.stringify(items) : null;
  const fields = [
    'hours',
    'difficulty',
    'preparation',
    'comment',
    'homework_count',
    'homework_hours',
    'lab_count',
    'lab_hours',
    'lecture_prep',
    'lecture_hours',
    'items',
  ];
  if (fields.every((k) => r[k] === null)) fail('Osvrt je prazan: ispuni barem jedno polje');
  return r;
}

function parseProfile(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Neispravan profil');
  const number = (value, label, min, max, empty = null) => {
    if (value === null || value === undefined || value === '') return empty;
    const n = Number(value);
    if (!(n >= min && n <= max)) fail(`${label}: dopušteno je od ${min} do ${max}`);
    return n;
  };
  const whole = (...args) => {
    const n = number(...args);
    if (n !== null && !Number.isInteger(n)) fail(`${args[1]}: vrijednost mora biti cijeli broj`);
    return n;
  };
  const text = (value) => String(value ?? '').trim().slice(0, 80);
  const oneOf = (value, allowed, label) => {
    if (value === null || value === undefined || value === '') return allowed[0];
    if (!allowed.includes(value)) fail(`${label}: nepoznata vrijednost`);
    return value;
  };
  const block = (value) => {
    if (value === null || value === undefined || value === '') return null;
    if (!BLOCK_MINUTES.includes(Number(value))) fail(`Uzastopno učenje bez pauze mora trajati ${BLOCK_MINUTES.join(', ')} minuta`);
    return Number(value);
  };

  const types = {};
  for (const type of OBLIGATION_TYPES) {
    const t = body.types?.[type] ?? {};
    const parsed = {
      hours: number(t.hours, 'Sati učenja po vrsti', 0.5, 500),
      start_days: whole(t.start_days, 'Početak pripreme (dana prije)', 1, 365),
      block_minutes: block(t.block_minutes),
    };
    if (Object.values(parsed).some((v) => v !== null)) types[type] = parsed;
  }

  return {
    ...EMPTY_PROFILE,
    name: text(body.name),
    study_year: whole(body.study_year, 'Godina studija', 1, 6),
    study_program: text(body.study_program),
    focus_time: oneOf(body.focus_time, FOCUS_TIMES, 'Doba dana'),
    weekday_limit: number(body.weekday_limit, 'Dnevno ograničenje radnim danom', 0.5, 16),
    weekend_limit: number(body.weekend_limit, 'Dnevno ograničenje vikendom', 0.5, 16),
    block_minutes: block(body.block_minutes),
    break_minutes: whole(body.break_minutes, 'Pauza', 0, 60, 0),
    long_break_every: whole(body.long_break_every, 'Duga pauza nakon ciklusa učenja', 2, 8),
    long_break_minutes: whole(body.long_break_minutes, 'Duga pauza', 0, 180, 0),
    max_courses_per_day: whole(body.max_courses_per_day, 'Broj kolegija dnevno', 1, 10),
    pace: oneOf(body.pace, PACES, 'Raspodjela učenja'),
    review_days: whole(body.review_days, 'Dani za ponavljanje', 0, 14, 0),
    rest_days: whole(body.rest_days, 'Dani odmora u tjednu', 0, 3, 0),
    types,
  };
}

function parseCleanup(body) {
  const kinds = Array.isArray(body?.kinds) ? [...new Set(body.kinds)] : [];
  if (!kinds.length || !kinds.every((k) => CLEANUP_KINDS.includes(k))) fail('Odaberi što želiš obrisati');
  const { period, from, to } = body;
  if (!CLEANUP_PERIODS.includes(period)) fail('Nepoznato razdoblje');
  if (period === 'range' && !(isISODate(from) && isISODate(to) && from <= to)) {
    fail('Odaberi ispravan početak i kraj razdoblja');
  }
  return { kinds, period, from, to };
}

function parseWindows(body) {
  if (!Array.isArray(body) || body.length > 70) fail('Neispravan popis tjednih termina');
  return body.map((w) => {
    const window = { weekday: Number(w?.weekday), start_time: w?.start_time, end_time: w?.end_time };
    if (!Number.isInteger(window.weekday) || window.weekday < 0 || window.weekday > 6) fail('Neispravan dan u tjednu');
    if (!isTime(window.start_time) || !isTime(window.end_time)) fail('Vrijeme mora biti u obliku HH:MM');
    if (toMinutes(window.end_time) <= toMinutes(window.start_time)) fail('Kraj termina mora biti nakon početka');
    return window;
  });
}

/** Jedan zauzeti blok ili više njih kad je zadano ponavljanje (svaki se sprema zasebno). */
function parseUnavailability(body) {
  const block = {
    start_at: body?.start_at,
    end_at: body?.end_at,
    category: body?.category ?? 'obveza',
    note: body?.note ? String(body.note).trim() : null,
  };
  if (!isDateTime(block.start_at) || !isDateTime(block.end_at)) fail('Neispravan početak ili kraj');
  if (block.end_at <= block.start_at) fail('Kraj mora biti nakon početka');
  if (!UNAVAILABILITY_CATEGORIES.includes(block.category)) fail('Nepoznata vrsta zauzeća');

  const repeat = body?.repeat;
  if (!repeat) return [block];

  const weekdays = Array.isArray(repeat.weekdays) ? repeat.weekdays.map(Number) : [];
  const from = block.start_at.slice(0, 10);
  if (!weekdays.length || !weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) fail('Odaberi barem jedan dan');
  if (!isISODate(repeat.until) || repeat.until < from) fail('Datum kraja ponavljanja mora biti nakon početka');
  if (diffDays(from, repeat.until) > MAX_REPEAT_DAYS) fail('Ponavljanje može trajati najviše godinu dana');

  // Isto vrijeme na svaki odabrani dan; blok koji prelazi ponoć zadržava svoj pomak.
  const spanDays = diffDays(from, block.end_at.slice(0, 10));
  const occurrences = [];
  for (let d = from; d <= repeat.until; d = addDays(d, 1)) {
    if (!weekdays.includes(weekday(d))) continue;
    occurrences.push({
      ...block,
      start_at: `${d}${block.start_at.slice(10)}`,
      end_at: `${addDays(d, spanDays)}${block.end_at.slice(10)}`,
    });
  }
  if (!occurrences.length) fail('U odabranom razdoblju nema tih dana');
  return occurrences;
}

export function createApp(db, options = {}) {
  const planner = createPlanService(db, options);
  const importer = createImportService(db, planner, { fetchText: options.fetchText });
  const cleanup = createCleanupService(db, planner);
  const estimator = createEstimateService(db);
  const app = express();
  app.use(express.json({ limit: '6mb' })); // .ics raspored cijele godine

  const api = express.Router();

  // --- Kolegiji ---
  api.get('/courses', async (_req, res) => {
    const { rows } = await db.query('SELECT * FROM courses ORDER BY name');
    res.json(rows);
  });

  api.post('/courses', async (req, res) => {
    const c = parseCourse(req.body);
    const { rows } = await db.query('INSERT INTO courses (name, color) VALUES ($1, $2) RETURNING *', [c.name, c.color]);
    res.status(201).json(rows[0]);
  });

  api.put('/courses/:id', async (req, res) => {
    const c = parseCourse(req.body);
    const { rows } = await db.query('UPDATE courses SET name = $1, color = $2 WHERE id = $3 RETURNING *', [
      c.name,
      c.color,
      parseId(req.params.id),
    ]);
    if (!rows[0]) throw new HttpError(404, 'Kolegij nije pronađen');
    res.json(rows[0]);
  });

  api.delete('/courses/:id', async (req, res) => {
    const id = parseId(req.params.id);
    // Brišemo eksplicitno kako ne bismo ovisili o podršci za ON DELETE CASCADE.
    await db.query(
      'DELETE FROM study_sessions WHERE obligation_id IN (SELECT id FROM obligations WHERE course_id = $1)',
      [id],
    );
    await db.query('DELETE FROM obligations WHERE course_id = $1', [id]);
    await db.query('DELETE FROM reviews WHERE course_id = $1', [id]);
    const { rowCount } = await db.query('DELETE FROM courses WHERE id = $1', [id]);
    if (!rowCount) throw new HttpError(404, 'Kolegij nije pronađen');
    await planner.replan();
    res.status(204).end();
  });

  // --- Osvrti na kolegije (ne utječu na plan, pa se ne radi replan) ---
  const REVIEW_COLUMNS = [
    'course_id',
    'author',
    'topic',
    'title',
    'hours',
    'difficulty',
    'preparation',
    'comment',
    'homework_count',
    'homework_hours',
    'lab_count',
    'lab_hours',
    'lecture_prep',
    'lecture_hours',
    'items',
  ];
  const marks = () => REVIEW_COLUMNS.map((_, i) => `$${i + 1}`).join(', ');
  const withItems = (row) => ({ ...row, items: row.items ? JSON.parse(row.items) : [] });

  api.get('/catalog', (_req, res) => {
    res.json(
      FER_COURSES.map(([slug, name]) => {
        const course = catalogCourse(name);
        return { slug, name, ects: course.ects, contact_hours: course.contact, self_study_hours: selfStudyHours(course) };
      }),
    );
  });

  // Procjena sati po ECTS-u, pomaknuta osvrtima, za svaki kolegij i vrstu obveze.
  api.get('/estimates', async (_req, res) => {
    res.json({ hours_per_ects: HOURS_PER_ECTS, shares: TYPE_SHARE, courses: await estimator.forCourses() });
  });

  /** Kolegij istog naziva ako postoji, inače novi (bez obveza, pa plan ostaje isti). */
  const courseForName = async (name) => {
    const { rows } = await db.query('SELECT id, name FROM courses');
    const found = rows.find((c) => c.name.toLocaleLowerCase('hr') === name.toLocaleLowerCase('hr'));
    if (found) return found.id;
    const color = COURSE_COLORS[rows.length % COURSE_COLORS.length];
    return (await db.query('INSERT INTO courses (name, color) VALUES ($1, $2) RETURNING id', [name, color])).rows[0].id;
  };

  api.get('/reviews', async (_req, res) => {
    const { rows } = await db.query(
      `SELECT r.*, c.name AS course_name, c.color
       FROM reviews r JOIN courses c ON c.id = r.course_id
       ORDER BY r.created_at DESC, r.id DESC`,
    );
    res.json(rows.map(withItems));
  });

  api.post('/reviews', async (req, res) => {
    const r = parseReview(req.body);
    if (Number.isInteger(r.course_id)) await assertCourseExists(r.course_id);
    else r.course_id = await courseForName(r.course_name);
    const { rows } = await db.query(
      `INSERT INTO reviews (${REVIEW_COLUMNS.join(', ')}, created_at)
       VALUES (${marks()}, $${REVIEW_COLUMNS.length + 1}) RETURNING *`,
      [...REVIEW_COLUMNS.map((c) => r[c]), planner.now()],
    );
    res.status(201).json(withItems(rows[0]));
  });

  api.put('/reviews/:id', async (req, res) => {
    const r = parseReview(req.body);
    if (!Number.isInteger(r.course_id)) fail('Odaberi kolegij');
    await assertCourseExists(r.course_id);
    const { rows } = await db.query(
      `UPDATE reviews SET ${REVIEW_COLUMNS.map((c, i) => `${c} = $${i + 1}`).join(', ')}
       WHERE id = $${REVIEW_COLUMNS.length + 1} RETURNING *`,
      [...REVIEW_COLUMNS.map((c) => r[c]), parseId(req.params.id)],
    );
    if (!rows[0]) throw new HttpError(404, 'Osvrt nije pronađen');
    res.json(withItems(rows[0]));
  });

  api.delete('/reviews/:id', async (req, res) => {
    const { rowCount } = await db.query('DELETE FROM reviews WHERE id = $1', [parseId(req.params.id)]);
    if (!rowCount) throw new HttpError(404, 'Osvrt nije pronađen');
    res.status(204).end();
  });

  // --- Obveze ---
  api.get('/obligations', async (_req, res) => {
    const { rows } = await db.query(
      `SELECT o.*, c.name AS course_name, c.color
       FROM obligations o JOIN courses c ON c.id = o.course_id
       ORDER BY o.due_date, o.id`,
    );
    res.json(rows);
  });

  const assertCourseExists = async (courseId) => {
    const { rows } = await db.query('SELECT id FROM courses WHERE id = $1', [courseId]);
    if (!rows[0]) fail('Kolegij ne postoji');
  };

  api.post('/obligations', async (req, res) => {
    const o = parseObligation(req.body);
    await assertCourseExists(o.course_id);
    const { rows } = await db.query(
      `INSERT INTO obligations (course_id, title, type, due_date, effort_hours, priority, material)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [o.course_id, o.title, o.type, o.due_date, o.effort_hours, o.priority, o.material],
    );
    const plan = await planner.replan();
    res.status(201).json({ obligation: rows[0], warnings: plan.warnings });
  });

  api.put('/obligations/:id', async (req, res) => {
    const o = parseObligation(req.body);
    await assertCourseExists(o.course_id);
    const { rows } = await db.query(
      `UPDATE obligations SET course_id = $1, title = $2, type = $3, due_date = $4,
         effort_hours = $5, priority = $6, material = $7
       WHERE id = $8 RETURNING *`,
      [o.course_id, o.title, o.type, o.due_date, o.effort_hours, o.priority, o.material, parseId(req.params.id)],
    );
    if (!rows[0]) throw new HttpError(404, 'Obveza nije pronađena');
    const plan = await planner.replan();
    res.json({ obligation: rows[0], warnings: plan.warnings });
  });

  api.delete('/obligations/:id', async (req, res) => {
    const id = parseId(req.params.id);
    await db.query('DELETE FROM study_sessions WHERE obligation_id = $1', [id]);
    const { rowCount } = await db.query('DELETE FROM obligations WHERE id = $1', [id]);
    if (!rowCount) throw new HttpError(404, 'Obveza nije pronađena');
    await planner.replan();
    res.status(204).end();
  });

  // --- Profil učenja ---
  api.get('/profile', async (_req, res) => {
    const profile = await getProfile(db);
    res.json({ saved: Boolean(profile), profile: profile ?? EMPTY_PROFILE });
  });

  api.put('/profile', async (req, res) => {
    const profile = parseProfile(req.body);
    await saveProfile(db, profile);
    const plan = await planner.replan();
    res.json({ saved: true, profile, warnings: plan.warnings });
  });

  // --- Tjedni prozori: slobodno (/availability) i zauzeto (/busy) rade na isti način ---
  for (const [path, table] of [
    ['/availability', 'availability_windows'],
    ['/busy', 'busy_windows'],
  ]) {
    api.get(path, async (_req, res) => {
      res.json(await planner.getWindows(table));
    });

    api.put(path, async (req, res) => {
      const windows = parseWindows(req.body);
      await db.query(`DELETE FROM ${table}`);
      for (const w of windows) {
        await db.query(`INSERT INTO ${table} (weekday, start_time, end_time) VALUES ($1, $2, $3)`, [
          w.weekday,
          w.start_time,
          w.end_time,
        ]);
      }
      const plan = await planner.replan();
      res.json({ windows: await planner.getWindows(table), warnings: plan.warnings });
    });
  }

  // --- Nedostupnost: konkretni zauzeti blokovi ---
  api.get('/unavailability', async (req, res) => {
    const { from, to } = req.query;
    if (!isISODate(from) || !isISODate(to)) fail('Parametri from i to moraju biti datumi (YYYY-MM-DD)');
    const { rows } = await db.query(
      'SELECT * FROM unavailability WHERE end_at > $1 AND start_at < $2 ORDER BY start_at',
      [`${from}T00:00`, `${addDays(to, 1)}T00:00`],
    );
    res.json(rows);
  });

  api.post('/unavailability', async (req, res) => {
    const blocks = parseUnavailability(req.body);
    for (const b of blocks) {
      await db.query('INSERT INTO unavailability (start_at, end_at, category, note) VALUES ($1, $2, $3, $4)', [
        b.start_at,
        b.end_at,
        b.category,
        b.note,
      ]);
    }
    const plan = await planner.replan();
    res.status(201).json({ created: blocks.length, warnings: plan.warnings });
  });

  api.put('/unavailability/:id', async (req, res) => {
    const [b] = parseUnavailability({ ...req.body, repeat: undefined });
    const { rows } = await db.query(
      'UPDATE unavailability SET start_at = $1, end_at = $2, category = $3, note = $4 WHERE id = $5 RETURNING *',
      [b.start_at, b.end_at, b.category, b.note, parseId(req.params.id)],
    );
    if (!rows[0]) throw new HttpError(404, 'Zauzeće nije pronađeno');
    const plan = await planner.replan();
    res.json({ block: rows[0], warnings: plan.warnings });
  });

  api.delete('/unavailability/:id', async (req, res) => {
    const { rowCount } = await db.query('DELETE FROM unavailability WHERE id = $1', [parseId(req.params.id)]);
    if (!rowCount) throw new HttpError(404, 'Zauzeće nije pronađeno');
    await planner.replan();
    res.status(204).end();
  });

  // --- Plan učenja ---
  const SESSION_SELECT = `
    SELECT s.id, s.date, s.start_at, s.end_at, s.hours, s.status, s.obligation_id,
           o.title, o.type, o.due_date, c.name AS course_name, c.color
    FROM study_sessions s
    JOIN obligations o ON o.id = s.obligation_id
    JOIN courses c ON c.id = o.course_id`;
  const withNumbers = (rows) => rows.map((r) => ({ ...r, hours: Number(r.hours) }));

  api.get('/sessions', async (req, res) => {
    const { from, to } = req.query;
    if (!isISODate(from) || !isISODate(to)) fail('Parametri from i to moraju biti datumi (YYYY-MM-DD)');
    await planner.ensureFresh();
    const { rows } = await db.query(`${SESSION_SELECT} WHERE s.date >= $1 AND s.date <= $2 ORDER BY s.start_at, s.id`, [
      from,
      to,
    ]);
    res.json(withNumbers(rows));
  });

  api.patch('/sessions/:id', async (req, res) => {
    const { status } = req.body ?? {};
    if (!SESSION_STATUSES.includes(status)) fail('Nepoznat status');
    const id = parseId(req.params.id);
    const { rows: before } = await db.query('SELECT * FROM study_sessions WHERE id = $1', [id]);
    if (!before[0]) throw new HttpError(404, 'Termin nije pronađen');
    if (status !== 'planned' && before[0].date > planner.today()) fail('Budući termin još nije moguće označiti');

    const { rows } = await db.query('UPDATE study_sessions SET status = $1 WHERE id = $2 RETURNING *', [status, id]);

    // "Nisam stigao" (ili poništavanje toga) mijenja koliko je još ostalo – plan se odmah slaže iznova.
    let plan = null;
    if (status === 'missed' || before[0].status === 'missed') plan = await planner.replan();

    const { rows: next } = await db.query(
      `${SESSION_SELECT} WHERE s.obligation_id = $1 AND s.status = 'planned' AND s.start_at >= $2 ORDER BY s.start_at LIMIT 3`,
      [before[0].obligation_id, planner.now()],
    );
    res.json({
      session: rows[0],
      next: withNumbers(next),
      warning: plan?.warnings.find((w) => w.obligation_id === before[0].obligation_id) ?? null,
    });
  });

  // --- Uvoz FER kalendara (.ics) ---
  api.post('/import/ics/preview', async (req, res) => {
    res.json(await importer.preview(req.body ?? {}));
  });

  api.post('/import/ics', async (req, res) => {
    res.json(await importer.run(req.body ?? {}));
  });

  // Pretplata na FER kalendar preko poveznice: osvježava se sama pri otvaranju aplikacije.
  api.get('/import/subscription', async (_req, res) => {
    res.json(await importer.subscription());
  });

  api.delete('/import/subscription', async (_req, res) => {
    await importer.unsubscribe();
    res.status(204).end();
  });

  api.post('/import/sync', async (req, res) => {
    res.json(await importer.sync({ force: req.body?.force === true }));
  });

  // --- Čišćenje podataka ---
  api.post('/cleanup/preview', async (req, res) => {
    res.json(await cleanup.preview(parseCleanup(req.body)));
  });

  api.post('/cleanup', async (req, res) => {
    res.json(await cleanup.run(parseCleanup(req.body)));
  });

  api.get('/cleanup/last', async (_req, res) => {
    res.json({ last: await cleanup.last() });
  });

  api.post('/cleanup/undo', async (_req, res) => {
    const result = await cleanup.undo();
    if (!result) throw new HttpError(404, 'Nema čišćenja koje bi se moglo poništiti');
    res.json(result);
  });

  api.post('/plan/replan', async (_req, res) => {
    res.json(await planner.replan());
  });

  api.get('/progress', async (_req, res) => {
    await planner.ensureFresh();
    const today = planner.today();
    const { rows } = await db.query(
      `SELECT o.*, c.name AS course_name, c.color
       FROM obligations o JOIN courses c ON c.id = o.course_id
       ORDER BY o.due_date, o.id`,
    );
    const totals = await planner.getTotals();

    const items = rows.map((o) => {
      const effort = Number(o.effort_hours);
      const t = totals[o.id] ?? { done: 0, planned: 0, missed: 0 };
      const unscheduled = Math.max(0, Math.round((effort - t.done - t.planned) * 100) / 100);
      const daysLeft = diffDays(today, o.due_date);
      let state = 'na-putu';
      if (t.done >= effort - 1e-6) state = 'spreman';
      else if (daysLeft < 0) state = 'proslo';
      else if (unscheduled > 0) state = 'nedovoljno-vremena';
      return {
        ...o,
        effort_hours: effort,
        done_hours: t.done,
        planned_hours: t.planned,
        missed_hours: t.missed,
        unscheduled_hours: unscheduled,
        readiness: Math.min(100, Math.round((t.done / effort) * 100)),
        days_left: daysLeft,
        state,
      };
    });

    const upcoming = items.filter((i) => i.days_left >= 0);
    const effort = upcoming.reduce((s, i) => s + i.effort_hours, 0);
    const done = upcoming.reduce((s, i) => s + Math.min(i.done_hours, i.effort_hours), 0);
    res.json({
      today,
      items,
      summary: {
        effort_hours: effort,
        done_hours: done,
        readiness: effort ? Math.round((done / effort) * 100) : 0,
        at_risk: upcoming.filter((i) => i.state === 'nedovoljno-vremena').length,
      },
    });
  });

  app.use('/api', api);

  // U produkciji poslužujemo izgrađeni frontend.
  const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile('index.html', { root: dist }));
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err instanceof ImportError) return res.status(400).json({ error: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Datoteka je prevelika' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Neispravan JSON' });
    console.error(err);
    res.status(500).json({ error: 'Greška na poslužitelju' });
  });

  return app;
}
