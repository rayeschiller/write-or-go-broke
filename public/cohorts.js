export const FOUNDING = 'founding-cohort';
export const NOVEMBER = 'november-2026';
export const JANUARY = 'january-2027';
export const COHORTS = Object.freeze([FOUNDING, NOVEMBER, JANUARY]);

export function cohortQuery(cohort) {
  return cohort === FOUNDING ? '' : '?cohort=' + cohort;
}

export function selectedCohort(params, fallback = FOUNDING) {
  const cohort = params.get('cohort') ?? fallback;
  if (!COHORTS.includes(cohort)) throw Error('Unknown cohort.');
  return cohort;
}
