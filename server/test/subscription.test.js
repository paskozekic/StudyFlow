import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createTestDb } from '../testing/testDb.js';

// Pretplata na FER kalendar preko poveznice; "web" je ovdje lažni dohvat.
const event = (uid, start, end, summary) => [
  'BEGIN:VEVENT',
  `DTSTART;TZID=Europe/Zagreb:${start}`,
  `DTEND;TZID=Europe/Zagreb:${end}`,
  `SUMMARY:${summary}`,
  `UID:${uid}`,
  'END:VEVENT',
];
const calendar = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flat(), 'END:VCALENDAR'].join('\r\n');

const LECTURE = event('lec1', '20261124T120000', '20261124T140000', 'Obrada prirodnog jezika - 7. predavanje (P01) [D-346]');
const MIDTERM = event('mid1', '20261202T083000', '20261202T110000', 'Računalna forenzika - Međuispit [A-101]');
const FINAL = event('fin1', '20261210T103000', '20261210T123000', 'Paralelno programiranje - Završni ispit: Pismeni [A-111]');
const MOVED_MIDTERM = event('mid1', '20261203T083000', '20261203T110000', 'Računalna forenzika - Međuispit [A-101]');

let server;
let db;
let baseUrl;
let now = '2026-11-19T08:00';
let served = calendar(LECTURE, MIDTERM);
const requested = [];

const call = async (method, path, body) => {
  const res = await fetch(baseUrl + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};

before(async () => {
  db = await createTestDb();
  const fetchText = async (url) => {
    requested.push(url);
    return served;
  };
  server = createApp(db, { now: () => now, fetchText }).listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://localhost:${server.address().port}/api`;
});
after(async () => {
  server.close();
  await db.close();
});

test('bez poveznice osvježavanje ne radi ništa', async () => {
  assert.deepEqual((await call('POST', '/import/sync')).body, { status: 'none' });
  assert.equal((await call('GET', '/import/subscription')).body.url, null);
});

test('uvoz s poveznice sprema pretplatu (webcal → https)', async () => {
  const url = 'webcal://www.fer.unizg.hr/_download/calevent/mycal.ics?user=x&auth=tajna';
  const preview = await call('POST', '/import/ics/preview', { url });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.events, 2);
  assert.equal(requested.at(-1), 'https://www.fer.unizg.hr/_download/calevent/mycal.ics?user=x&auth=tajna');

  const result = await call('POST', '/import/ics', { url, exams: [{ uid: 'mid1', effort_hours: 10 }] });
  assert.equal(result.status, 200);
  assert.equal(result.body.created, 1);

  const sub = (await call('GET', '/import/subscription')).body;
  assert.equal(sub.url, 'https://www.fer.unizg.hr/_download/calevent/mycal.ics?user=x&auth=tajna');
  assert.equal(sub.synced_at, '2026-11-19T08:00');
});

test('osvježava se najviše jednom na sat, osim kad se traži', async () => {
  now = '2026-11-19T08:30';
  const before = requested.length;
  assert.equal((await call('POST', '/import/sync')).body.status, 'fresh');
  assert.equal(requested.length, before);

  const forced = await call('POST', '/import/sync', { force: true });
  assert.equal(forced.body.status, 'synced');
  assert.equal(requested.length, before + 1);
});

test('osvježavanje prati promjene: pomaknut ispit, novi ispit, preskočeni ispit', async () => {
  // u ručnom uvozu završni nije postojao; sad se pojavio, a međuispit je pomaknut
  now = '2026-11-20T09:00';
  served = calendar(LECTURE, MOVED_MIDTERM, FINAL);
  const synced = await call('POST', '/import/sync');
  assert.equal(synced.body.status, 'synced');
  assert.deepEqual(synced.body.added, ['Paralelno programiranje: Završni ispit: Pismeni']);
  assert.equal(synced.body.updated, 1);

  const obligations = (await call('GET', '/obligations')).body;
  assert.deepEqual(
    obligations.map((o) => [o.course_name, o.due_date, Number(o.effort_hours)]),
    [
      ['Računalna forenzika', '2026-12-03', 10], // zadržava sate koje je student postavio
      ['Paralelno programiranje', '2026-12-10', 31], // procjena po ECTS-u: (5 × 27,5 − 60 h nastave) × 40 %
    ],
  );
  assert.equal((await call('GET', '/unavailability?from=2026-11-01&to=2026-12-31')).body.length, 3);
});

test('ispit koji student odznači u ručnom uvozu ne vraća se osvježavanjem', async () => {
  const fin = (await call('GET', '/obligations')).body.find((o) => o.title.startsWith('Završni'));
  await call('DELETE', `/obligations/${fin.id}`);
  await call('POST', '/import/ics', { url: 'https://example.org/cal.ics', exams: [{ uid: 'mid1', effort_hours: 10 }] });

  now = '2026-11-21T10:00';
  const synced = await call('POST', '/import/sync');
  assert.deepEqual(synced.body.added, []);
  assert.equal((await call('GET', '/obligations')).body.length, 1);
});

test('izbrisani uvezeni ispit vraća se osvježavanjem dok je poveznica spojena', async () => {
  const mid = (await call('GET', '/obligations')).body.find((o) => o.title === 'Međuispit');
  assert.equal((await call('DELETE', `/obligations/${mid.id}`)).status, 204);
  now = '2026-11-22T10:00';
  const synced = await call('POST', '/import/sync');
  assert.equal(synced.body.status, 'synced');
  assert.deepEqual(synced.body.added, ['Računalna forenzika: Međuispit']);
  assert.equal((await call('GET', '/obligations')).body.length, 1);
});

test('poveznica koja vraća web stranicu (prijava) daje jasnu grešku', async () => {
  served = '<!doctype html><title>Prijava</title>';
  const res = await call('POST', '/import/sync', { force: true });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /prijavu/);
  assert.match((await call('GET', '/import/subscription')).body.error, /prijavu/);

  assert.equal((await call('POST', '/import/ics/preview', { url: 'ftp://nesto' })).status, 400);
  assert.equal((await call('POST', '/import/ics/preview', { url: 'nije poveznica' })).status, 400);
});

test('prekid pretplate', async () => {
  assert.equal((await call('DELETE', '/import/subscription')).status, 204);
  assert.deepEqual((await call('GET', '/import/subscription')).body, { url: null, synced_at: null, error: null });
  assert.equal((await call('POST', '/import/sync')).body.status, 'none');
});
