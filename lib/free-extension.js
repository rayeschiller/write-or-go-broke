import {DURATION, addDays} from './challenge.js';
import {NOVEMBER, NOVEMBER_SCHEDULE, JANUARY_SCHEDULE} from './cohorts.js';

// The gap between the two paid rounds uses November's membership and Pacific clock.
const dates = [];
for (let date = addDays(NOVEMBER_SCHEDULE.startDate, DURATION);
  date < JANUARY_SCHEDULE.startDate; date = addDays(date, 1)) dates.push(date);
Object.freeze(dates);

export function extensionState(cohort, today) {
  if (cohort !== NOVEMBER || !today || today < dates[0]) return null;
  const day = dates.indexOf(today) + 1;
  return {dates, active: day > 0, day: day || null};
}

export function isFreeDay(cohort, date) {
  return cohort === NOVEMBER && dates.includes(date);
}

// The ledger and paid-round admin reports only read the original checkins prefix.
export function checkinPrefix(cohort, date) {
  const prefix = isFreeDay(cohort, date) ? 'free-checkins/' : 'checkins/';
  return prefix + cohort + '/';
}

export function checkinPath(cohort, id, date) {
  return checkinPrefix(cohort, date) + id + '/' + date + '.json';
}

export function extensionProgress(records, checks, free, today) {
  const completed = new Set(checks.map(c => c.signupId + ':' + c.date));
  return records.map(p => {
    const days = free.dates.map(date => completed.has(p.id + ':' + date));
    const written = days.filter(Boolean).length;
    return {id:p.id, days, written, total:p.written + written, todayCompleted:completed.has(p.id + ':' + today)};
  }).sort((a,b) => b.total - a.total || b.written - a.written || a.id.localeCompare(b.id));
}
