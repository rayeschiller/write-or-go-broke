import {randomUUID} from 'node:crypto';
import {BlobPreconditionFailedError} from '@vercel/blob';
import {authenticated, body, json, sameOrigin} from '../lib/admin-auth.js';
import {JANUARY, schedules} from '../lib/cohorts.js';
import {challengeState} from '../lib/challenge.js';
import {documents, getStore} from '../lib/store.js';
import {readPreferences} from '../lib/preferences.js';
import {deliverEmail} from '../lib/reminders.js';
import {
  cohortEmail, cohortPayload, emailDays, saveCohortEmail, sender, testRecipient, validEmailEdit
} from '../lib/cohort-emails.js';

async function audience(cohort) {
  const people = await getStore().adminList(cohort, {includeCheckins:false});
  const enrolled = people.filter(p => p.paid && p.enrolled);
  const preferences = await Promise.all(enrolled.map(p => readPreferences(cohort, p.id)));
  const eligible = preferences.filter(pref => pref?.data.email !== false);
  return {
    eligible: eligible.length,
    eveningOnly: eligible.filter(pref => pref?.data.emailTiming === 'evening').length,
    awaitingEnrollment: people.filter(p => p.paid && !p.enrolled).length,
    pendingRenewals: people.filter(p => p.source === 'returning' && !p.enrolled).length
  };
}

async function scheduleItem(cohort, day, state) {
  const date = state.dates[day - 1];
  const [email, records] = await Promise.all([
    cohortEmail(cohort, day),
    date <= state.today ? documents('mail/' + cohort + '/' + date + '/', {dataOnly:true}) : []
  ]);
  const stats = {sent:0, pending:0, failed:0};
  for (const {data} of records) {
    if (data.cohortDay === day && Object.hasOwn(stats, data.status)) stats[data.status]++;
  }
  return {...email, date, past: date < state.today, stats};
}

export default async function handler(req, res) {
  if (!authenticated(req)) return json(res, 401, {error:'Admin sign-in required.'});
  const cohort = new URL(req.url, 'https://' + req.headers.host).searchParams.get('cohort');
  if (cohort !== JANUARY) return json(res, 400, {error:'Choose the January cohort.'});
  const state = challengeState(schedules[cohort]);
  const canTest = !!process.env.RESEND_API_KEY && (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === 'production');
  try {
    if (req.method === 'GET') {
      const [counts, emails] = await Promise.all([
        audience(cohort), Promise.all(emailDays.map(day => scheduleItem(cohort, day, state)))
      ]);
      return json(res, 200, {emails, counts, sender, testRecipient, canTest,
        configured: canTest && !!process.env.CRON_SECRET});
    }
    if (req.method !== 'POST') return json(res, 405, {error:'Use GET or POST.'});
    if (!sameOrigin(req)) return json(res, 403, {error:'Please use this website.'});
    let input;
    try { input = body(req); } catch { return json(res, 400, {error:'Invalid or oversized email.'}); }
    if (!input || !['save','test'].includes(input.action) || !validEmailEdit(input)) {
      return json(res, 400, {error:'Check the day, subject, message and email options.'});
    }
    if (input.action === 'test') {
      if (!canTest) return json(res, 503, {error:'Test emails are disabled in this environment.'});
      if (!await getStore().allowRequest('admin-email-test')) return json(res, 429, {error:'Too many tests. Try again later.'});
      const payload = cohortPayload(input, cohort, testRecipient, {
        test:true, checkedIn:input.checkedIn === true, leaders:['Sam', 'Jo', 'Taylor']
      });
      await deliverEmail(payload, 'wogb-cohort-test-' + randomUUID());
      return json(res, 200, {to:testRecipient});
    }
    if (state.dates[input.day - 1] < state.today) return json(res, 409, {error:'This send date has passed.'});
    const saved = await saveCohortEmail(cohort, input);
    if (saved) return json(res, 200, {email:saved});
  } catch (error) {
    if (!(error instanceof BlobPreconditionFailedError)) {
      console.error('Cohort email request failed:', error.name, error.providerStatus || '');
      return json(res, 503, {error:'Could not complete the email request. Please try again.'});
    }
  }
  return json(res, 409, {error:'This email changed in another tab. Refresh before editing it again.'});
}
