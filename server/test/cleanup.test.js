import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createTestDb } from '../testing/testDb.js';

let server;
let db;
let baseUrl;
let now = '2026-11-02T08:00';

const ICS = [
  'BEGIN:VCALENDAR',
  ...[
    ['p1', 'Baze podataka - 1. predavanje', '20261103T100000', '20261103T120000'],
    ['l1', 'Baze podataka - 1. laboratorijska vježba', '20261104T100000', '20261104T120000'],
    ['i1', 'Baze podataka - Završni ispit', '20261120T090000', '20261120T110000'],
  ].map(
    ([uid, summary, start, end]) =>
      `BEGIN:VEVENT\nUID:${uid}\nDTSTART;TZID=Europe/Zagreb:${start}\nDTEND;TZID=Europe/Zagreb:${end}\nSUMMARY:${summary}\nEND:VEVENT`,
  ),
  'END:VCALENDAR',
].join('\n');

async function call(method, path, body) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

const blocks = async () => (await call('GET', '/unavailability?from=2026-11-01&to=2026-11-30')).body;
const sessions = async () => (await call('GET', '/sessions?from=2026-11-01&to=2026-11-30')).body;
const obligations = async () => (await call('GET', '/obligations')).body;

before(async () => {
  db = await createTestDb();
  server = createApp(db, { now: () => now, fetchText: async () => ICS }).listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://localhost:${server.address().port}/api`;
  await call('POST', '/import/ics', { url: 'https://example.test/cal.ics', exams: [{ uid: 'i1', effort_hours: 10 }] });
});

after(async () => {
  server.close();
  await db.close();
});

test('neispravan izbor se odbija', async () => {
  assert.equal((await call('POST', '/cleanup', { kinds: [], period: 'all' })).status, 400);
  assert.equal((await call('POST', '/cleanup', { kinds: ['courses'], period: 'all' })).status, 400);
  assert.equal((await call('POST', '/cleanup', { kinds: ['study'], period: 'range', from: '2026-11-10' })).status, 400);
});

test('pregled broji, a ne briše', async () => {
  const { body } = await call('POST', '/cleanup/preview', { kinds: ['lectures', 'labs'], period: 'future' });
  assert.equal(body.counts.lectures, 1);
  assert.equal(body.counts.labs, 1);
  assert.equal((await blocks()).length, 3);
});

const labs = async () => (await blocks()).filter((b) => b.category === 'laboratorij').length;

test('osvježavanje vraća obrisani FER termin, a poništavanje ga ne udvostručuje', async () => {
  const done = await call('POST', '/cleanup', { kinds: ['labs'], period: 'future' });
  assert.equal(done.body.total, 1);
  assert.equal(await labs(), 0);
  await call('POST', '/import/sync', { force: true });
  assert.equal(await labs(), 1);

  assert.equal((await call('POST', '/cleanup/undo')).status, 200);
  assert.equal(await labs(), 1);
  assert.equal((await call('POST', '/cleanup/undo')).status, 404);
});

test('budući termini učenja ostaju obrisani, a poništavanje ih vraća', async () => {
  const before = (await sessions()).length;
  assert.ok(before > 0);
  const done = await call('POST', '/cleanup', { kinds: ['study'], period: 'future' });
  assert.equal(done.body.replanned, false);
  assert.equal((await sessions()).length, 0);
  await call('POST', '/cleanup/undo');
  assert.equal((await sessions()).reduce((sum, s) => sum + s.hours, 0), 10);
});

test('brisanje obveza nosi i termine; poništavanje vraća oboje', async () => {
  const [exam] = await obligations();
  await call('POST', '/cleanup', { kinds: ['obligations'], period: 'all' });
  assert.equal((await obligations()).length, 0);
  assert.equal((await sessions()).length, 0);

  await call('POST', '/cleanup/undo');
  assert.deepEqual(
    (await obligations()).map((o) => o.id),
    [exam.id],
  );
  assert.ok((await sessions()).length > 0);
});

test('poništavanje nakon osvježavanja ostavlja samo original, bez duplog ispita', async () => {
  const [exam] = await obligations();
  await call('POST', '/cleanup', { kinds: ['obligations'], period: 'all' });
  await call('POST', '/import/sync', { force: true });
  const [copy] = await obligations();
  assert.notEqual(copy.id, exam.id);

  await call('POST', '/cleanup/undo');
  assert.deepEqual(
    (await obligations()).map((o) => [o.id, Number(o.effort_hours)]),
    [[exam.id, 10]],
  );
  assert.equal((await sessions()).reduce((sum, s) => sum + s.hours, 0), 10);
});

test('prošlost i odabrano razdoblje brišu samo svoje', async () => {
  now = '2026-11-03T13:00';
  const past = await call('POST', '/cleanup/preview', { kinds: ['lectures', 'labs'], period: 'past' });
  assert.deepEqual([past.body.counts.lectures, past.body.counts.labs], [1, 0]);
  const range = await call('POST', '/cleanup/preview', {
    kinds: ['lectures', 'labs', 'other_busy'],
    period: 'range',
    from: '2026-11-04',
    to: '2026-11-04',
  });
  assert.equal(range.body.total, 1);
});
