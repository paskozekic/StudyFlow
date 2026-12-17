// Profil učenja: tko je student i kako mu slagati raspored. Sprema se kao JSON u `settings`.
// Prazna vrijednost (null ili 0) znači "bez ograničenja", pa prazan profil ne mijenja planer.

import { getJson, setSetting } from './settings.js';

export const FOCUS_TIMES = ['any', 'morning', 'afternoon', 'evening'];
export const PACES = ['even', 'early'];
export const BLOCK_MINUTES = [30, 60, 90, 120];

export const EMPTY_PROFILE = {
  name: '',
  study_year: null,
  study_program: '',
  focus_time: 'any',
  weekday_limit: null,
  weekend_limit: null,
  block_minutes: null,
  break_minutes: 0,
  long_break_every: null,
  long_break_minutes: 0,
  max_courses_per_day: null,
  pace: 'even',
  review_days: 0,
  rest_days: 0,
  types: {},
};

/** Spremljeni profil ili null ako ga student još nije ispunio. */
export async function getProfile(db) {
  const saved = await getJson(db, 'profile');
  return saved ? { ...EMPTY_PROFILE, ...saved } : null;
}

export const saveProfile = (db, profile) => setSetting(db, 'profile', JSON.stringify(profile));
