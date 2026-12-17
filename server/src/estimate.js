// Procjena sati pripreme za obvezu: polazi od ECTS bodova predmeta, a osvrti je pomiču prema
// stvarnom iskustvu. Čista funkcija + mali servis koji čita osvrte iz baze.

import { FER_COURSES } from './ferCourses.js';

/** Jedan ECTS bod je 25–30 sati ukupnog rada studenta; uzima se sredina. */
export const HOURS_PER_ECTS = 27.5;

/**
 * Koliki dio samostalnog rada predmeta (ECTS sati bez nastave) se predlaže za obvezu te vrste.
 * Ostatak pripada zadaćama, labosima i radu tijekom semestra.
 */
export const TYPE_SHARE = { ispit: 0.4, kolokvij: 0.25, projekt: 0.3, seminar: 0.15 };

/** Osvrti po vrsti obveze: sati za tu temu i, za zadaće i labose, sati po komadu. */
const REVIEW_SOURCES = {
  zadaca: (r) => [r.topic === 'zadaca' ? r.hours : null, r.homework_hours],
  laboratorij: (r) => [r.topic === 'laboratorij' ? r.hours : null, r.lab_hours],
};
const reviewValues = (r, type) =>
  (REVIEW_SOURCES[type]?.(r) ?? [r.topic === type ? r.hours : null]).filter((v) => v !== null && v !== undefined).map(Number);

const roundHalf = (n) => Math.round(n * 2) / 2;
const keyOf = (name) => String(name ?? '').trim().toLocaleLowerCase('hr');

const CATALOG = new Map(
  FER_COURSES.map(([slug, name, ects, lectures, auditory, labs]) => [
    keyOf(name),
    { slug, name, ects: ects ?? null, contact: (lectures ?? 0) + (auditory ?? 0) + (labs ?? 0) },
  ]),
);

/** Podaci o FER predmetu iz popisa ili null (vlastiti kolegij koji nije u popisu). */
export const catalogCourse = (name) => CATALOG.get(keyOf(name)) ?? null;

/** Sati samostalnog rada u semestru: ECTS sati umanjeni za nastavu. */
export function selfStudyHours(course) {
  if (!course?.ects) return null;
  return Math.max(0, Math.round(course.ects * HOURS_PER_ECTS - course.contact));
}

/**
 * Procjena za vrstu obveze. Svaki osvrt vrijedi koliko i procjena po ECTS-u, pa s više osvrta
 * procjena sve više prati njih: (ECTS + zbroj osvrta) / (1 + broj osvrta).
 * Vraća null kad nema ni ECTS procjene ni osvrta.
 */
export function estimateHours({ course, type, reviews = [] }) {
  const self = selfStudyHours(course);
  const ects = self !== null && TYPE_SHARE[type] ? Math.max(0.5, roundHalf(self * TYPE_SHARE[type])) : null;
  const values = reviews.flatMap((r) => reviewValues(r, type));
  if (ects === null && !values.length) return null;
  const sum = values.reduce((a, b) => a + b, 0);
  const hours = ects === null ? sum / values.length : (ects + sum) / (1 + values.length);
  return { hours: Math.max(0.5, roundHalf(hours)), ects_hours: ects, review_count: values.length };
}

export function createEstimateService(db) {
  async function reviewsByCourse() {
    const { rows } = await db.query(
      `SELECT r.topic, r.hours, r.homework_hours, r.lab_hours, c.name AS course_name
       FROM reviews r JOIN courses c ON c.id = r.course_id`,
    );
    const map = new Map();
    for (const r of rows) map.set(keyOf(r.course_name), [...(map.get(keyOf(r.course_name)) ?? []), r]);
    return map;
  }

  return {
    /** Funkcija (naziv kolegija, vrsta) → procjena ili null, s osvrtima učitanima jednom. */
    async forName() {
      const reviews = await reviewsByCourse();
      return (name, type) => estimateHours({ course: catalogCourse(name), type, reviews: reviews.get(keyOf(name)) ?? [] });
    },

    /** Za svaki kolegij: ECTS, nastava, samostalni rad i procjena po vrsti obveze. */
    async forCourses() {
      const reviews = await reviewsByCourse();
      const { rows } = await db.query('SELECT id, name FROM courses ORDER BY name');
      return rows.map((c) => {
        const course = catalogCourse(c.name);
        const own = reviews.get(keyOf(c.name)) ?? [];
        const types = {};
        for (const type of [...Object.keys(TYPE_SHARE), ...Object.keys(REVIEW_SOURCES)]) {
          const estimate = estimateHours({ course, type, reviews: own });
          if (estimate) types[type] = estimate;
        }
        return {
          course_id: c.id,
          ects: course?.ects ?? null,
          contact_hours: course?.contact ?? null,
          self_study_hours: selfStudyHours(course),
          types,
        };
      });
    },
  };
}
