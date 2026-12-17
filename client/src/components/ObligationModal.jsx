import { useState } from 'react';
import { api } from '../api.js';
import { useApi } from '../useApi.js';
import { addDays, formatHours, plural, todayISO } from '../dates.js';
import { Loading, PRIORITY_LABELS, TYPE_LABELS, activityOf } from './common.jsx';
import Modal from './Modal.jsx';

export const COLORS = ['#2E75B6', '#ED7D31', '#70AD47', '#7B4FB8', '#C0392B', '#1F4E79', '#D4A017', '#16A085'];
const NEW_COURSE = 'new';
const formatNumber = (n) => String(n).replace('.', ',');

export default function ObligationModal({ obligation, dueDate, version, onChange, notify, onClose }) {
  const courses = useApi('/courses', version);
  const profile = useApi('/profile', version);
  const estimates = useApi('/estimates', version);
  const editing = Boolean(obligation);

  return (
    <Modal title={editing ? 'Uredi obvezu' : 'Nova obveza'} onClose={onClose}>
      {!courses.data || (profile.loading && !profile.data) || (estimates.loading && !estimates.data) ? (
        <Loading />
      ) : (
        <ObligationForm
          courses={courses.data}
          typePrefs={profile.data?.profile.types ?? {}}
          estimates={estimates.data?.courses ?? []}
          obligation={obligation}
          dueDate={dueDate}
          onChange={onChange}
          notify={notify}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function ObligationForm({ courses, typePrefs, estimates, obligation, dueDate, onChange, notify, onClose }) {
  const today = todayISO();
  const estimateFor = (courseId, type) => estimates.find((e) => e.course_id === Number(courseId))?.types[type] ?? null;
  // Sati iz profila za tu vrstu imaju prednost, zatim procjena po ECTS-u i osvrtima.
  const suggested = (courseId, type) => typePrefs[type]?.hours ?? estimateFor(courseId, type)?.hours ?? 10;
  const [form, setForm] = useState(() =>
    obligation
      ? { ...obligation, material: obligation.material ?? '' }
      : {
          course_id: courses[0]?.id ?? NEW_COURSE,
          title: '',
          type: 'ispit',
          due_date: dueDate ?? addDays(today, 14),
          effort_hours: suggested(courses[0]?.id, 'ispit'),
          priority: 2,
          material: '',
        },
  );
  const [newCourse, setNewCourse] = useState({ name: '', color: COLORS[courses.length % COLORS.length] });
  const [saving, setSaving] = useState(false);
  const [showMore] = useState(() => Boolean(obligation && (obligation.priority !== 2 || obligation.material)));

  const [hoursTouched, setHoursTouched] = useState(Boolean(obligation));

  const field = (key) => ({
    value: form[key],
    onChange: (e) => setForm({ ...form, [key]: e.target.value }),
  });

  // nova obveza dobiva predložene sate za kolegij i vrstu, dok ih student sam ne upiše
  const change = (patch) => {
    const next = { ...form, ...patch };
    setForm(hoursTouched ? next : { ...next, effort_hours: suggested(next.course_id, next.type) });
  };

  const estimate = form.course_id === NEW_COURSE ? null : estimateFor(form.course_id, form.type);
  const course = estimates.find((e) => e.course_id === Number(form.course_id));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      let courseId = form.course_id;
      if (courseId === NEW_COURSE) courseId = (await api.post('/courses', newCourse)).id;
      const body = {
        ...form,
        course_id: Number(courseId),
        effort_hours: Number(form.effort_hours),
        priority: Number(form.priority),
      };
      const result = obligation ? await api.put(`/obligations/${obligation.id}`, body) : await api.post('/obligations', body);
      const warning = result.warnings.find((w) => w.obligation_id === result.obligation.id);
      notify(
        warning
          ? `Spremljeno, ali do roka nedostaje ${formatHours(warning.unscheduled_hours)} slobodnog vremena.`
          : 'Spremljeno. Plan učenja je ažuriran.',
        warning ? 'warn' : 'info',
      );
      onChange();
      onClose();
    } catch (err) {
      notify(err.message, 'error');
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Obrisati obvezu „${obligation.title}”?`)) return;
    try {
      await api.del(`/obligations/${obligation.id}`);
      onChange();
      onClose();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <form className="form" onSubmit={save}>
      <label>
        Naziv obveze
        <input {...field('title')} placeholder="npr. Prvi kolokvij" required autoFocus />
      </label>

      <div className="form-row">
        <label>
          Kolegij
          <select value={form.course_id} onChange={(e) => change({ course_id: e.target.value })}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value={NEW_COURSE}>+ Novi kolegij…</option>
          </select>
        </label>
        <label>
          Vrsta obveze
          <select value={form.type} onChange={(e) => change({ type: e.target.value })}>
            {Object.entries(TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label} – {activityOf(value).label.toLowerCase()}
              </option>
            ))}
          </select>
        </label>
      </div>

      {String(form.course_id) === NEW_COURSE && (
        <div className="new-course">
          <label>
            Naziv novog kolegija
            <input
              value={newCourse.name}
              onChange={(e) => setNewCourse({ ...newCourse, name: e.target.value })}
              placeholder="npr. Matematika 2"
              required
            />
          </label>
          <label>
            Boja
            <input type="color" value={newCourse.color} onChange={(e) => setNewCourse({ ...newCourse, color: e.target.value })} />
          </label>
        </div>
      )}

      <div className="form-row">
        <label>
          Rok
          <input type="date" {...field('due_date')} min={obligation ? undefined : today} required />
        </label>
        <label>
          Procijenjeno vrijeme učenja (h)
          <input
            type="number"
            min="0.5"
            max="500"
            step="0.5"
            value={form.effort_hours}
            onChange={(e) => {
              setHoursTouched(true);
              setForm({ ...form, effort_hours: e.target.value });
            }}
            required
          />
        </label>
      </div>
      {estimate && (
        <p className="review-hint">
          <span>
            Procjena: oko {formatHours(estimate.hours)}
            {' ('}
            {[
              estimate.ects_hours !== null &&
                `${formatNumber(course.ects)} ECTS ≈ ${formatHours(course.self_study_hours)} samostalnog rada` +
                  (estimate.review_count > 0 ? `, po ECTS-u ${formatHours(estimate.ects_hours)}` : ''),
              estimate.review_count > 0 &&
                `${estimate.ects_hours !== null ? 'korigirano prema' : 'prema'} ${plural(estimate.review_count, 'osvrtu', 'osvrta', 'osvrta')}`,
            ]
              .filter(Boolean)
              .join(', ')}
            {')'}
          </span>
          {Number(form.effort_hours) !== estimate.hours && (
            <button
              type="button"
              className="btn btn-ghost small"
              onClick={() => {
                setHoursTouched(true);
                setForm({ ...form, effort_hours: estimate.hours });
              }}
            >
              Koristi
            </button>
          )}
        </p>
      )}

      <details className="more" open={showMore}>
        <summary>Dodatne postavke</summary>
        <label>
          Prioritet
          <select {...field('priority')}>
            {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Gradivo
          <textarea rows="2" {...field('material')} placeholder="npr. Poglavlja 1–5" />
        </label>
      </details>

      <div className="modal-actions">
        {obligation && (
          <button type="button" className="btn btn-danger" onClick={remove}>
            Obriši
          </button>
        )}
        <span className="spacer" />
        <button className="btn" disabled={saving}>
          {saving ? 'Spremanje…' : obligation ? 'Spremi' : 'Dodaj'}
        </button>
      </div>
    </form>
  );
}
