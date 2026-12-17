import { useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../useApi.js';
import { formatHours } from '../dates.js';
import { ErrorMessage, Loading, TYPE_LABELS } from './common.jsx';
import Modal from './Modal.jsx';

const FOCUS = { any: 'Nema razlike', morning: 'Ujutro (do 12 h)', afternoon: 'Popodne (12–17 h)', evening: 'Navečer (od 17 h)' };
const PACE = { even: 'Ravnomjerno do roka', early: 'Intenzivnije na početku' };
const BLOCKS = [30, 60, 90, 120];

/** Prijedlog za studenta koji profil otvara prvi put; vrijedi tek kad ga spremi. */
const SUGGESTED = {
  weekday_limit: 4,
  weekend_limit: 5,
  block_minutes: 60,
  break_minutes: 10,
  long_break_every: 3,
  long_break_minutes: 30,
  max_courses_per_day: 3,
  review_days: 2,
  rest_days: 1,
};

/** Dani odmora redom kojim ih planer uzima (isto kao REST_DAY_ORDER na poslužitelju). */
const REST_DAYS = ['nedjelja', 'subota', 'srijeda'];
const restLabel = (n) => REST_DAYS.slice(0, n).join(', ').replace(/, ([^,]*)$/, ' i $1');

/** Nespremljene izmjene čuvaju se u pregledniku, da zatvaranje prozora ništa ne izgubi. */
const DRAFT_KEY = 'studyflow-profil-nacrt';

function readDraft() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY));
  } catch {
    return null;
  }
}

function writeDraft(draft) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // bez pristupa pohrani obrazac radi kao i prije, samo bez nacrta
  }
}

/** Polje obrasca vraća tekst, a poslužitelj broj ili null – za usporedbu je to isto. */
const comparable = (profile) =>
  JSON.stringify(profile, (_key, v) => (v === null ? '' : typeof v === 'number' ? String(v) : v));

/** Rečenice koje opisuju kako će se studentu slagati raspored. */
function summary(p) {
  const lines = [];
  if (p.focus_time !== 'any') lines.push(`Prioritetne obveze planiraju se ${FOCUS[p.focus_time].split(' ')[0].toLowerCase()}.`);
  const limits = [
    p.weekday_limit && `${formatHours(Number(p.weekday_limit))} radnim danom`,
    p.weekend_limit && `${formatHours(Number(p.weekend_limit))} vikendom`,
  ].filter(Boolean);
  if (limits.length) lines.push(`Dnevno ograničenje: ${limits.join(' i ')}; prekoračuje se samo ako je to potrebno za rok.`);
  if (p.block_minutes) {
    const pause = Number(p.break_minutes) ? `, zatim pauza od ${p.break_minutes} min` : '';
    lines.push(`Uzastopno učenje bez pauze: najviše ${p.block_minutes} min${pause}.`);
  }
  if (p.max_courses_per_day) lines.push(`Broj kolegija dnevno: najviše ${p.max_courses_per_day}.`);
  if (Number(p.review_days)) lines.push(`Dana za ponavljanje prije roka: ${p.review_days}.`);
  if (Number(p.rest_days)) lines.push(`Bez učenja: ${restLabel(Number(p.rest_days))}, osim ako to treba za rok.`);
  return lines.length ? lines.join(' ') : 'Bez dodatnih postavki: učenje se ravnomjerno raspoređuje u slobodno vrijeme.';
}

