import {FOUNDING, JANUARY, NOVEMBER} from './cohorts.js';
import {read} from './store.js';

// Renewals keep their existing opt-out or evening-only choice until changed.
// New writers have cohort-specific account IDs and no November preference.
export async function readPreferences(cohort, id) {
  const current = await read('preferences/' + cohort + '/' + id + '.json');
  if (current || cohort !== JANUARY) return current;
  const november = await read('preferences/' + NOVEMBER + '/' + id + '.json');
  return november ?? read('preferences/' + FOUNDING + '/' + id + '.json');
}
