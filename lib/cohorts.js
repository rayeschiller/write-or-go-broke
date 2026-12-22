import {FOUNDING, NOVEMBER, JANUARY} from '../public/cohorts.js';
export {COHORTS, FOUNDING, NOVEMBER, JANUARY, cohortQuery} from '../public/cohorts.js';

export const NOVEMBER_SCHEDULE = Object.freeze({startDate: '2026-11-22', timezone: 'America/Los_Angeles'});
export const JANUARY_SCHEDULE = Object.freeze({startDate: '2027-01-01', timezone: 'America/Los_Angeles'});
export const schedules = Object.freeze({[NOVEMBER]: NOVEMBER_SCHEDULE, [JANUARY]: JANUARY_SCHEDULE});

// A renewal points at the original account, even after several rounds.
// November renewals used the legacy foundingSignupCreatedAt field.
export function accountLink(signup, cohort) {
  if (signup.source !== 'returning') return {cohort, createdAt: signup.createdAt};
  if (cohort === NOVEMBER) return {cohort: FOUNDING, createdAt: signup.foundingSignupCreatedAt};
  return {cohort: signup.accountCohort, createdAt: signup.accountSignupCreatedAt};
}

// Founding payments predate signupCreatedAt. Later payments must identify
// the exact signup, including November members on a founding login.
export function paymentMatches(signup, payment, cohort) {
  if (!signup?.createdAt || !payment) return false;
  if (cohort === FOUNDING && !payment.signupCreatedAt) {
    return !payment.enrolledAt || Date.parse(payment.enrolledAt) >= Date.parse(signup.createdAt);
  }
  return payment.signupCreatedAt === signup.createdAt;
}

export function signupPath(id, cohort = FOUNDING) {
  return signupPrefix(cohort) + id + '.json';
}

export function paymentPath(id, cohort = FOUNDING) {
  return paymentPrefix(cohort) + id + '.json';
}

export function signupPrefix(cohort) {
  return cohort === FOUNDING ? 'signups/' : 'cohorts/' + cohort + '/signups/';
}

export function paymentPrefix(cohort) {
  return cohort === FOUNDING ? 'payments/' : 'cohorts/' + cohort + '/payments/';
}
