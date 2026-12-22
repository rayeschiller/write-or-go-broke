import {FOUNDING, NOVEMBER, JANUARY, NOVEMBER_SCHEDULE, JANUARY_SCHEDULE, accountLink, paymentMatches, signupPath, paymentPath} from './cohorts.js';
import {payoutApplies} from './funding.js';
import {challengeState} from './challenge.js';
import {AccountError} from './participant-store.js';
import {getStore, read} from './store.js';

export function nextRegistrationOpen(now = new Date()) {
  return challengeState(NOVEMBER_SCHEDULE, now).phase === 'ended'
    && challengeState(JANUARY_SCHEDULE, now).phase === 'upcoming';
}

// Only the original login can claim a signup. A payment from a replaced
// signup must never confer access to the new writer's cohort.
export async function cohortMembership(person, cohort) {
  const [signup, payment] = await Promise.all([
    read(signupPath(person.id, cohort)),
    read(paymentPath(person.id, cohort))
  ]);
  const link = signup && accountLink(signup.data, cohort);
  const requested = Boolean(link && link.cohort === person.accountCohort && link.createdAt === person.createdAt);
  const paid = requested && payment?.data.paid === true
    && paymentMatches(signup.data, payment.data, cohort);
  return {
    requested, paid, enrolled: paid && payment.data.enrolled === true,
    signup: requested ? signup.data : null
  };
}

export async function personInCohort(person, cohort) {
  const membership = await cohortMembership(person, cohort);
  if (membership.enrolled) return {...membership.signup, id: person.id};
  throw new AccountError('Challenge enrollment required.', 403);
}

export async function nextStatus(person) {
  const [founding, november, january, payout] = await Promise.all([
    person.accountCohort === FOUNDING && cohortMembership(person, FOUNDING),
    person.accountCohort !== JANUARY && cohortMembership(person, NOVEMBER),
    cohortMembership(person, JANUARY),
    person.accountCohort !== JANUARY && read('payouts/' + NOVEMBER + '/' + person.id + '.json', {dataOnly:true})
  ]);
  const {requested, paid, enrolled} = january;
  const open = nextRegistrationOpen();
  return {
    requested, paid, enrolled, open,
    foundingEnrolled: Boolean(founding.enrolled),
    novemberEnrolled: Boolean(november.enrolled),
    novemberPaidBack: Boolean(november.enrolled && payoutApplies(payout?.data, november.signup.createdAt)),
    canJoin: open && Boolean(november.enrolled || founding.enrolled) && !requested
  };
}

export async function joinNext(person, rollover = false) {
  if (rollover !== false) throw new AccountError('January requires a new $150 Venmo payment.');
  const status = await nextStatus(person);
  if (status.requested) return status;
  if (!status.open) throw new AccountError('January registration is closed.', 409);
  if (!status.canJoin) throw new AccountError('Sign in with your founding or November cohort account to renew.', 403);

  const {name, email, phone, sms, socialProfile, createdAt, accountCohort} = person;
  await getStore().add({
    name, email, phone, sms, socialProfile, source: 'returning', rollover: false,
    accountCohort, accountSignupCreatedAt: createdAt, renewedFrom: status.novemberEnrolled ? NOVEMBER : FOUNDING
  }, JANUARY, person.id);
  const saved = await nextStatus(person);
  if (!saved.requested) throw new AccountError('This signup needs an update from Raye before you can join.', 409);
  return saved;
}
