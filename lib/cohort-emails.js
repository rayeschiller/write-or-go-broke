import {put} from '@vercel/blob';
import {JANUARY} from './cohorts.js';
import {localDate} from './challenge.js';
import {balances, settleDay} from './ledger.js';
import {read} from './store.js';
import {emailContent} from '../public/admin/email-content.js';

export const sender = 'hello@rayeschiller.com';
export const testRecipient = 'rayeschiller@gmail.com';

// This copy is specific to the New Year round. Never reuse it for other cohorts.
const januaryEmails = [
  {
    day: 1, title: 'Kickoff', subject: 'happy new year bb!! let’s write',
    body: `hello friends!!

I’m SO excited to be doing this with you guys.

For the next 30 days we’re going to write standup for at least 10 minutes a day.

A couple reminders!

- Working on old jokes counts.
- Writing something absolutely terrible counts.
- You have to [check in here] before midnight Pacific every day to keep your $5.

If you need a writing prompt today — what's something you told yourself you were going to leave in 2026 that you've already done this morning?

happy writing!!

Raye xx`
  },
  {
    day: 7, title: 'Week one', subject: 'one week in!! how are we doing??',
    body: `hi bbs!

we’re a week into writing together!!

I’m curious, has anyone tried anything they wrote this week onstage yet??

Did it work? Did it bomb? I’m equally interested in both outcomes.

Also if you’ve missed a day or two (or six) PLEASE don’t let that stop you from writing today. You still have so much time to get something out of this.

[Go get your 10 minutes in!]

Raye xx`
  },
  {
    day: 15, title: 'Midpoint', subject: 'halfway through!!',
    body: `hello friends!

congrats on making it to the halfway point!!

I’m genuinely curious how you guys are feeling.

Are you writing more than you were before we started? Is there anything you’re doing differently? Have you developed a deeply personal rivalry with someone on the leaderboard you've never met?

I personally find seeing everyone else writing SO motivating.

Would love any notes/comments/feedback on how this is going for you. Just reply to this email!

[See how everyone's doing ↗]

Raye xx`
  },
  {
    day: 23, title: 'Final week', subject: 'ok guys we’re in the home stretch',
    body: `one week left after today!!

I have a little assignment for you if you want it.

Go back through everything you’ve written over the last three weeks and find something you wrote down, thought “there’s something there” and then proceeded to do absolutely nothing with.

Spend your 10 minutes on that today.

Bonus points if you take it to a mic this week.

Also some of you are VERY close on that [leaderboard] 👀

Raye xx`
  },
  {
    day: 30, title: 'We did it!', subject: 'YOU GUYS!! WE DID IT!!',
    body: `holy shit we made it to day 30!!

First of all, thank you so much for doing this with me. I genuinely cannot tell you how much more motivated I am to write knowing you guys are doing it too.

Whether you wrote all 30 days or considerably fewer, I hope you have some jokes in your notes app that didn't exist a month ago.

If you haven't checked in today yet, you have until midnight Pacific to [get your last check-in in!]

Once the challenge closes I'll send everyone their money back based on their final balance on the leaderboard.

And I would LOVE to hear from you guys. Did you get any new material out of this? Would you do it again? Anything you'd change?

Seriously, thank you for being part of this.

Raye xx`
  }
];

export const emailDays = januaryEmails.map(email => email.day);
const path = (cohort, day) => 'cohort-emails/' + cohort + '/' + day + '.json';

export async function cohortEmail(cohort, day) {
  if (cohort !== JANUARY || !emailDays.includes(day)) return null;
  const saved = await read(path(cohort, day));
  const original = januaryEmails.find(item => item.day === day);
  return {...original, enabled: true, includeLeaders: false, ...saved?.data, version: saved?.etag ?? null};
}

export function validEmailEdit({day, subject, body, enabled, includeLeaders}) {
  return emailDays.includes(day) && typeof subject === 'string' && subject.trim() && subject.length <= 150 &&
    !/[\r\n\0]/.test(subject) && typeof body === 'string' && body.trim() && body.length <= 4000 &&
    typeof enabled === 'boolean' && typeof includeLeaders === 'boolean' &&
    (!includeLeaders || day === 15 || day === 30);
}

export async function saveCohortEmail(cohort, edit) {
  const current = await cohortEmail(cohort, edit.day);
  if (!current || current.version !== edit.expectedVersion) return null;
  const changes = {
    subject: edit.subject.trim(), body: edit.body.trim(), enabled: edit.enabled, includeLeaders: edit.includeLeaders
  };
  const saved = await put(path(cohort, edit.day), JSON.stringify(changes), {
    access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60,
    ...(current.version ? {ifMatch: current.version} : {allowOverwrite: false})
  });
  return {...current, ...changes, version: saved.etag};
}

// Use the same ordering as the live scoreboard, without settling or writing any ledger entries.
export function currentLeaders(people, checks, schedule, state) {
  const writers = people.filter(p => p.paid && p.enrolled).map(p => ({
    ...p, eligibleFrom: [schedule.startDate, localDate(new Date(p.enrolledAt || p.createdAt), schedule.timezone)].sort().at(-1)
  }));
  const versions = new Map(writers.map(p => [p.id, p.createdAt]));
  const valid = checks.filter(c => c.completed !== false && versions.get(c.signupId) === c.signupCreatedAt &&
    state.dates.includes(c.date) && c.date <= state.today);
  const days = state.dates.filter(date => date < state.today).map(date => settleDay(date, writers, valid));
  return balances(writers, valid, days, state.dates, state.today).slice(0, 3).map(p => p.name);
}

export function cohortPayload(email, cohort, recipient, options = {}) {
  const {html, text} = emailContent(email, cohort, options);
  return {
    from: 'Raye Schiller <' + sender + '>', reply_to: sender, to: [recipient],
    subject: (options.test ? '[Test] ' : '') + email.subject, text,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
      <body style="background:#fff9f2;margin:0;padding:24px 12px">${html}</body></html>`
  };
}
