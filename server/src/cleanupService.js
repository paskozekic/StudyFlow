// Skupno brisanje po vrsti i razdoblju. Prije brisanja sve se sprema, pa se zadnje čišćenje
// može poništiti.

import { getJson, setSetting } from './settings.js';

export const CLEANUP_PERIODS = ['future', 'past', 'all', 'range'];

/** Vrsta za brisanje → kategorije zauzetog vremena na koje se odnosi. */
const BLOCK_KINDS = {
  lectures: ['predavanje'],
  labs: ['laboratorij'],
  breaks: ['pauza'],
  other_busy: ['ispit', 'posao', 'obveza', 'put', 'ostalo'],
};
/** Tjedni termini nemaju datum, pa razdoblje na njih ne utječe. Nazivi tablica su iz koda. */
const WINDOW_KINDS = { weekly_busy: 'busy_windows', weekly_free: 'availability_windows' };

export const CLEANUP_KINDS = ['study', ...Object.keys(BLOCK_KINDS), 'obligations', ...Object.keys(WINDOW_KINDS)];

const COLUMNS = {
  obligations: ['id', 'course_id', 'title', 'type', 'due_date', 'effort_hours', 'priority', 'material', 'source_uid'],
  study_sessions: ['id', 'obligation_id', 'date', 'start_at', 'end_at', 'hours', 'status'],
  unavailability: ['id', 'start_at', 'end_at', 'category', 'note', 'source_uid'],
  busy_windows: ['id', 'weekday', 'start_time', 'end_time'],
  availability_windows: ['id', 'weekday', 'start_time', 'end_time'],
};

