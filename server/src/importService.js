import { classifyFerEvent, parseIcs } from './ics.js';
import { createEstimateService } from './estimate.js';
import { getProfile } from './profile.js';
import { getJson, getSetting as readSetting, setSetting as writeSetting } from './settings.js';

export const COURSE_COLORS = ['#2E75B6', '#ED7D31', '#70AD47', '#7B4FB8', '#C0392B', '#1F4E79', '#D4A017', '#16A085'];
const MAX_ICS_BYTES = 5_000_000;
const FETCH_TIMEOUT_MS = 15_000;
/** Automatsko osvježavanje najviše jednom u ovom razdoblju (otvaranje aplikacije). */
const SYNC_EVERY_MS = 60 * 60 * 1000;

export class ImportError extends Error {}

/** Dohvaća kalendar s poveznice (zadano preko fetch, u testovima se zamjenjuje). */
async function fetchFromWeb(url) {
  const res = await fetch(url, {
    headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1' },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new ImportError(`FER poslužitelj je vratio grešku ${res.status}. Provjeri poveznicu.`);
  return res.text();
}

/** Provjerava poveznicu i vraća je u obliku za dohvat (webcal:// → https://). */
export function normalizeCalendarUrl(value) {
  if (typeof value !== 'string' || !value.trim()) throw new ImportError('Zalijepi poveznicu na kalendar');
  const raw = value.trim().replace(/^webcals?:\/\//i, 'https://');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new ImportError('Poveznica nije ispravna (mora počinjati s https://)');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new ImportError('Poveznica mora počinjati s https://');
  return url.toString();
}

export function createImportService(db, planner, { fetchText = fetchFromWeb } = {}) {
  // --- postavke (poveznica, zadnje osvježavanje, preskočeni ispiti) ---
  const getSetting = (key) => readSetting(db, key);
  const setSetting = (key, value) => writeSetting(db, key, value);
  const getSkipped = async () => new Set(await getJson(db, 'ics_skipped', []));

  /** Predloženi sati za ispit: iz profila učenja, inače prema nazivu ispita. */
  const estimator = createEstimateService(db);

  /** Sati iz profila za tu vrstu, inače procjena po ECTS-u i osvrtima, inače zadana vrijednost. */
  async function suggestedHours() {
    const profile = await getProfile(db);
    const estimate = await estimator.forName();
    return (e) =>
      profile?.types?.[e.exam.type]?.hours ?? estimate(e.course, e.exam.type)?.hours ?? e.exam.suggested_hours;
  }

  async function download(url) {
    let text;
    try {
      text = await fetchText(url);
    } catch (e) {
      if (e instanceof ImportError) throw e;
      throw new ImportError('Kalendar se ne može dohvatiti s te poveznice. Provjeri vezu i poveznicu.');
    }
    if (typeof text !== 'string' || !text.includes('BEGIN:VCALENDAR')) {
      throw new ImportError(
        'Poveznica ne vraća kalendar nego web stranicu – vjerojatno traži prijavu. Potrebna je poveznica za pretplatu (iCal).',
      );
    }
    return text;
  }

  /** Tekst kalendara iz zalijepljene datoteke ({ ics }) ili s poveznice ({ url }). */
  async function readSource(body) {
    const text = body.url !== undefined ? await download(normalizeCalendarUrl(body.url)) : body.ics;
    if (typeof text !== 'string' || !text.trim()) throw new ImportError('Odaberi .ics datoteku ili zalijepi poveznicu');
    if (text.length > MAX_ICS_BYTES) throw new ImportError('Kalendar je prevelik');
    return text;
  }

  /** Budući termini iz kalendara, razvrstani. */
  function analyse(text) {
    let events;
    try {
      events = parseIcs(text);
    } catch (e) {
      throw new ImportError(e.message);
    }
    const now = planner.now();
    const today = planner.today();
    return events
      .filter((e) => e.end_at > now)
      .map((e) => ({ ...e, ...classifyFerEvent(e.summary), isFutureExam: e.start_at.slice(0, 10) > today }));
  }

  const futureExams = (events) => events.filter((e) => e.exam && e.isFutureExam);

  async function existingByUid() {
    const { rows } = await db.query(
      'SELECT id, source_uid, effort_hours, title, due_date FROM obligations WHERE source_uid IS NOT NULL',
    );
    return new Map(rows.map((r) => [r.source_uid, r]));
  }

  /**
   * Sprema kalendar: svi budući termini postaju zauzeto vrijeme (prethodni uvoz se zamjenjuje),
   * a ispiti iz `chosen` (uid → sati učenja) obveze s rokom na dan ispita.
   */
  async function apply(events, chosen) {
    await db.query('DELETE FROM unavailability WHERE source_uid IS NOT NULL AND end_at > $1', [planner.now()]);
    for (const e of events) {
      await db.query(
        'INSERT INTO unavailability (start_at, end_at, category, note, source_uid) VALUES ($1, $2, $3, $4, $5)',
        [e.start_at, e.end_at, e.category, [e.course, e.label].filter(Boolean).join(' – ') || e.summary, e.uid],
      );
    }

    const { rows: courseRows } = await db.query('SELECT id, name FROM courses');
    const courseIds = new Map(courseRows.map((c) => [c.name.toLocaleLowerCase('hr'), c.id]));
    const courseFor = async (name) => {
      const key = name.toLocaleLowerCase('hr');
      if (!courseIds.has(key)) {
        const color = COURSE_COLORS[courseIds.size % COURSE_COLORS.length];
        const { rows } = await db.query('INSERT INTO courses (name, color) VALUES ($1, $2) RETURNING id', [name, color]);
        courseIds.set(key, rows[0].id);
      }
      return courseIds.get(key);
    };

    const existing = await existingByUid();
    const added = [];
    let updated = 0;
    for (const e of futureExams(events).filter((x) => chosen.has(x.uid))) {
      const due = e.start_at.slice(0, 10);
      const known = existing.get(e.uid);
      if (known) {
        await db.query('UPDATE obligations SET due_date = $1, effort_hours = $2 WHERE id = $3', [
          due,
          chosen.get(e.uid),
          known.id,
        ]);
        updated += 1;
      } else {
        await db.query(
          `INSERT INTO obligations (course_id, title, type, due_date, effort_hours, priority, material, source_uid)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [await courseFor(e.course), e.label, e.exam.type, due, chosen.get(e.uid), e.exam.priority, e.location || null, e.uid],
        );
        added.push(`${e.course}: ${e.label}`);
      }
    }

    const plan = await planner.replan();
    return { blocks: events.length, created: added.length, added, updated, warnings: plan.warnings };
  }

  /** Stanje pretplate za prikaz u aplikaciji. */
  async function subscription() {
    return {
      url: await getSetting('ics_url'),
      synced_at: await getSetting('ics_synced_at'),
      error: await getSetting('ics_error'),
    };
  }

  return {
    subscription,

    /** Što bi uvoz napravio, bez spremanja. */
    async preview(body) {
      const events = analyse(await readSource(body));
      const existing = await existingByUid();
      const skipped = await getSkipped();
      const suggest = await suggestedHours();

      const counts = {};
      for (const e of events) counts[e.category] = (counts[e.category] ?? 0) + 1;

      const exams = futureExams(events)
        .sort((a, b) => a.start_at.localeCompare(b.start_at))
        .map((e) => {
          const known = existing.get(e.uid);
          return {
            uid: e.uid,
            course: e.course,
            title: e.label,
            type: e.exam.type,
            priority: e.exam.priority,
            start_at: e.start_at,
            location: e.location,
            effort_hours: known ? Number(known.effort_hours) : suggest(e),
            imported: Boolean(known),
            skipped: !known && skipped.has(e.uid),
          };
        });

      const courses = [...new Set(events.map((e) => e.course).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'hr'));
      return {
        events: events.length,
        counts,
        courses,
        exams,
        first: events.reduce((min, e) => (!min || e.start_at < min ? e.start_at : min), null),
        last: events.reduce((max, e) => (!max || e.end_at > max ? e.end_at : max), null),
      };
    },

    /**
     * Ručni uvoz iz datoteke ili poveznice. Ispiti koje student nije označio pamte se kao
     * preskočeni, pa ih automatsko osvježavanje ne dodaje. S poveznicom se pretplata sprema.
     */
    async run(body) {
      const events = analyse(await readSource(body));
      const chosen = new Map(
        (Array.isArray(body.exams) ? body.exams : [])
          .filter((x) => x && typeof x.uid === 'string' && Number(x.effort_hours) > 0 && Number(x.effort_hours) <= 500)
          .map((x) => [x.uid, Number(x.effort_hours)]),
      );

      const skipped = await getSkipped();
      for (const e of futureExams(events)) {
        if (chosen.has(e.uid)) skipped.delete(e.uid);
        else skipped.add(e.uid);
      }
      await setSetting('ics_skipped', JSON.stringify([...skipped]));

      const result = await apply(events, chosen);
      if (body.url !== undefined) {
        await setSetting('ics_url', normalizeCalendarUrl(body.url));
        await setSetting('ics_synced_at', planner.now());
        await setSetting('ics_error', null);
      }
      return result;
    },

    /**
     * Osvježava raspored sa spremljene poveznice. Bez `force` preskače ako je osvježen
     * u zadnjih sat vremena. Novi ispiti dobivaju predložene sate, osim preskočenih.
     */
    async sync({ force = false } = {}) {
      const url = await getSetting('ics_url');
      if (!url) return { status: 'none' };
      const last = await getSetting('ics_synced_at');
      // oba su lokalna 'YYYY-MM-DDTHH:MM', pa ih Date čita u istoj zoni
      if (!force && last && new Date(planner.now()) - new Date(last) < SYNC_EVERY_MS) {
        return { status: 'fresh', synced_at: last };
      }

      let events;
      try {
        events = analyse(await download(url));
      } catch (e) {
        await setSetting('ics_error', e.message);
        throw e;
      }

      const existing = await existingByUid();
      const skipped = await getSkipped();
      const chosen = new Map();
      const suggest = await suggestedHours();
      for (const e of futureExams(events)) {
        const known = existing.get(e.uid);
        if (known) chosen.set(e.uid, Number(known.effort_hours));
        else if (!skipped.has(e.uid)) chosen.set(e.uid, suggest(e));
      }

      const result = await apply(events, chosen);
      await setSetting('ics_synced_at', planner.now());
      await setSetting('ics_error', null);
      return { status: 'synced', synced_at: planner.now(), ...result };
    },

    /** Prekida pretplatu; uvezeni termini ostaju. */
    async unsubscribe() {
      await setSetting('ics_url', null);
      await setSetting('ics_synced_at', null);
      await setSetting('ics_error', null);
    },
  };
}
