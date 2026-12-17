import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../useApi.js';
import { addDays, formatDate, plural, timeOf, todayISO } from '../dates.js';
import Modal from './Modal.jsx';

const PERIODS = { future: 'Buduće', past: 'Prošlo', all: 'Sve', range: 'Razdoblje' };

/** Vrsta → naziv u popisu i oblici riječi uz broj. */
const KINDS = {
  study: { label: 'Termini učenja', words: ['termin učenja', 'termina učenja', 'termina učenja'] },
  lectures: { label: 'Predavanja', words: ['predavanje', 'predavanja', 'predavanja'] },
  labs: { label: 'Laboratorijske vježbe', words: ['laboratorijska vježba', 'laboratorijske vježbe', 'laboratorijskih vježbi'] },
  breaks: { label: 'Pauze', words: ['pauza', 'pauze', 'pauza'] },
  other_busy: { label: 'Ostala zauzeća', words: ['ostalo zauzeće', 'ostala zauzeća', 'ostalih zauzeća'] },
  obligations: { label: 'Obveze i ispiti', words: ['obveza', 'obveze', 'obveza'] },
  weekly_busy: { label: 'Tjedno zauzeto', words: ['tjedno zauzeće', 'tjedna zauzeća', 'tjednih zauzeća'] },
  weekly_free: { label: 'Tjedno slobodno', words: ['tjedni slobodni termin', 'tjedna slobodna termina', 'tjednih slobodnih termina'] },
};
const ALL_KINDS = Object.keys(KINDS);
/** Vrste koje dolaze i iz FER kalendara. */
const FER_KINDS = ['lectures', 'labs', 'breaks', 'other_busy', 'obligations'];

const PRESETS = [
  { label: 'Buduće učenje', period: 'future', kinds: ['study'] },
  { label: 'Cijela prošlost', period: 'past', kinds: ['study', 'lectures', 'labs', 'breaks', 'other_busy', 'obligations'] },
  { label: 'Sve osim slobodnog vremena', period: 'all', kinds: ALL_KINDS.filter((k) => k !== 'weekly_free') },
];

const describe = (counts) =>
  ALL_KINDS.filter((k) => counts[k])
    .map((k) => plural(counts[k], ...KINDS[k].words))
    .join(', ');

export default function CleanupModal({ version, onChange, notify, onClose }) {
  const last = useApi('/cleanup/last', version);
  const [period, setPeriod] = useState('future');
  const [kinds, setKinds] = useState([]);
  const [range, setRange] = useState(() => ({ from: todayISO(), to: addDays(todayISO(), 6) }));
  const [preview, setPreview] = useState({ data: null, error: null });
  const [busy, setBusy] = useState(false);

  const selection = { period, kinds, ...(period === 'range' ? range : {}) };
  const key = JSON.stringify(selection);

  useEffect(() => {
    setPreview({ data: null, error: null });
    if (!kinds.length) return undefined;
    let current = true; // zastarjeli odgovor se zanemaruje
    api
      .post('/cleanup/preview', JSON.parse(key))
      .then((data) => current && setPreview({ data, error: null }))
      .catch((error) => current && setPreview({ data: null, error }));
    return () => {
      current = false;
    };
  }, [key, version]);

  const toggle = (kind) => setKinds(kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind]);

  const act = async (action) => {
    setBusy(true);
    try {
      await action();
      onChange();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    if (kinds.includes('obligations') && !window.confirm(`Obrisati: ${describe(preview.data.counts)}?`)) return;
    act(async () => {
      const result = await api.post('/cleanup', selection);
      notify(`Obrisano: ${describe(result.counts)}.`, result.warnings.length ? 'warn' : 'info');
      setKinds([]);
    });
  };

  const undo = () =>
    act(async () => {
      const result = await api.post('/cleanup/undo');
      notify(`Vraćeno: ${describe(result.counts)}.`);
    });

  const rebuild = () =>
    act(async () => {
      await api.post('/plan/replan');
      notify('Plan učenja ponovno je izrađen.');
    });

  const undoable = last.data?.last;
  const total = preview.data?.total ?? 0;

  return (
    <Modal title="Čišćenje podataka" onClose={onClose} size="wide">
      <div className="form">
        {undoable && (
          <div className="undo-box" role="status">
            <span>
              <strong>Zadnje čišćenje</strong>
              <span className="muted small">
                {formatDate(undoable.at.slice(0, 10))} u {timeOf(undoable.at)} · {describe(undoable.counts)}
              </span>
            </span>
            <button type="button" className="btn" disabled={busy} onClick={undo}>
              ↶ Poništi
            </button>
          </div>
        )}

        <div className="preset-row" role="group" aria-label="Brzi odabir">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="chip-toggle"
              onClick={() => {
                setPeriod(p.period);
                setKinds(p.kinds);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="segmented" role="tablist" aria-label="Razdoblje">
          {Object.entries(PERIODS).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={period === value}
              className={period === value ? 'on on-free' : ''}
              onClick={() => setPeriod(value)}
            >
              {label}
            </button>
          ))}
        </div>

        {period === 'range' && (
          <div className="form-row">
            <label>
              Od
              <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
            </label>
            <label>
              Do
              <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
            </label>
          </div>
        )}

        <fieldset className="kind-grid">
          <legend>Što obrisati?</legend>
          {Object.entries(KINDS).map(([kind, { label }]) => (
            <label key={kind} className="check-row">
              <input type="checkbox" checked={kinds.includes(kind)} onChange={() => toggle(kind)} />
              {label}
            </label>
          ))}
        </fieldset>
        <p className="muted small">
          Tjedni termini brišu se neovisno o razdoblju. Kolegiji, profil i veza s FER kalendarom ostaju.
        </p>
        {period !== 'past' && kinds.some((k) => FER_KINDS.includes(k)) && (
          <p className="muted small">
            Ako je FER kalendar povezan poveznicom, obrisani budući termini i ispiti iz njega vraćaju se pri sljedećem
            osvježavanju.
          </p>
        )}
        {kinds.includes('study') && period !== 'past' && (
          <p className="muted small">
            Obrisani budući termini učenja ponovno se izrađuju pri sljedećoj promjeni plana ili osvježavanju FER rasporeda.
          </p>
        )}

        <p className="cleanup-summary" aria-live="polite">
          {!kinds.length
            ? 'Odaberi što želiš obrisati.'
            : preview.error
              ? preview.error.message
              : !preview.data
                ? 'Provjera…'
                : total
                  ? `Bit će obrisano: ${describe(preview.data.counts)}.`
                  : 'Za ovaj odabir nema ničega za brisanje.'}
        </p>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={rebuild}>
            Ponovno izradi plan
          </button>
          <span className="spacer" />
          <button type="button" className="btn btn-danger" disabled={busy || !total} onClick={clear}>
            Obriši{total ? ` (${total})` : ''}
          </button>
        </div>
      </div>
    </Modal>
  );
}
