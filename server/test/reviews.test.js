import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createTestDb } from '../testing/testDb.js';

let server;
let db;
let baseUrl;
let course;

async function call(method, path, body) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

before(async () => {
  db = await createTestDb();
  server = createApp(db, { now: () => '2026-12-17T10:00' }).listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://localhost:${server.address().port}/api`;
  course = (await call('POST', '/courses', { name: 'Baze podataka', color: '#2E75B6' })).body;
});

after(async () => {
  server.close();
  await db.close();
});

test('osvrt se sprema s kolegijem i datumom', async () => {
  const created = await call('POST', '/reviews', {
    course_id: course.id,
    topic: 'laboratorij',
    title: '2. labos',
    hours: 3,
    difficulty: 4,
    preparation: 'da',
    comment: 'Treba unaprijed proći SQL upite.',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.created_at, '2026-12-17T10:00');

  const [review] = (await call('GET', '/reviews')).body;
  assert.equal(review.course_name, 'Baze podataka');
  assert.equal(review.preparation, 'da');
  assert.equal(review.author, null);
});

test('neispravan ili prazan osvrt se odbija', async () => {
  const bad = [
    { course_id: course.id },
    { course_id: course.id, topic: 'nepoznato', hours: 2 },
    { course_id: course.id, hours: -1 },
    { course_id: course.id, difficulty: 6 },
    { course_id: course.id, preparation: 'mozda' },
    { course_id: 9999, hours: 2 },
  ];
  for (const body of bad) assert.equal((await call('POST', '/reviews', body)).status, 400, JSON.stringify(body));
});

test('domaće zadaće, labosi i priprema za predavanja sa satima', async () => {
  const created = await call('POST', '/reviews', {
    course_id: course.id,
    homework_count: 5,
    homework_hours: 3,
    lab_count: 4,
    lab_hours: 1.5,
    lecture_prep: 'malo',
    lecture_hours: 1,
  });
  assert.equal(created.status, 201);
  assert.deepEqual(
    ['homework_count', 'homework_hours', 'lab_count', 'lab_hours', 'lecture_prep', 'lecture_hours'].map((k) => created.body[k]),
    [5, 3, 4, 1.5, 'malo', 1],
  );

  // bez pripreme za predavanja nema ni sati
  const none = await call('POST', '/reviews', { course_id: course.id, lecture_prep: 'ne', lecture_hours: 2 });
  assert.equal(none.body.lecture_hours, null);

  for (const body of [{ homework_count: 2.5 }, { lab_count: 51 }, { lab_hours: -1 }, { lecture_prep: 'jako' }]) {
    assert.equal((await call('POST', '/reviews', { course_id: course.id, ...body })).status, 400, JSON.stringify(body));
  }
  for (const r of [created.body, none.body]) await call('DELETE', `/reviews/${r.id}`);
});

test('zadaće i labosi ocijenjeni pojedinačno određuju broj i prosječne sate', async () => {
  const created = await call('POST', '/reviews', {
    course_id: course.id,
    homework_count: 9, // zanemaruje se jer su zadaće ocijenjene pojedinačno
    lab_count: 2,
    items: [
      { kind: 'homework', title: '1. DZ', hours: 2, difficulty: 2 },
      { kind: 'homework', hours: 5, difficulty: 5 },
      { kind: 'homework', title: 'Bonus' },
    ],
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.homework_count, 3);
  assert.equal(created.body.homework_hours, 3.5);
  assert.equal(created.body.lab_count, 2);
  assert.deepEqual(created.body.items[1], { kind: 'homework', title: null, hours: 5, difficulty: 5 });

  const listed = (await call('GET', '/reviews')).body.find((r) => r.id === created.body.id);
  assert.equal(listed.items.length, 3);

  // samo pojedinačne ocjene su dovoljne za osvrt, a neispravne se odbijaju
  const onlyItems = await call('POST', '/reviews', { course_id: course.id, items: [{ kind: 'lab' }] });
  assert.equal(onlyItems.status, 201);
  for (const items of ['x', [{ kind: 'ispit' }], [{ kind: 'lab', hours: 101 }], [{ kind: 'lab', difficulty: 0 }]]) {
    assert.equal((await call('POST', '/reviews', { course_id: course.id, items })).status, 400, JSON.stringify(items));
  }
  for (const r of [created.body, onlyItems.body]) await call('DELETE', `/reviews/${r.id}`);
});

test('katalog FER predmeta i osvrt na predmet koji još nije kolegij', async () => {
  const catalog = (await call('GET', '/catalog')).body;
  assert.ok(catalog.length > 400);
  assert.ok(catalog.some((c) => c.slug === 'opj' && c.name === 'Obrada prirodnog jezika'));

  // naziv se prepoznaje bez obzira na velika i mala slova, a kolegij se stvara samo jednom
  for (const name of ['obrada prirodnog jezika', 'Obrada prirodnog jezika']) {
    assert.equal((await call('POST', '/reviews', { course_name: name, topic: 'ispit', hours: 20 })).status, 201);
  }
  const courses = (await call('GET', '/courses')).body.filter((c) => c.name === 'Obrada prirodnog jezika');
  assert.equal(courses.length, 1);
  assert.equal((await call('GET', '/reviews')).body.filter((r) => r.course_id === courses[0].id).length, 2);

  // procjena za ispit: ECTS (5 ECTS, 51 h nastave → 35 h) korigiran s dva osvrta od 20 h
  const estimate = (await call('GET', '/estimates')).body.courses.find((c) => c.course_id === courses[0].id);
  assert.equal(estimate.ects, 5);
  assert.deepEqual(estimate.types.ispit, { hours: 25, ects_hours: 35, review_count: 2 });

  // predmet koji nije u katalogu ne stvara kolegij
  assert.equal((await call('POST', '/reviews', { course_name: 'Izmišljeni predmet', hours: 2 })).status, 400);
  await call('DELETE', `/courses/${courses[0].id}`);
});

test('uređivanje, brisanje i brisanje s kolegijem', async () => {
  const [review] = (await call('GET', '/reviews')).body;
  const updated = await call('PUT', `/reviews/${review.id}`, { course_id: course.id, topic: 'kolokvij', hours: 8 });
  assert.equal(updated.body.topic, 'kolokvij');
  assert.equal(updated.body.title, null);

  assert.equal((await call('DELETE', `/reviews/${review.id}`)).status, 204);
  assert.equal((await call('DELETE', `/reviews/${review.id}`)).status, 404);

  await call('POST', '/reviews', { course_id: course.id, comment: 'Zanimljiv kolegij.' });
  await call('DELETE', `/courses/${course.id}`);
  assert.deepEqual((await call('GET', '/reviews')).body, []);
});
