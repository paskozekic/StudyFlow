export const TYPE_LABELS = {
  ispit: 'Ispit',
  kolokvij: 'Kolokvij / međuispit',
  zadaca: 'Zadaća',
  laboratorij: 'Laboratorijska vježba',
  projekt: 'Projekt',
  seminar: 'Seminar / prezentacija',
  ostalo: 'Ostalo',
};

/** Aktivnost pripreme ovisi o vrsti obveze, a svaka ima svoju boju u kalendaru. */
export const ACTIVITIES = {
  ucenje: { label: 'Učenje', color: '#2E9E5B' },
  zadaci: { label: 'Rješavanje zadataka', color: '#ED7D31' },
  labos: { label: 'Priprema laboratorijske vježbe', color: '#13A3A8' },
  projekt: { label: 'Rad na projektu', color: '#C99A06' },
  seminar: { label: 'Priprema seminara', color: '#D0559A' },
  priprema: { label: 'Priprema', color: '#8D6E63' },
};
const TYPE_ACTIVITY = {
  ispit: 'ucenje',
  kolokvij: 'ucenje',
  zadaca: 'zadaci',
  laboratorij: 'labos',
  projekt: 'projekt',
  seminar: 'seminar',
  ostalo: 'priprema',
};
export const activityOf = (type) => ACTIVITIES[TYPE_ACTIVITY[type] ?? 'priprema'];
export const PRIORITY_LABELS = { 1: 'Nizak', 2: 'Srednji', 3: 'Visok' };
export const CATEGORY_LABELS = {
  predavanje: 'Predavanje',
  laboratorij: 'Laboratorij',
  ispit: 'Ispit',
  posao: 'Posao',
  obveza: 'Obveza',
  pauza: 'Pauza',
  put: 'Put',
  ostalo: 'Ostalo',
};

/** Je li za taj dan planirano više sati od dnevnog ograničenja iz profila. */
export function isOverLimit(profile, day, hours) {
  const [y, m, d] = day.split('-').map(Number);
  const weekend = [0, 6].includes(new Date(y, m - 1, d).getDay());
  const limit = weekend ? profile?.weekend_limit : profile?.weekday_limit;
  return Boolean(limit) && hours > limit + 1e-6;
}

export function OverLimit() {
  return (
    <span className="over-limit" title="Iznad dnevnog ograničenja iz profila kako bi se stiglo do roka">
      ⚠ iznad ograničenja
    </span>
  );
}

export function CourseDot({ color }) {
  return <span className="course-dot" style={{ background: color }} aria-hidden="true" />;
}

export function Loading() {
  return <p className="muted">Učitavanje…</p>;
}

export function ErrorMessage({ error }) {
  return <p className="error">Greška: {error.message}</p>;
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}
