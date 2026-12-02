import { useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../useApi.js';
import { formatDate, timeOf } from '../dates.js';
import { CATEGORY_LABELS, Loading, TYPE_LABELS } from './common.jsx';
import Modal from './Modal.jsx';

const COUNT_WORDS = {
  predavanje: ['predavanje', 'predavanja'],
  laboratorij: ['laboratorij', 'laboratorija'],
  ispit: ['ispit', 'ispita'],
  obveza: ['ostala obveza', 'ostalih obveza'],
  ostalo: ['ostali termin', 'ostalih termina'],
};

const SOURCES = { url: '🔗 Poveznica (osvježava se sama)', file: '📄 .ics datoteka' };

/** 1 budući termin, 2–4 buduća termina, 5+ budućih termina */
function futureEvents(n) {
  const last = n % 10;
  const lastTwo = n % 100;
  if (last === 1 && lastTwo !== 11) return `${n} budući termin`;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return `${n} buduća termina`;
  return `${n} budućih termina`;
}

function countLabel(category, n) {
  const [one, many] = COUNT_WORDS[category] ?? [CATEGORY_LABELS[category], CATEGORY_LABELS[category]];
  return `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : many}`;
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
        <li>Zalijepi je ovdje i klikni „Pregledaj”.</li>
      </ol>
      <p className="muted small">
        Lozinka ne treba. Poveznica daje samo raspored, a StudyFlow ga sam osvježava pri svakom otvaranju (najviše
        jednom na sat). Ako poveznica radi samo dok si prijavljen, StudyFlow će javiti grešku – tada uvezi .ics datoteku.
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
      const parts = [`${result.blocks} termina s faksa`];
      if (result.created) parts.push(`${result.created} novih ispita`);
      if (result.updated) parts.push(`${result.updated} ažuriranih`);
      const linked = mode === 'url' ? ' Raspored će se dalje sam osvježavati.' : '';
      notify(
        result.warnings.length
          ? `Uvezeno: ${parts.join(', ')}. Za ${result.warnings.length} ispit(a) nema dovoljno vremena – dodaj dostupnost.`
          : `Uvezeno: ${parts.join(', ')}. Plan je složen oko predavanja.${linked}`,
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
                <span className="muted small">Osvježava se samo pri otvaranju aplikacije · {syncedLabel(sub.synced_at)}</span>
                {sub.error && <span className="error small">Zadnje osvježavanje nije uspjelo: {sub.error}</span>}
              </div>
              <button type="button" className="btn" disabled={busy} onClick={syncNow}>
                {busy ? 'Osvježavam…' : '↻ Osvježi sada'}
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
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Zatvori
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
                <span className="muted small">Jednokratni uvoz – za promjene je treba ponovo preuzeti s FER weba</span>
              </label>
            )}

            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}

            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={editing ? () => setEditing(false) : onClose}>
                Odustani
              </button>
              <button type="button" className="btn" disabled={!canPreview || busy} onClick={loadPreview}>
                {busy ? (mode === 'url' ? 'Dohvaćam…' : 'Čitam…') : 'Pregledaj'}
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

            <h3 className="section-title">Ispiti – za koje planirati učenje?</h3>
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
                Novi ispiti koji se kasnije pojave u FER kalendaru dodaju se sami, s predloženim brojem sati.
                Odznačeni ispiti se ne dodaju.
              </p>
            )}

            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setPreview(null)}>
                Natrag
              </button>
              <button type="button" className="btn" disabled={busy} onClick={runImport}>
                {busy
                  ? 'Uvozim…'
                  : `${selected ? `Uvezi (${selected} ispita)` : 'Uvezi samo raspored'}${mode === 'url' ? ' i poveži' : ''}`}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