export default function ProfileModal({ version, onChange, notify, onClose }) {
  const { data, error } = useApi('/profile', version);

  return (
    <Modal title="Profil učenja" onClose={onClose} size="wide">
      {error ? (
        <ErrorMessage error={error} />
      ) : !data ? (
        <Loading />
      ) : (
        <ProfileForm
          initial={data.saved ? data.profile : { ...data.profile, ...SUGGESTED }}
          isNew={!data.saved}
          onChange={onChange}
          notify={notify}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function ProfileForm({ initial, isNew, onChange, notify, onClose }) {
  const [draft] = useState(readDraft);
  const [form, setForm] = useState(() => ({ ...initial, ...draft }));
  const [saving, setSaving] = useState(false);

  const changed = comparable(form) !== comparable(initial);
  const update = (next) => {
    setForm(next);
    writeDraft(comparable(next) === comparable(initial) ? null : next);
  };
  const discard = () => {
    writeDraft(null);
    setForm(initial);
  };

  const field = (key) => ({
    value: form[key] ?? '',
    onChange: (e) => update({ ...form, [key]: e.target.value }),
  });
  const typeField = (type, key) => ({
    value: form.types[type]?.[key] ?? '',
    onChange: (e) =>
      update({ ...form, types: { ...form.types, [type]: { ...form.types[type], [key]: e.target.value } } }),
  });

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const result = await api.put('/profile', form);
      const missing = result.warnings.reduce((sum, w) => sum + w.unscheduled_hours, 0);
      notify(
        missing
          ? `Profil je spremljen, ali do rokova nedostaje ${formatHours(missing)} slobodnog vremena.`
          : 'Profil je spremljen. Raspored je usklađen s njim.',
        missing ? 'warn' : 'info',
      );
      writeDraft(null);
      onChange();
      onClose();
    } catch (err) {
      notify(err.message, 'error');
      setSaving(false);
    }
  };

  const options = (map) =>
    Object.entries(map).map(([value, label]) => (
      <option key={value} value={value}>
        {label}
      </option>
    ));

  return (
    <form className="form" onSubmit={save}>
      {isNew && <p className="muted">Polja su popunjena preporučenim vrijednostima. Prilagodi ih i spremi profil.</p>}
      {changed && (
        <div className="undo-box">
          <span>
            <strong>Nacrt nije spremljen</strong>
            <span className="muted small">Čuva se u ovom pregledniku. Raspored se mijenja tek kad spremiš profil.</span>
          </span>
          <button type="button" className="btn btn-ghost" onClick={discard}>
            Odbaci nacrt
          </button>
        </div>
      )}
      <p className="profile-summary" aria-live="polite">
        {summary(form)}
      </p>

      <h3 className="section-title">Osnovni podaci</h3>
      <label>
        Ime
        <input {...field('name')} maxLength={80} autoComplete="off" />
      </label>
      <div className="form-row">
        <label>
          Godina studija
          <input type="number" min="1" max="6" step="1" {...field('study_year')} />
        </label>
        <label>
          Smjer
          <input {...field('study_program')} maxLength={80} placeholder="npr. Računarstvo" />
        </label>
      </div>

      <h3 className="section-title">Dnevni ritam</h3>
      <label>
        Doba dana najbolje koncentracije
        <select {...field('focus_time')}>{options(FOCUS)}</select>
      </label>
      <div className="form-row">
        <label>
          Najviše sati radnim danom
          <input type="number" min="0.5" max="16" step="0.5" placeholder="bez ograničenja" {...field('weekday_limit')} />
        </label>
        <label>
          Najviše sati vikendom
          <input type="number" min="0.5" max="16" step="0.5" placeholder="bez ograničenja" {...field('weekend_limit')} />
        </label>
      </div>

      <h3 className="section-title">Koncentracija i pauze</h3>
      <div className="form-row">
        <label>
          Uzastopno učenje bez pauze
          <select {...field('block_minutes')}>
            <option value="">Bez ograničenja</option>
            {BLOCKS.map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
        <label>
          Trajanje pauze (min)
          <input type="number" min="0" max="60" step="5" {...field('break_minutes')} />
        </label>
      </div>
      <div className="form-row">
        <label>
          Duga pauza nakon (ciklusa učenja)
          <input type="number" min="2" max="8" step="1" placeholder="nikad" {...field('long_break_every')} />
        </label>
        <label>
          Trajanje duge pauze (min)
          <input type="number" min="0" max="180" step="5" {...field('long_break_minutes')} />
        </label>
      </div>

      <h3 className="section-title">Način planiranja</h3>
      <div className="form-row">
        <label>
          Najveći broj kolegija dnevno
          <input type="number" min="1" max="10" step="1" placeholder="bez ograničenja" {...field('max_courses_per_day')} />
        </label>
        <label>
          Dana za ponavljanje prije roka
          <input type="number" min="0" max="14" step="1" {...field('review_days')} />
        </label>
      </div>
      <div className="form-row">
        <label>
          Dana odmora u tjednu
          <select {...field('rest_days')}>
            {[0, 1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'Nijedan' : `${n} (${restLabel(n)})`}
              </option>
            ))}
          </select>
        </label>
        <label>
          Raspodjela učenja
          <select {...field('pace')}>{options(PACE)}</select>
        </label>
      </div>

      <details className="more">
        <summary>Napredne postavke po vrsti obveze</summary>
        <p className="muted small">Za prazno polje vrijedi zadana vrijednost.</p>
        {Object.entries(TYPE_LABELS).map(([type, label]) => (
          <fieldset key={type} className="type-prefs">
            <legend>{label}</legend>
            <label>
              Procijenjeni sati
              <input type="number" min="0.5" max="500" step="0.5" {...typeField(type, 'hours')} />
            </label>
            <label>
              Početak (dana prije)
              <input type="number" min="1" max="365" step="1" {...typeField(type, 'start_days')} />
            </label>
            <label>
              Učenje bez pauze
              <select {...typeField(type, 'block_minutes')}>
                <option value="">Zadano</option>
                {BLOCKS.map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
        ))}
      </details>

      <div className="modal-actions">
        <button className="btn" disabled={saving}>
          {saving ? 'Spremanje…' : 'Spremi profil'}
        </button>
      </div>
    </form>
  );
}
