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
  labos: { label: 'Priprema labosa', color: '#13A3A8' },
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
