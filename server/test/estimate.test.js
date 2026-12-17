import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogCourse, estimateHours, selfStudyHours } from '../src/estimate.js';

// 5 ECTS × 27,5 h = 137,5 h, od toga 51 h nastave
const course = { ects: 5, contact: 51 };

test('samostalni rad je ECTS sati bez nastave', () => {
  assert.equal(selfStudyHours(course), 87);
  assert.equal(selfStudyHours({ ects: 2, contact: 90 }), 0);
  assert.equal(selfStudyHours(null), null);
});

test('bez osvrta procjena je udio samostalnog rada za vrstu obveze', () => {
  assert.deepEqual(estimateHours({ course, type: 'ispit' }), { hours: 35, ects_hours: 35, review_count: 0 });
  assert.equal(estimateHours({ course, type: 'kolokvij' }).hours, 22);
  // vrsta bez udjela i bez osvrta nema procjenu
  assert.equal(estimateHours({ course, type: 'zadaca' }), null);
});

test('osvrti pomiču procjenu, svaki vrijedi kao ECTS procjena', () => {
  const reviews = [
    { topic: 'ispit', hours: 15 },
    { topic: 'ispit', hours: 10 },
    { topic: 'kolokvij', hours: 50 }, // druga tema ne utječe na ispit
  ];
  // (35 + 15 + 10) / 3 = 20
  assert.deepEqual(estimateHours({ course, type: 'ispit', reviews }), { hours: 20, ects_hours: 35, review_count: 2 });
});

test('bez ECTS-a vrijede samo osvrti; zadaće i labosi uzimaju i sate po komadu', () => {
  const reviews = [{ topic: 'opcenito', homework_hours: 3, lab_hours: 2 }, { topic: 'zadaca', hours: 5 }];
  assert.deepEqual(estimateHours({ course: null, type: 'zadaca', reviews }), { hours: 4, ects_hours: null, review_count: 2 });
  assert.equal(estimateHours({ course: null, type: 'laboratorij', reviews }).hours, 2);
  assert.equal(estimateHours({ course: null, type: 'ispit', reviews }), null);
});

test('FER predmeti iz popisa imaju ECTS i sate nastave', () => {
  const opj = catalogCourse('obrada prirodnog jezika');
  assert.equal(opj.ects, 5);
  assert.equal(opj.contact, 51);
  assert.equal(catalogCourse('Nepostojeći predmet'), null);
});