export function createCleanupService(db, planner) {
  const all = async (table) => (await db.query(`SELECT ${COLUMNS[table].join(', ')} FROM ${table}`)).rows;

  /** Svi redovi koje bi zadani izbor obrisao, po tablicama. */
  async function collect({ kinds, period, from, to }) {
    const now = planner.now();
    const today = planner.today();
    const inPeriod = (moment, day, cut) => {
      if (period === 'future') return moment >= cut;
      if (period === 'past') return moment < cut;
      if (period === 'range') return day >= from && day <= to;
      return true;
    };

    const found = Object.fromEntries(Object.keys(COLUMNS).map((t) => [t, []]));

    if (kinds.includes('obligations')) {
      found.obligations = (await all('obligations')).filter((o) => inPeriod(o.due_date, o.due_date, today));
    }
    // uz obvezu nestaju i svi njezini termini učenja
    const removed = new Set(found.obligations.map((o) => o.id));
    found.study_sessions = (await all('study_sessions')).filter(
      (s) => removed.has(s.obligation_id) || (kinds.includes('study') && inPeriod(s.start_at, s.date, now)),
    );

    const categories = new Set(kinds.flatMap((k) => BLOCK_KINDS[k] ?? []));
    found.unavailability = (await all('unavailability')).filter(
      (b) => categories.has(b.category) && inPeriod(b.start_at, b.start_at.slice(0, 10), now),
    );

    for (const [kind, table] of Object.entries(WINDOW_KINDS)) {
      if (kinds.includes(kind)) found[table] = await all(table);
    }
    return found;
  }

  function countsOf(found) {
    const blocks = (kind) => found.unavailability.filter((b) => BLOCK_KINDS[kind].includes(b.category)).length;
    return {
      study: found.study_sessions.length,
      ...Object.fromEntries(Object.keys(BLOCK_KINDS).map((k) => [k, blocks(k)])),
      obligations: found.obligations.length,
      ...Object.fromEntries(Object.entries(WINDOW_KINDS).map(([k, t]) => [k, found[t].length])),
    };
  }
  const totalOf = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);

  async function remove(table, rows) {
    for (const row of rows) await db.query(`DELETE FROM ${table} WHERE id = $1`, [row.id]);
  }

  async function insert(table, row) {
    const columns = COLUMNS[table];
    const marks = columns.map((_, i) => `$${i + 1}`).join(', ');
    await db.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${marks})`,
      columns.map((c) => row[c]),
    );
  }

  /**
   * Ako je osvježavanje u međuvremenu ponovno dodalo obrisani ispit, ostaje samo vraćeni
   * original. Odrađeni i propušteni termini kopije prelaze na njega.
   */
  async function dropCopies(restored) {
    const ids = new Set(restored.map((o) => o.id));
    const originals = new Map(restored.filter((o) => o.source_uid).map((o) => [o.source_uid, o.id]));
    for (const copy of await all('obligations')) {
      const original = originals.get(copy.source_uid);
      if (original === undefined || ids.has(copy.id)) continue;
      await db.query("UPDATE study_sessions SET obligation_id = $1 WHERE obligation_id = $2 AND status <> 'planned'", [
        original,
        copy.id,
      ]);
      await db.query('DELETE FROM study_sessions WHERE obligation_id = $1', [copy.id]);
      await db.query('DELETE FROM obligations WHERE id = $1', [copy.id]);
    }
  }

  /** Zadnje čišćenje koje se još može poništiti, bez samih podataka. */
  async function last() {
    const saved = await getJson(db, 'cleanup_undo');
    return saved ? { at: saved.at, counts: saved.counts, total: totalOf(saved.counts) } : null;
  }

  return {
    last,

    async preview(selection) {
      const counts = countsOf(await collect(selection));
      return { counts, total: totalOf(counts) };
    },

    async run(selection) {
      const found = await collect(selection);
      const counts = countsOf(found);
      const total = totalOf(counts);
      if (!total) return { counts, total, replanned: false, warnings: [] };

      // spremanje ide prije brisanja, da se ništa ne izgubi ako brisanje stane na pola
      await setSetting(db, 'cleanup_undo', JSON.stringify({ at: planner.now(), counts, rows: found }));

      for (const table of ['study_sessions', 'obligations', 'unavailability', 'busy_windows', 'availability_windows']) {
        await remove(table, found[table]);
      }

      // Kad se brišu budući termini učenja, plan se ne izrađuje odmah, inače bi se vratili.
      const replanned = !(selection.kinds.includes('study') && selection.period !== 'past');
      const plan = replanned ? await planner.replan() : { warnings: [] };
      return { counts, total, replanned, warnings: plan.warnings };
    },

    /** Vraća sve iz zadnjeg čišćenja. Vraća null ako se nema što poništiti. */
    async undo() {
      const saved = await getJson(db, 'cleanup_undo');
      if (!saved) return null;
      const { rows } = saved;

      const courses = new Set((await db.query('SELECT id FROM courses')).rows.map((c) => c.id));
      const presentIds = async (table) => new Set((await db.query(`SELECT id FROM ${table}`)).rows.map((r) => r.id));
      const restore = async (table, allowed = () => true) => {
        const present = await presentIds(table);
        for (const row of rows[table]) {
          if (!present.has(row.id) && allowed(row)) await insert(table, row);
        }
      };

      await restore('obligations', (o) => courses.has(o.course_id));
      const obligations = await presentIds('obligations');
      await dropCopies(rows.obligations.filter((o) => obligations.has(o.id)));
      await restore('study_sessions', (s) => obligations.has(s.obligation_id));

      // blok koji je u međuvremenu ponovno uvezen ne udvostručuje se
      const uids = new Set((await db.query('SELECT source_uid FROM unavailability')).rows.map((b) => b.source_uid));
      await restore('unavailability', (b) => !b.source_uid || !uids.has(b.source_uid));
      await restore('busy_windows');
      await restore('availability_windows');

      await setSetting(db, 'cleanup_undo', null);

      const plan = await planner.replan();
      return { counts: saved.counts, total: totalOf(saved.counts), warnings: plan.warnings };
    },
  };
}
