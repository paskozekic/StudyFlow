import { useState } from 'react';
import { formatDate, formatHours, timeOf, todayISO } from '../dates.js';
import { setSessionStatus } from '../sessionActions.js';
import { CourseDot, activityOf } from './common.jsx';
import Modal from './Modal.jsx';

const STATUS_TEXT = { planned: 'Planirano', done: 'Odrađeno', missed: 'Nije odrađeno – preraspoređeno' };

/** Jedan termin učenja: odrađeno ili nije odrađeno. */
export default function SessionModal({ session: s, onChange, notify, onClose }) {
  const [busy, setBusy] = useState(false);
  const canMark = s.date <= todayISO();

  const set = async (status) => {
    setBusy(true);
    if (await setSessionStatus(s, status, { notify, onChange })) onClose();
    else setBusy(false);
  };

  return (
    <Modal title={s.title} onClose={onClose}>
      <p className="session-meta">
        <CourseDot color={s.color} />
        {s.course_name}{' '}
        <span className="activity-tag" style={{ '--activity': activityOf(s.type).color }}>
          {activityOf(s.type).label}
        </span>
      </p>
      <p>
        <strong>{formatDate(s.date, { withWeekday: true })}</strong>
        <br />
        {timeOf(s.start_at)} – {timeOf(s.end_at)} · {formatHours(s.hours)}
      </p>
      <p className="muted small">{STATUS_TEXT[s.status]}</p>

      <div className="modal-actions">
        {!canMark && <span className="muted small">Termin je moguće označiti na dan učenja.</span>}
        {canMark && s.status === 'planned' && (
          <>
            <button className="btn btn-ghost" disabled={busy} onClick={() => set('missed')}>
              ✗ Nije odrađeno
            </button>
            <button className="btn btn-ok" disabled={busy} onClick={() => set('done')}>
              ✓ Odrađeno
            </button>
          </>
        )}
        {s.status === 'done' && (
          <button className="btn btn-ghost" disabled={busy} onClick={() => set('planned')}>
            Poništi
          </button>
        )}
        {s.status === 'missed' && (
          <button className="btn btn-ok" disabled={busy} onClick={() => set('done')}>
            Označi kao odrađeno
          </button>
        )}
      </div>
    </Modal>
  );
}
