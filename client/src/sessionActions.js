import { api } from './api.js';
import { formatHours, shortDay, timeOf } from './dates.js';

/**
 * Mijenja status termina. Za neodrađeni termin plan se na serveru odmah slaže iznova,
 * a korisnik dobiva poruku gdje je propušteno učenje premješteno.
 */
export async function setSessionStatus(session, status, { notify, onChange }) {
  try {
    const result = await api.patch(`/sessions/${session.id}`, { status });
    if (status === 'missed') {
      const where = result.next.map((s) => `${shortDay(s.date)} u ${timeOf(s.start_at)}`).join(', ');
      if (result.warning) {
        notify(
          `Plan je preraspoređen, ali do roka za „${session.title}” nedostaje ${formatHours(result.warning.unscheduled_hours)}. Dodaj slobodne termine.`,
          'warn',
        );
      } else {
        notify(where ? `Plan je preraspoređen. Sljedeći termini za „${session.title}”: ${where}.` : 'Plan je preraspoređen.');
      }
    }
    onChange();
    return true;
  } catch (e) {
    notify(e.message, 'error');
    return false;
  }
}
