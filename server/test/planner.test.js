import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../src/planner.js';
import { addDays } from '../src/dates.js';

const H = (h) => h * 60;
/** Isti slobodni intervali svaki dan od `from` kroz `n` dana. */
function everyDay(from, n, intervals) {
  const free = {};
  for (let i = 0; i < n; i++) free[addDays(from, i)] = intervals.map(([s, e]) => [H(s), H(e)]);
  return free;
}
const sum = (sessions, id) =>
  sessions.filter((s) => id === undefined || s.obligation_id === id).reduce((a, s) => a + s.hours, 0);

test('raspoređuje sve sate prije roka, ravnomjerno i unutar slobodnog vremena', () => {
  const { sessions, warnings } = buildPlan({
    obligations: [{ id: 1, due_date: '2026-11-11', effort_hours: 10, priority: 2 }],
    free: everyDay('2026-11-01', 10, [[17, 21]]),
    today: '2026-11-01',
  });
  assert.equal(sum(sessions), 10);
  assert.deepEqual(warnings, []);
  assert.ok(sessions.every((s) => s.date < '2026-11-11'));
  assert.ok(sessions.every((s) => s.hours <= 1.5), 'nema natrpavanja na početku');
  assert.ok(sessions.every((s) => s.start_at.slice(11) >= '17:00' && s.end_at.slice(11) <= '21:00'));
  assert.equal(sessions[0].start_at, '2026-11-01T17:00');
});

test('termini ne izlaze iz slobodnih intervala ni kad ih je više u danu', () => {
  const { sessions } = buildPlan({
    obligations: [{ id: 1, due_date: '2026-11-02', effort_hours: 3, priority: 2 }],
    free: { '2026-11-01': [[H(9), H(10)], [H(14), H(16)]] },
    today: '2026-11-01',
  });
  assert.deepEqual(
    sessions.map((s) => [s.start_at.slice(11), s.end_at.slice(11)]),
    [['09:00', '10:00'], ['14:00', '16:00']],
  );
});

test('izmjenjuje predmete u blokovima od najviše 2 sata', () => {
  const { sessions } = buildPlan({
    obligations: [
      { id: 1, due_date: '2026-11-02', effort_hours: 3, priority: 3 },
      { id: 2, due_date: '2026-11-02', effort_hours: 2, priority: 1 },
    ],
    free: { '2026-11-01': [[H(9), H(14)]] },
    today: '2026-11-01',
  });
  assert.deepEqual(
    sessions.map((s) => [s.obligation_id, s.start_at.slice(11), s.end_at.slice(11)]),
    [
      [1, '09:00', '11:00'],
      [2, '11:00', '13:00'],
      [1, '13:00', '14:00'],
    ],
  );
});

test('upozorava kad nema dovoljno vremena', () => {
  const { sessions, warnings } = buildPlan({
    obligations: [{ id: 1, due_date: '2026-11-03', effort_hours: 10, priority: 2 }],
    free: everyDay('2026-11-01', 2, [[18, 20]]),
    today: '2026-11-01',
  });
  assert.equal(sum(sessions), 4);
  assert.deepEqual(warnings, [{ obligation_id: 1, unscheduled_hours: 6 }]);
});

test('uzima u obzir već pokrivene sate', () => {
  const { sessions } = buildPlan({
    obligations: [{ id: 1, due_date: '2026-11-03', effort_hours: 5, priority: 2 }],
    free: { '2026-11-01': [], '2026-11-02': [[H(17), H(20)]] },
    completedHours: { 1: 2 },
    today: '2026-11-01',
  });
  assert.deepEqual(sessions, [
    { obligation_id: 1, date: '2026-11-02', start_at: '2026-11-02T17:00', end_at: '2026-11-02T20:00', hours: 3 },
  ]);
});

test('preskače obveze kojima je rok prošao', () => {
  const { sessions } = buildPlan({
    obligations: [{ id: 1, due_date: '2026-10-30', effort_hours: 5, priority: 2 }],
    free: everyDay('2026-11-01', 3, [[17, 20]]),
    today: '2026-11-01',
  });
  assert.deepEqual(sessions, []);
});

const minutes = (s) => Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16));
const fiveExams = [1, 2, 3, 4, 5].map((id) => ({ id, type: 'ispit', due_date: '2027-01-01', effort_hours: 25, priority: 2 }));

test('profil: cijeli blokovi, pauze između njih i najviše N kolegija na dan', () => {
  const { sessions, warnings } = buildPlan({
    obligations: fiveExams,
    free: everyDay('2026-11-01', 61, [[16, 21]]),
    today: '2026-11-01',
    profile: { block_minutes: 60, break_minutes: 15, max_courses_per_day: 2 },
  });
  assert.deepEqual(warnings, []);
  assert.equal(sum(sessions), 125);
  assert.ok(sessions.every((s) => s.hours >= 0.5 && Number.isInteger(s.hours * 2)), 'nema komadića kraćih od pola sata');
  const byDay = Map.groupBy(sessions, (s) => s.date);
  for (const list of byDay.values()) {
    assert.ok(new Set(list.map((s) => s.obligation_id)).size <= 2);
    for (let i = 1; i < list.length; i++) {
      assert.ok(minutes(list[i].start_at) - minutes(list[i - 1].end_at) >= 15, 'pauza između blokova');
    }
  }
});

