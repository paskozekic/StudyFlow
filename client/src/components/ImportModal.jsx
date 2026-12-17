import { useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../useApi.js';
import { formatDate, plural, timeOf } from '../dates.js';
import { CATEGORY_LABELS, Loading, TYPE_LABELS } from './common.jsx';
import Modal from './Modal.jsx';

// oblici riječi uz broj: 1, 2–4, 5+
const COUNT_WORDS = {
  predavanje: ['predavanje', 'predavanja', 'predavanja'],
  laboratorij: ['laboratorij', 'laboratorija', 'laboratorija'],
  ispit: ['ispit', 'ispita', 'ispita'],
  obveza: ['ostala obveza', 'ostale obveze', 'ostalih obveza'],
  ostalo: ['ostali termin', 'ostala termina', 'ostalih termina'],
};

const SOURCES = { url: '🔗 Poveznica (automatsko osvježavanje)', file: '📄 .ics datoteka' };

const futureEvents = (n) => plural(n, 'budući termin', 'buduća termina', 'budućih termina');

function countLabel(category, n) {
  const label = CATEGORY_LABELS[category];
  return plural(n, ...(COUNT_WORDS[category] ?? [label, label, label]));
}

function syncedLabel(at) {
  if (!at) return 'još nije osvježeno';
  return `zadnje osvježeno ${formatDate(at.slice(0, 10))} u ${timeOf(at)}`;
}

/** Kako student dobije poveznicu na svoj FER kalendar. */
function LinkHelp() {
  return (
    <details className="link-help">
      <summary>Kako dobiti poveznicu?</summary>
      <ol>
        <li>
          Prijavi se na <strong>www.fer.unizg.hr</strong> i otvori svoj kalendar – isto mjesto s kojeg preuzimaš{' '}
          <code>mycal.ics</code>.
        </li>
        <li>
          Ako postoji opcija <em>Pretplata</em>, <em>iCal</em> ili <em>Izvoz kalendara</em>, kopiraj poveznicu koju
          ponudi. Inače desnom tipkom miša klikni na poveznicu za preuzimanje .ics datoteke i odaberi{' '}
          <em>Kopiraj adresu veze</em>.
        </li>
        <li>Zalijepi poveznicu ovdje i odaberi „Pregledaj”.</li>
      </ol>
      <p className="muted small">
        Lozinka nije potrebna. Poveznica daje samo raspored, a StudyFlow ga automatski osvježava pri otvaranju (najviše
        jednom na sat). Ako poveznica zahtijeva prijavu, prikazat će se greška – u tom slučaju uvezi .ics datoteku.
      </p>
    </details>
  );
}

/** Uvoz rasporeda s FER-a: poveznica za automatsko osvježavanje ili jednokratno .ics datoteka. */
export default function ImportModal({ version, onChange, notify, onClose }) {
  const subscription = useApi('/import/subscription', version);
  const sub = subscription.data;
  const [mode, setMode] = useState('url');
  const [editing, setEditing] = useState(false); // nova poveznica iako veza postoji
  const [url, setUrl] = useState('');
  const [ics, setIcs] = useState(null); // { name, text }
  const [preview, setPreview] = useState(null);
  const [chosen, setChosen] = useState({}); // uid -> { on, hours }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null); // greška dohvata, prikazana u prozoru

  const source =() => (mode === 'url' ? { url } : { ics: ics?.text });

  const readFile = async (file) => {
    if (!file) return;
    setPreview(null);
    setIcs({ name: file.name, text: await file.text() });
  };

  const loadPreview = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post('/import/ics/preview', source());
      setPreview(result);
      // ispiti koje si prije odznačio ili izbrisao ostaju odznačeni
      setChosen(Object.fromEntries(result.exams.map((e) => [e.uid, { on: !e.skipped, hours: e.effort_hours }])));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    setBusy(true);
    try {
      const exams = Object.entries(chosen)
        .filter(([, c]) => c.on)
        .map(([uid, c]) => ({ uid, effort_hours: Number(c.hours) }));
      const result = await api.post('/import/ics', { ...source(), exams });
      const parts = [`${plural(result.blocks, 'termin', 'termina', 'termina')} iz FER rasporeda`];
      if (result.created) parts.push(plural(result.created, 'novi ispit', 'nova ispita', 'novih ispita'));
      if (result.updated) parts.push(plural(result.updated, 'ažuriran', 'ažurirana', 'ažuriranih'));
      const linked = mode === 'url' ? ' Raspored će se automatski osvježavati.' : '';
      notify(
        result.warnings.length
          ? `Uvezeno: ${parts.join(', ')}. Za ${countLabel('ispit', result.warnings.length)} nema dovoljno vremena – dodaj slobodne termine.`
          : `Uvezeno: ${parts.join(', ')}. Plan učenja usklađen je s predavanjima.${linked}`,
        result.warnings.length ? 'warn' : 'info',
      );
      onChange();
      onClose();
    } catch (e) {
      notify(e.message, 'error');
      setBusy(false);
    }
  };

  const syncNow = async () => {
    setBusy(true);
    try {
      const result = await api.post('/import/sync', { force: true });
      const added = result.added.length ? ` Novi ispit: ${result.added.join(', ')}.` : '';
      notify(`FER raspored osvježen: ${futureEvents(result.blocks)}.${added}`, added ? 'warn' : 'info');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      onChange(); // i greška se sprema uz vezu pa se prikaže
      setBusy(false);
    }
  };

  const unsubscribe = async () => {
    if (!window.confirm('Prekinuti vezu s FER kalendarom? Već uvezeni termini i ispiti ostaju.')) return;
    try {
      await api.del('/import/subscription');
      notify('Veza s FER kalendarom je prekinuta.');
      onChange();
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const canPreview = mode === 'url' ? url.trim().length > 0 : Boolean(ics);
  const linked = Boolean(sub?.url) && !editing;
  const selected = Object.values(chosen).filter((c) => c.on).length;

  if (!sub && !subscription.error) {
    return (
      <Modal title="Raspored s FER-a" onClose={onClose} size="wide">
        <Loading />
      </Modal>
    );
  }

  return (
    <Modal title="Raspored s FER-a" onClose={onClose} size="wide">
      <div className="form">
        <p className="muted">
          Predavanja, laboratoriji i ispiti iz tvog FER kalendara postaju zauzeto vrijeme, a ispite možeš dodati kao
          obveze za koje StudyFlow planira učenje.
        </p>

        {linked && !preview && (
          <>
            <div className={sub.error ? 'link-status has-error' : 'link-status'}>
              <div className="link-status-text">
                <strong>🔗 Povezano s FER kalendarom</strong>
                <span className="muted small">Automatsko osvježavanje pri otvaranju aplikacije · {syncedLabel(sub.synced_at)}</span>
                {sub.error && <span className="error small">Zadnje osvježavanje nije uspjelo: {sub.error}</span>}
              </div>
              <button type="button" className="btn" disabled={busy} onClick={syncNow}>
                {busy ? 'Osvježavanje…' : '↻ Osvježi sada'}
              </button>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost danger" onClick={unsubscribe}>
                Prekini vezu
              </button>
              <span className="spacer" />
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setEditing(true);
                  setMode('url');
                  setUrl(sub.url);
                }}
              >
                Promijeni poveznicu
              </button>
            </div>
          </>
        )}

        {!linked && !preview && (
          <>
            <div className="segmented" role="tablist" aria-label="Izvor rasporeda">
              {Object.entries(SOURCES).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={mode === value}
                  className={mode === value ? 'on on-free' : ''}
                  onClick={() => {
                    setMode(value);
                    setError(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode === 'url' ? (
              <div className="link-field">
                <label>
                  Poveznica na FER kalendar
                  <input
                    type="url"
                    inputMode="url"
                    placeholder="https://www.fer.unizg.hr/…"
                    value={url}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      setError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && canPreview && !busy) loadPreview();
                    }}
                    autoComplete="off"
                    spellCheck="false"
                  />
                </label>
                <LinkHelp />
              </div>
            ) : (
              <label
                className={ics ? 'dropzone has-file' : 'dropzone'}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  readFile(e.dataTransfer.files[0]);
                }}
              >
                <input type="file" accept=".ics,text/calendar" onChange={(e) => readFile(e.target.files[0])} />
                <strong>{ics ? ics.name : 'Odaberi ili povuci .ics datoteku'}</strong>
                <span className="muted small">Jednokratni uvoz – nakon promjena datoteku treba ponovno preuzeti s FER-a</span>
              </label>
            )}

            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}

            <div className="modal-actions">
              {editing && (
                <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
                  Odustani
                </button>
              )}
              <button type="button" className="btn" disabled={!canPreview || busy} onClick={loadPreview}>
                {busy ? (mode === 'url' ? 'Dohvaćanje…' : 'Čitanje…') : 'Pregledaj'}
              </button>
            </div>
          </>
        )}

        {preview && (
          <>
            <div className="import-summary">
              <strong>{futureEvents(preview.events)}</strong>
              <span className="muted">
                {Object.entries(preview.counts)
                  .map(([cat, n]) => countLabel(cat, n))
                  .join(' · ')}
              </span>
              {preview.courses.length > 0 && (
                <span className="muted small">Kolegiji: {preview.courses.join(', ')}</span>
              )}
            </div>

            <h3 className="section-title">Ispiti za planiranje učenja</h3>
            {preview.exams.length === 0 ? (
              <p className="muted">U kalendaru nema nadolazećih ispita.</p>
            ) : (
              <ul className="plain-list">
                {preview.exams.map((e) => {
                  const c = chosen[e.uid];
                  return (
                    <li key={e.uid} className={c.on ? 'exam-row' : 'exam-row off'}>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={c.on}
                          onChange={(ev) => setChosen({ ...chosen, [e.uid]: { ...c, on: ev.target.checked } })}
                        />
                        <span className="session-body">
                          <span className="session-title">
                            {e.course}
                            <span className="tag">{TYPE_LABELS[e.type]}</span>
                            {e.imported && <span className="tag tag-ok">već uvezeno</span>}
                          </span>
                          <span className="muted small">
                            {e.title} · {formatDate(e.start_at.slice(0, 10), { withWeekday: true })} u {timeOf(e.start_at)}
                          </span>
                        </span>
                      </label>
                      <label className="hours-field">
                        <input
                          type="number"
                          min="1"
                          max="500"
                          step="1"
                          value={c.hours}
                          disabled={!c.on}
                          onChange={(ev) => setChosen({ ...chosen, [e.uid]: { ...c, hours: ev.target.value } })}
                          aria-label={`Sati učenja za ${e.course}`}
                        />
                        <span className="muted small">h učenja</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {mode === 'url' && (
              <p className="muted small">
                Ispiti koji se naknadno pojave u FER kalendaru dodaju se automatski, s predloženim brojem sati.
                Odznačeni ispiti ne dodaju se.
              </p>
            )}

            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setPreview(null)}>
                Natrag
              </button>
              <button type="button" className="btn" disabled={busy} onClick={runImport}>
                {busy
                  ? 'Uvoz…'
                  : `${selected ? `Uvezi (${countLabel('ispit', selected)})` : 'Uvezi samo raspored'}${mode === 'url' ? ' i poveži' : ''}`}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
