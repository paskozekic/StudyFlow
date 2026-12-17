import { useMemo, useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../useApi.js';
import { formatDate, formatHours, plural } from '../dates.js';
import { CourseDot, ErrorMessage, Loading } from './common.jsx';
import Modal from './Modal.jsx';

/** Teme osvrta: kolegij općenito ili pojedina vrsta obveze. */
export const TOPICS = {
  opcenito: 'Kolegij općenito',
  ispit: 'Ispit',
  kolokvij: 'Kolokvij / međuispit',
  laboratorij: 'Laboratorijske vježbe',
  zadaca: 'Zadaće',
  projekt: 'Projekt',
  seminar: 'Seminar / prezentacija',
};
const PREPARATION = {
  ne: { label: 'Ne treba se pripremati', short: 'bez pripreme', tag: 'tag-ok' },
  malo: { label: 'Dovoljno je kratko ponoviti', short: 'kratka priprema', tag: 'tag-info' },
  da: { label: 'Treba se ozbiljno pripremiti', short: 'ozbiljna priprema', tag: 'tag-warn' },
};
const EMPTY = {
  author: '',
  topic: 'opcenito',
  title: '',
  hours: '',
  difficulty: '',
  preparation: '',
  comment: '',
  homework_count: '',
  homework_hours: '',
  lab_count: '',
  lab_hours: '',
  lecture_prep: '',
  lecture_hours: '',
};

/** Zadaće i labosi mogu se ocijeniti generalno (broj i sati) ili svaka posebno. */
const ITEM_KINDS = {
  homework: {
    title: 'Domaće zadaće',
    count: 'Broj domaćih zadaća',
    hours: 'Sati po zadaći',
    countPlaceholder: 'npr. 5',
    hoursPlaceholder: 'npr. 3',
    name: (n) => `${n}. zadaća`,
    add: '+ Dodaj zadaću',
  },
  lab: {
    title: 'Laboratorijske vježbe',
    count: 'Broj laboratorijskih vježbi',
    hours: 'Sati pripreme po labosu',
    countPlaceholder: 'npr. 4',
    hoursPlaceholder: 'npr. 2',
    name: (n) => `${n}. labos`,
    add: '+ Dodaj labos',
  },
};

const NO_COLOR = '#8a9bb0'; // FER predmet koji još nije među kolegijima
const keyOf = (name) => name.toLocaleLowerCase('hr');

const average = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const roundHalf = (n) => Math.round(n * 2) / 2;

/** Najčešći odgovor o pripremi; kod izjednačenja strože. */
function usualPreparation(reviews, key = 'preparation') {
  const counts = { ne: 0, malo: 0, da: 0 };
  for (const r of reviews) if (r[key]) counts[r[key]] += 1;
  const best = ['da', 'malo', 'ne'].reduce((a, b) => (counts[b] > counts[a] ? b : a));
  return counts[best] ? best : null;
}

/** Sažetak osvrta po temi: broj, prosječni sati, težina i uobičajena priprema. */
export function summarize(reviews) {
  const hours = reviews.filter((r) => r.hours !== null).map((r) => Number(r.hours));
  const difficulty = reviews.filter((r) => r.difficulty !== null).map((r) => Number(r.difficulty));
  return {
    count: reviews.length,
    hours: hours.length ? roundHalf(average(hours)) : null,
    difficulty: average(difficulty),
    preparation: usualPreparation(reviews),
  };
}

const numbers = (reviews, key) => reviews.filter((r) => r[key] !== null && r[key] !== undefined).map((r) => Number(r[key]));
const mean = (reviews, key, round) => {
  const values = numbers(reviews, key);
  return values.length ? round(average(values)) : null;
};

/** Domaće zadaće, labosi i priprema za predavanja iz jednog ili više osvrta, kao kratke oznake. */
export function courseFacts(reviews) {
  const facts = [];
  const counted = (label, countKey, hoursKey, each) => {
    const count = mean(reviews, countKey, Math.round);
    const hours = mean(reviews, hoursKey, roundHalf);
    if (count === null && hours === null) return;
    const amount = count === null ? '' : count === 0 ? 'nema' : String(count);
    const time = hours === null || count === 0 ? '' : `${amount ? ' × ' : ''}~${formatHours(hours)} ${each}`;
    facts.push({ label, text: `${amount}${time}`, tag: count === 0 ? 'tag-ok' : '' });
  };
  counted('Domaće zadaće', 'homework_count', 'homework_hours', 'po zadaći');
  counted('Labosi', 'lab_count', 'lab_hours', 'po labosu');

  const prep = usualPreparation(reviews, 'lecture_prep');
  const weekly = mean(reviews.filter((r) => r.lecture_prep !== 'ne'), 'lecture_hours', roundHalf);
  if (prep || weekly !== null) {
    const parts = [prep && PREPARATION[prep].short, prep !== 'ne' && weekly !== null && `~${formatHours(weekly)} tjedno`];
    facts.push({ label: 'Predavanja', text: parts.filter(Boolean).join(', '), tag: prep ? PREPARATION[prep].tag : '' });
  }
  return facts;
}

function Facts({ facts }) {
  return facts.map((f) => (
    <span key={f.label} className={`tag ${f.tag}`}>
      {f.label}: {f.text}
    </span>
  ));
}

function Stars({ value, label = 'Težina' }) {
  if (value === null || value === undefined) return null;
  const full = Math.round(value);
  return (
    <span className="stars" title={`${label}: ${value.toFixed(1).replace('.', ',')} od 5`} aria-label={`${label} ${full} od 5`}>
      {'★'.repeat(full)}
      <span className="stars-off">{'★'.repeat(5 - full)}</span>
    </span>
  );
}

export default function ReviewsModal({ version, onChange, notify, onClose }) {
  const courses = useApi('/courses', version);
  const reviews = useApi('/reviews', version);
  const catalog = useApi('/catalog');
  const [selected, setSelected] = useState(null); // naziv odabranog kolegija ili FER predmeta
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null); // null, 'new' ili osvrt koji se uređuje

  const byCourse = useMemo(() => {
    const map = new Map();
    for (const r of reviews.data ?? []) map.set(r.course_id, [...(map.get(r.course_id) ?? []), r]);
    return map;
  }, [reviews.data]);

  const error = courses.error || reviews.error || catalog.error;
  // FER predmeti koji još nisu među kolegijima; kolegij nastaje s prvim osvrtom
  const others = useMemo(() => {
    const mine = new Set((courses.data ?? []).map((c) => keyOf(c.name)));
    return (catalog.data ?? []).filter((c) => !mine.has(keyOf(c.name)));
  }, [courses.data, catalog.data]);
  const course = selected
    ? (courses.data?.find((c) => keyOf(c.name) === keyOf(selected)) ?? { id: null, name: selected, color: NO_COLOR })
    : null;

  const save = async (form) => {
    try {
      const body = { ...form, ...(course.id ? { course_id: course.id } : { course_name: course.name }) };
      if (editing?.id) await api.put(`/reviews/${editing.id}`, body);
      else await api.post('/reviews', body);
      notify(editing?.id ? 'Osvrt je izmijenjen.' : 'Osvrt je objavljen.');
      setEditing(null);
      onChange();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const remove = async (review) => {
    if (!window.confirm('Obrisati ovaj osvrt?')) return;
    try {
      await api.del(`/reviews/${review.id}`);
      onChange();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  let body;
  if (error) body = <ErrorMessage error={error} />;
  else if (!courses.data || !reviews.data || !catalog.data) body = <Loading />;
  else if (course) {
    body = (
      <CourseReviews
        course={course}
        info={catalog.data.find((c) => keyOf(c.name) === keyOf(course.name))}
        reviews={byCourse.get(course.id) ?? []}
        editing={editing}
        setEditing={setEditing}
        onSave={save}
        onRemove={remove}
        onBack={() => {
          setSelected(null);
          setEditing(null);
        }}
      />
    );
  } else {
    body = (
      <CourseList
        courses={courses.data}
        others={others}
        byCourse={byCourse}
        query={query}
        setQuery={setQuery}
        onOpen={(name, write) => {
          setSelected(name);
          setEditing(write ? 'new' : null);
        }}
      />
    );
  }

  return (
    <Modal title="Osvrti na kolegije" onClose={onClose} size="wide">
      {body}
    </Modal>
  );
}

const OTHERS_SHOWN = 40; // bez traženja prikazuje se samo dio od ~430 FER predmeta

function CourseList({ courses, others, byCourse, query, setQuery, onOpen }) {
  const needle = keyOf(query.trim());
  const matches = (name) => !needle || keyOf(name).includes(needle);
  const mine = courses
    .filter((c) => matches(c.name))
    // kolegiji s više osvrta prvi, zatim abecedno
    .sort((a, b) => (byCourse.get(b.id)?.length ?? 0) - (byCourse.get(a.id)?.length ?? 0) || a.name.localeCompare(b.name, 'hr'));
  const rest = others.filter((c) => matches(c.name));
  const restShown = needle ? rest : rest.slice(0, OTHERS_SHOWN);

  return (
    <div className="reviews">
      <p className="muted small">
        Koliko je stvarno trebalo učiti za ispit, kolokvij ili labos i treba li se za nešto pripremati. Prosjek osvrta
        nudi se kao procjena sati kad dodaješ novu obvezu.
      </p>
      <input
        type="search"
        className="review-search"
        placeholder="Traži kolegij ili FER predmet…"
        aria-label="Traži kolegij ili FER predmet"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!mine.length && !rest.length && <p className="muted">Nijedan predmet ne odgovara traženju.</p>}

      {mine.length > 0 && (
        <>
          <h3 className="section-title">Moji kolegiji</h3>
          <ul className="review-courses">
            {mine.map((c) => {
              const list = byCourse.get(c.id) ?? [];
              const all = summarize(list);
              const topics = Object.keys(TOPICS)
                .filter((t) => t !== 'opcenito')
                .map((t) => [t, summarize(list.filter((r) => r.topic === t))])
                .filter(([, s]) => s.count);
              return (
                <li key={c.id} className="review-course">
                  <button type="button" className="review-course-main" onClick={() => onOpen(c.name)}>
                    <span className="review-course-name">
                      <CourseDot color={c.color} />
                      <strong>{c.name}</strong>
                    </span>
                    {list.length ? (
                      <>
                        <span className="review-course-meta">
                          <Stars value={all.difficulty} />
                          <span className="muted small">{plural(list.length, 'osvrt', 'osvrta', 'osvrta')}</span>
                        </span>
                        {(topics.length > 0 || courseFacts(list).length > 0) && (
                          <span className="review-figures">
                            <Facts facts={courseFacts(list)} />
                            {topics.map(([t, s]) => (
                              <span key={t} className="tag">
                                {TOPICS[t]}
                                {s.hours !== null ? ` ~${formatHours(s.hours)}` : ''}
                                {s.preparation ? ` · ${PREPARATION[s.preparation].short}` : ''}
                              </span>
                            ))}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="muted small">Još nema osvrta</span>
                    )}
                  </button>
                  <button type="button" className="btn btn-ghost small" onClick={() => onOpen(c.name, true)}>
                    ✎ Napiši osvrt
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {rest.length > 0 && (
        <>
          <h3 className="section-title">
            Svi FER predmeti <span className="section-meta">{rest.length}</span>
          </h3>
          <ul className="review-catalog">
            {restShown.map((c) => (
              <li key={c.slug}>
                <button type="button" onClick={() => onOpen(c.name, true)}>
                  <span>{c.name}</span>
                  <span className="muted small">✎ Napiši osvrt</span>
                </button>
              </li>
            ))}
          </ul>
          {restShown.length < rest.length && (
            <p className="muted small">
              Prikazano {restShown.length} od {rest.length}. Upiši dio naziva da pronađeš ostale.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function CourseReviews({ course, info, reviews, editing, setEditing, onSave, onRemove, onBack }) {
  const [topic, setTopic] = useState('all');
  const topics = Object.keys(TOPICS)
    .map((t) => [t, summarize(reviews.filter((r) => r.topic === t))])
    .filter(([, s]) => s.count);
  const shown = topic === 'all' ? reviews : reviews.filter((r) => r.topic === topic);
  const all = summarize(reviews);

  return (
    <div className="reviews">
      <div className="review-head">
        <button type="button" className="btn btn-ghost small" onClick={onBack}>
          ← Svi kolegiji
        </button>
        <h3>
          <CourseDot color={course.color} /> {course.name}
        </h3>
      </div>
      {info?.ects ? (
        <p className="muted small">
          {String(info.ects).replace('.', ',')} ECTS ≈ {formatHours(Math.round(info.ects * 27.5))} ukupnog rada:{' '}
          {formatHours(info.contact_hours)} nastave i oko {formatHours(info.self_study_hours)} samostalno. Iz toga se procjenjuju
          sati za ispit i kolokvij, a osvrti tu procjenu pomiču prema stvarnom iskustvu.
        </p>
      ) : null}

      {reviews.length > 0 && (
        <div className="review-summary">
          <div className="review-score">
            <span className="review-score-value">{all.difficulty ? all.difficulty.toFixed(1).replace('.', ',') : '–'}</span>
            <Stars value={all.difficulty} />
            <span className="muted small">
              težina · {plural(reviews.length, 'osvrt', 'osvrta', 'osvrta')}
            </span>
          </div>
          <table className="review-table">
            <thead>
              <tr>
                <th>Tema</th>
                <th>Priprema</th>
                <th>Sati (prosjek)</th>
              </tr>
            </thead>
            <tbody>
              {topics.map(([t, s]) => (
                <tr key={t}>
                  <td>{TOPICS[t]}</td>
                  <td>{s.preparation ? PREPARATION[s.preparation].short : '–'}</td>
                  <td>{s.hours !== null ? formatHours(s.hours) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {courseFacts(reviews).length > 0 && (
            <div className="review-facts">
              <Facts facts={courseFacts(reviews)} />
            </div>
          )}
        </div>
      )}

      {editing ? (
        <ReviewForm
          initial={editing === 'new' ? EMPTY : editing}
          isNew={editing === 'new'}
          onSave={onSave}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <button type="button" className="btn" onClick={() => setEditing('new')}>
          ✎ Napiši osvrt
        </button>
      )}

      {topics.length > 1 && (
        <div className="preset-row" role="group" aria-label="Tema">
          {[['all', 'Sve'], ...topics.map(([t]) => [t, TOPICS[t]])].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`chip-toggle${topic === value ? ' on' : ''}`}
              onClick={() => setTopic(value)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {!reviews.length && !editing && (
        <p className="muted">Za ovaj kolegij još nema osvrta. Zapiši koliko ti je trebalo, pomoći će pri sljedećem planiranju.</p>
      )}
      {!course.id && (
        <p className="muted small">Predmet još nije među tvojim kolegijima. Dodat će se kad objaviš prvi osvrt.</p>
      )}
      <ul className="review-list">
        {shown.map((r) => (
          <li key={r.id} className="review-card">
            <div className="review-card-head">
              <span className="review-avatar" aria-hidden="true">
                {(r.author || '?').slice(0, 1).toLocaleUpperCase('hr')}
              </span>
              <span>
                <strong>{r.author || 'Anonimno'}</strong>
                <span className="muted small"> · {formatDate(r.created_at.slice(0, 10))}</span>
              </span>
              <Stars value={r.difficulty === null ? null : Number(r.difficulty)} />
            </div>
            <div className="review-tags">
              <span className="tag tag-info">{TOPICS[r.topic]}</span>
              {r.title && <span className="tag">{r.title}</span>}
              {r.hours !== null && <span className="tag">⏱ {formatHours(Number(r.hours))}</span>}
              {r.preparation && <span className={`tag ${PREPARATION[r.preparation].tag}`}>{PREPARATION[r.preparation].short}</span>}
              <Facts facts={courseFacts([r])} />
            </div>
            {Object.entries(ITEM_KINDS).map(([kind, cfg]) => {
              const own = (r.items ?? []).filter((i) => i.kind === kind);
              if (!own.length) return null;
              return (
                <div key={kind} className="review-items">
                  <span className="muted small">{cfg.title} pojedinačno:</span>
                  {own.map((item, i) => (
                    <span key={i} className="tag">
                      {item.title || cfg.name(i + 1)}
                      {item.hours !== null ? ` · ${formatHours(item.hours)}` : ''}
                      {item.difficulty ? ` · ${'★'.repeat(item.difficulty)}` : ''}
                    </span>
                  ))}
                </div>
              );
            })}
            {r.comment && <p className="review-comment">{r.comment}</p>}
            <div className="review-actions">
              <button type="button" className="btn btn-ghost small" onClick={() => setEditing(r)}>
                Uredi
              </button>
              <button type="button" className="btn btn-ghost small" onClick={() => onRemove(r)}>
                Obriši
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReviewForm({ initial, isNew, onSave, onCancel }) {
  const [form, setForm] = useState(() =>
    Object.fromEntries(Object.keys(EMPTY).map((k) => [k, initial[k] === null || initial[k] === undefined ? '' : String(initial[k])])),
  );
  const [items, setItems] = useState(() =>
    (initial.items ?? []).map((i) => ({
      kind: i.kind,
      title: i.title ?? '',
      hours: i.hours === null ? '' : String(i.hours),
      difficulty: i.difficulty ?? '',
    })),
  );
  // 'general': broj i sati za sve zajedno, 'each': svaka zadaća ili labos posebno
  const [modes, setModes] = useState(() =>
    Object.fromEntries(Object.keys(ITEM_KINDS).map((k) => [k, items.some((i) => i.kind === k) ? 'each' : 'general'])),
  );
  const [saving, setSaving] = useState(false);
  const field = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });

  const switchMode = (kind, mode) => {
    if (mode === modes[kind]) return;
    if (mode === 'each') {
      // pojedinačni popis kreće od upisanog broja i sati
      const n = Math.min(Math.max(Number(form[`${kind}_count`]) || 1, 1), 50);
      const hours = form[`${kind}_hours`];
      setItems([...items, ...Array.from({ length: n }, () => ({ kind, title: '', hours, difficulty: '' }))]);
    } else {
      const own = items.filter((i) => i.kind === kind);
      const hours = own.filter((i) => i.hours !== '').map((i) => Number(i.hours));
      setForm({
        ...form,
        [`${kind}_count`]: String(own.length),
        [`${kind}_hours`]: hours.length ? String(Math.round(average(hours) * 2) / 2) : '',
      });
      setItems(items.filter((i) => i.kind !== kind));
    }
    setModes({ ...modes, [kind]: mode });
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    const body = { ...form, items: items.filter((i) => modes[i.kind] === 'each') };
    // pojedinačne ocjene određuju broj i sate, pa se ukupni ne šalju
    for (const kind of Object.keys(ITEM_KINDS)) {
      if (modes[kind] === 'each') Object.assign(body, { [`${kind}_count`]: '', [`${kind}_hours`]: '' });
    }
    await onSave(body);
    setSaving(false);
  };

  const hoursLabel = form.topic === 'opcenito' ? 'Sati učenja za cijeli kolegij' : 'Sati pripreme';

  return (
    <form className="form review-form" onSubmit={submit}>
      <div className="form-row">
        <label>
          Tema
          <select {...field('topic')}>
            {Object.entries(TOPICS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Što točno (neobavezno)
          <input {...field('title')} maxLength={80} placeholder="npr. 2. labos, 1. međuispit" />
        </label>
      </div>

      <div className="form-row">
        <label>
          {hoursLabel}
          <input type="number" min="0" max="500" step="0.5" placeholder="npr. 6" {...field('hours')} />
        </label>
        <label>
          Treba li se pripremati?
          <select {...field('preparation')}>
            <option value="">Bez odgovora</option>
            {Object.entries(PREPARATION).map(([value, p]) => (
              <option key={value} value={value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset className="star-input">
        <legend>Težina</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            className={Number(form.difficulty) >= n ? 'on' : ''}
            aria-label={`Težina ${n} od 5`}
            aria-pressed={Number(form.difficulty) === n}
            onClick={() => setForm({ ...form, difficulty: Number(form.difficulty) === n ? '' : String(n) })}
          >
            ★
          </button>
        ))}
        <span className="muted small">{form.difficulty ? `${form.difficulty} od 5` : 'bez ocjene'}</span>
      </fieldset>

      <h4 className="section-title">O kolegiju (neobavezno)</h4>
      {Object.entries(ITEM_KINDS).map(([kind, cfg]) => (
        <ItemsField
          key={kind}
          kind={kind}
          cfg={cfg}
          mode={modes[kind]}
          onMode={(mode) => switchMode(kind, mode)}
          field={field}
          items={items}
          setItems={setItems}
        />
      ))}
      <div className="form-row">
        <label>
          Priprema za predavanja
          <select {...field('lecture_prep')}>
            <option value="">Bez odgovora</option>
            {Object.entries(PREPARATION).map(([value, p]) => (
              <option key={value} value={value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sati pripreme tjedno
          <input
            type="number"
            min="0"
            max="40"
            step="0.5"
            placeholder={form.lecture_prep === 'ne' ? 'nije potrebno' : 'npr. 1'}
            disabled={form.lecture_prep === 'ne'}
            {...field('lecture_hours')}
          />
        </label>
      </div>

      <label>
        Osvrt
        <textarea
          rows={4}
          maxLength={2000}
          placeholder="Što je bilo teško, na što paziti, kako se najbolje pripremiti…"
          {...field('comment')}
        />
      </label>
      <label>
        Potpis (neobavezno)
        <input {...field('author')} maxLength={60} placeholder="Anonimno" autoComplete="off" />
      </label>

      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Odustani
        </button>
        <button className="btn" disabled={saving}>
          {saving ? 'Spremanje…' : isNew ? 'Objavi osvrt' : 'Spremi izmjene'}
        </button>
      </div>
    </form>
  );
}

function ItemsField({ kind, cfg, mode, onMode, field, items, setItems }) {
  const own = items.map((item, index) => ({ item, index })).filter(({ item }) => item.kind === kind);
  const change = (index, key, value) => setItems(items.map((it, i) => (i === index ? { ...it, [key]: value } : it)));

  return (
    <div className="items-field">
      <div className="items-head">
        <strong>{cfg.title}</strong>
        <div className="segmented segmented-small" role="tablist" aria-label={`Ocjena: ${cfg.title}`}>
          {[
            ['general', 'Generalno'],
            ['each', 'Individualno'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              className={mode === value ? 'on' : ''}
              onClick={() => onMode(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'general' ? (
        <div className="form-row">
          <label>
            {cfg.count}
            <input type="number" min="0" max="50" step="1" placeholder={cfg.countPlaceholder} {...field(`${kind}_count`)} />
          </label>
          <label>
            {cfg.hours}
            <input type="number" min="0" max="100" step="0.5" placeholder={cfg.hoursPlaceholder} {...field(`${kind}_hours`)} />
          </label>
        </div>
      ) : (
        <>
          <ul className="item-rows">
            {own.map(({ item, index }, n) => (
              <li key={index} className="item-row">
                <input
                  aria-label={`Naziv: ${cfg.name(n + 1)}`}
                  placeholder={cfg.name(n + 1)}
                  maxLength={60}
                  value={item.title}
                  onChange={(e) => change(index, 'title', e.target.value)}
                />
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  aria-label={`Sati pripreme: ${cfg.name(n + 1)}`}
                  placeholder="sati"
                  value={item.hours}
                  onChange={(e) => change(index, 'hours', e.target.value)}
                />
                <span className="mini-stars" role="group" aria-label={`Težina: ${cfg.name(n + 1)}`}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      className={Number(item.difficulty) >= star ? 'on' : ''}
                      aria-label={`Težina ${star} od 5`}
                      aria-pressed={Number(item.difficulty) === star}
                      onClick={() => change(index, 'difficulty', Number(item.difficulty) === star ? '' : star)}
                    >
                      ★
                    </button>
                  ))}
                </span>
                <button
                  type="button"
                  className="icon-btn small"
                  aria-label={`Ukloni: ${cfg.name(n + 1)}`}
                  onClick={() => setItems(items.filter((_, i) => i !== index))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn btn-ghost small"
            disabled={own.length >= 50}
            onClick={() => setItems([...items, { kind, title: '', hours: '', difficulty: '' }])}
          >
            {cfg.add}
          </button>
        </>
      )}
    </div>
  );
}