test('profil: dnevni limit se poštuje, a prelazi samo kad inače ne stane do roka', () => {
  const run = (effort_hours) =>
    buildPlan({
      obligations: [{ id: 1, type: 'ispit', due_date: '2026-11-06', effort_hours, priority: 2 }],
      free: everyDay('2026-11-01', 5, [[9, 17]]),
      today: '2026-11-01',
      profile: { weekday_limit: 2, weekend_limit: 2 },
    });
  const perDay = (plan) => [...Map.groupBy(plan.sessions, (s) => s.date).values()].map((list) => sum(list));

  assert.ok(perDay(run(8)).every((h) => h <= 2));
  const tight = run(15);
  assert.equal(sum(tight.sessions), 15);
  assert.deepEqual(tight.warnings, []);
  assert.ok(perDay(tight).some((h) => h > 2));
});

test('profil: dani odmora ostaju bez učenja, osim kad inače ne stane do roka', () => {
  const run = (due_date, effort_hours) =>
    buildPlan({
      obligations: [{ id: 1, type: 'ispit', due_date, effort_hours, priority: 2 }],
      free: everyDay('2026-11-01', 14, [[9, 13]]),
      today: '2026-11-01', // nedjelja
      profile: { rest_days: 2 },
    });
  const weekend = (plan) => plan.sessions.filter((s) => ['2026-11-01', '2026-11-07', '2026-11-08'].includes(s.date));

  const relaxed = run('2026-11-14', 10);
  assert.equal(sum(relaxed.sessions), 10);
  assert.deepEqual(weekend(relaxed), []);

  // do ponedjeljka stane samo 4 h, pa se ostatak uči u nedjelju
  const tight = run('2026-11-03', 6);
  assert.equal(sum(tight.sessions), 6);
  assert.deepEqual(tight.warnings, []);
  assert.equal(sum(weekend(tight)), 2);
});

test('profil: dani za ponavljanje, početak po vrsti i doba dana', () => {
  const { sessions } = buildPlan({
    obligations: [{ id: 1, type: 'zadaca', due_date: '2026-11-20', effort_hours: 4, priority: 2 }],
    free: everyDay('2026-11-01', 20, [[9, 11], [18, 20]]),
    today: '2026-11-01',
    profile: { review_days: 2, focus_time: 'evening', types: { zadaca: { start_days: 6 } } },
  });
  assert.equal(sum(sessions), 4);
  assert.ok(sessions.every((s) => s.date >= '2026-11-14' && s.date < '2026-11-18'));
  assert.ok(sessions.every((s) => minutes(s.start_at) >= 18 * 60));
});

test('profil: ono što zbog pauza ne stane prijavljuje se kao nedostatak', () => {
  const { sessions, warnings } = buildPlan({
    obligations: [{ id: 1, type: 'ispit', due_date: '2026-11-02', effort_hours: 4, priority: 2 }],
    free: everyDay('2026-11-01', 1, [[17, 21]]),
    today: '2026-11-01',
    profile: { block_minutes: 60, break_minutes: 30 },
  });
  assert.equal(sum(sessions) + warnings[0].unscheduled_hours, 4);
  assert.ok(warnings[0].unscheduled_hours > 0);
});

test('profil: kad zbog pauza nešto ne stane u dan, seli se u drugi dan bez lažnog upozorenja', () => {
  const { sessions, warnings } = buildPlan({
    obligations: fiveExams,
    free: everyDay('2026-11-01', 61, [[17, 20]]),
    today: '2026-11-01',
    profile: { block_minutes: 60, break_minutes: 10, long_break_every: 3, long_break_minutes: 30, max_courses_per_day: 3 },
  });
  assert.deepEqual(warnings, []);
  assert.equal(sum(sessions), 125);
  assert.ok(sessions.every((s) => s.hours >= 0.5));
});

test('profil: višak preko dnevnog limita raspoređuje se ravnomjerno po danima', () => {
  const { sessions } = buildPlan({
    obligations: [{ id: 1, type: 'ispit', due_date: '2026-11-11', effort_hours: 30, priority: 2 }],
    free: everyDay('2026-11-01', 10, [[9, 17]]),
    today: '2026-11-01',
    profile: { weekday_limit: 1, weekend_limit: 1 },
  });
  const perDay = [...Map.groupBy(sessions, (s) => s.date).values()].map((list) => sum(list));
  assert.equal(sum(sessions), 30);
  assert.ok(Math.max(...perDay) <= 3.5);
});
