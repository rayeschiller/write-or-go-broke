import {mock} from 'node:test';
import assert from 'node:assert/strict';
import {db, save} from './cohort-fixture.mjs';
import {JANUARY, NOVEMBER, signupPath, paymentPath} from '../lib/cohorts.js';
import {issueSession, sessionCookie} from '../lib/admin-auth.js';
import {addDays} from '../lib/challenge.js';

const {default:handler} = await import('../api/admin-cohort-emails.js');
const {runCohortReminders, reminderIdentity} = await import('../lib/reminders.js');
const {cohortEmail, cohortPayload, currentLeaders} = await import('../lib/cohort-emails.js');
mock.timers.enable({apis:['Date'], now:Date.parse('2026-12-30T16:00:00Z')});
const createdAt = '2026-12-23T01:00:00Z';
function writer(id, flags = {}) {
  save(signupPath(id, JANUARY), {createdAt, name:id, email:id + '@example.invalid'});
  save(paymentPath(id, JANUARY), {signupCreatedAt:createdAt, paid:true, enrolled:true, ...flags});
}
writer('early');
writer('regular');
writer('evening');
writer('optout');
writer('awaiting', {enrolled:false});
writer('unpaid', {paid:false});
writer('stale', {signupCreatedAt:'old'});
save('preferences/'+NOVEMBER+'/optout.json', {email:false});
save('preferences/'+JANUARY+'/evening.json', {email:true, emailTiming:'evening'});
const dateFor = day => addDays('2027-01-01', day - 1);
function checkIn(id, day) {
  const date = dateFor(day);
  save('checkins/'+JANUARY+'/'+id+'/'+date+'.json', {signupId:id, signupCreatedAt:createdAt, date});
}
const host = 'write.rayeschiller.com';
async function admin(data, overrides = {}, cohort = JANUARY) {
  const headers = {cookie:sessionCookie(issueSession()), host, origin:'https://' + host, 'content-type':'application/json', ...overrides};
  const req = {headers, url:'/api/admin-cohort-emails?cohort='+cohort, method:data ? 'POST' : 'GET', body:data};
  const res = {setHeader(){}, status(code){this.code=code;return this;}, json(data){this.data=data;}};
  await handler(req,res);
  return res;
}
const outgoing = [];
let failOnce = false;
globalThis.fetch = async (url, options) => {
  assert.equal(url, 'https://api.resend.com/emails');
  const payload = JSON.parse(options.body);
  outgoing.push({payload, key:options.headers['Idempotency-Key']});
  if (failOnce) { failOnce = false; return Response.json({message:'Simulated failure'}, {status:503}); }
  return Response.json({id:'test-' + outgoing.length});
};
process.env.RESEND_API_KEY = 'testing-only';
process.env.REMINDER_FROM = 'normal@example.invalid';
process.env.REMINDER_REPLY_TO = 'normal-reply@example.invalid';
process.env.CRON_SECRET = 'local-only';
process.env.VERCEL_ENV = 'production';
const hello = 'hello@rayeschiller.com';
const sender = 'Raye Schiller <' + hello + '>';
const days = [1,7,15,23,30];
assert.equal((await admin(null, {cookie:''})).code,401);
assert.equal((await admin(null, {}, NOVEMBER)).code,400);
assert.equal(await cohortEmail(NOVEMBER, 1),null);
const page = await admin();
assert.equal(page.code,200);
assert.equal(page.data.sender,hello);
assert.equal(page.data.configured,true);
assert.deepEqual(page.data.counts,{eligible:3,eveningOnly:1,awaitingEnrollment:1,pendingRenewals:0});
assert.deepEqual(page.data.emails.map(e=>e.date),days.map(dateFor));
assert.doesNotMatch(JSON.stringify(page.data),/example\.invalid|public humiliation/);
for (const email of page.data.emails) {
  assert.ok(email.enabled && !email.includeLeaders && !email.past);
  const payload = cohortPayload(email, JANUARY, 'one@example.invalid');
  assert.equal(payload.from, sender);
  assert.equal(payload.reply_to, hello);
  assert.ok(payload.text.includes('Raye xx'));
  assert.ok(payload.html.includes('cohort=january-2027'));
  assert.doesNotMatch(payload.text,/\[|\]/);
}
const first = page.data.emails[0];
const input = {action:'save', ...first, expectedVersion:first.version, subject:'custom kickoff', enabled:false};
assert.equal((await admin(input, {origin:'https://example.invalid'})).code,403);
for (const invalid of [{subject:'line\nheader'}, {day:3}, {body:''}, {body:'x'.repeat(5000)},
  {includeLeaders:true}, {enabled:'true'}, {action:'send'}]) {
  assert.equal((await admin({...input,...invalid})).code,400);
}
const saved = await admin(input);
assert.equal(saved.code,200);
assert.equal((await admin(input)).code,409);
assert.equal((await admin()).data.emails[0].enabled,false);
assert.equal(outgoing.length,0);
const test = await admin({...input, action:'test', to:'elsewhere@example.invalid', from:'elsewhere@example.invalid'});
assert.equal(test.code,200);
assert.equal(outgoing.length,1);
assert.deepEqual(outgoing[0].payload.to,['rayeschiller@gmail.com']);
assert.equal(outgoing[0].payload.from,sender);
assert.equal(outgoing[0].payload.subject,'[Test] custom kickoff');
outgoing.length = 0;
const run = (day, slot, extra = {}) => {
  const now = new Date(dateFor(day) + (slot === 'am' ? 'T09:00:00-08:00' : 'T19:00:00-08:00'));
  mock.timers.setTime(now.getTime());
  return runCohortReminders({cohort:JANUARY, now, ...extra});
};
checkIn('early',1);
const before = db.size;
const paused = await run(1,'am',{dryRun:true});
assert.equal(paused.eligible,1);
assert.equal(paused.cohortEmails,undefined);
assert.equal(db.size,before);
assert.equal(outgoing.length,0);
assert.equal((await admin({...input, enabled:true, expectedVersion:saved.data.email.version})).code,200);
assert.equal((await run(1,'am',{dryRun:true})).cohortEmails,2);
process.env.VERCEL_ENV = 'preview';
assert.ok((await run(1,'am')).skipped);
assert.equal((await admin({...input,action:'test'})).code,503);
process.env.VERCEL_ENV = 'production';
assert.equal(outgoing.length,0);

// Simulate every slot, including a checked-in morning writer, evening-only
// delivery, preference inheritance and a duplicate cron invocation.
for (let day=1; day<=30; day++) {
  checkIn('early',day);
  checkIn('evening',day);
  const start = outgoing.length;
  const am = await run(day,'am');
  const morning = outgoing.slice(start);
  const again = await run(day,'am');
  assert.equal(again.sent,0);
  const pm = await run(day,'pm');
  const evening = outgoing.slice(start + morning.length);
  assert.ok(am.ok && pm.ok);
  assert.equal((await run(day,'pm')).sent,0);
  const daily = outgoing.slice(start);
  const emails = daily.filter(m=>m.payload.from === sender);
  const regular = daily.filter(m=>m.payload.from !== sender);
  if (days.includes(day)) {
    assert.deepEqual(emails.map(m=>m.payload.to[0]).sort(),['early@example.invalid','evening@example.invalid','regular@example.invalid']);
    assert.equal(morning.filter(m=>m.payload.from === sender).length,day === 30 ? 0 : 2);
    assert.equal(evening.filter(m=>m.payload.from === sender).length,day === 30 ? 3 : 1);
    assert.equal(regular.length,1);
    const expected = day === 1 ? 'custom kickoff' : page.data.emails.find(e=>e.day===day).subject;
    for (const {payload} of emails) {
      assert.equal(payload.subject,expected);
      assert.equal(payload.reply_to,hello);
      assert.equal(payload.to.length,1);
      if (day === 30) {
        for (const body of [payload.text,payload.html]) {
          assert.equal(body.includes('last check-in'),payload.to[0] === 'regular@example.invalid');
          assert.ok(body.includes('thank you for being part of this'));
        }
      }
    }
  } else {
    assert.equal(emails.length,0);
    assert.equal(regular.length,2);
  }
  for (const {payload} of regular) {
    assert.equal(payload.from,process.env.REMINDER_FROM);
    assert.equal(payload.reply_to,process.env.REMINDER_REPLY_TO);
    assert.deepEqual(payload.to,['regular@example.invalid']);
  }
}
assert.equal(new Set(outgoing.map(m=>m.key)).size,outgoing.length);
assert.ok((await admin()).data.emails.every(email=>email.stats.sent===3 && !email.stats.failed));
assert.equal((await admin(input)).code,409);
assert.ok((await run(31,'am')).skipped);

// The leaderboard is optional and only includes enrolled writers in the current round.
const participants = ['Jess','Ari','Bea','Charlie','Alex'].map(id=>({id,name:id,createdAt,paid:true,enrolled:id!=='Alex'}));
const checks = ['Jess','Charlie','Alex'].map(signupId=>({signupId,signupCreatedAt:createdAt,date:dateFor(1)}));
assert.deepEqual(currentLeaders(participants,checks,{startDate:dateFor(1),timezone:'America/Los_Angeles'},
  {dates:[dateFor(1),dateFor(2)], today:dateFor(2)}), ['Charlie','Jess','Ari']);

// A provider retry must reuse the attempted message and key even after an edit.
const firstPath = reminderIdentity(dateFor(1), {id:'regular',createdAt}, 'morning', JANUARY).path;
db.delete(firstPath);
failOnce=true;
assert.equal((await run(1,'am')).failed,1);
assert.equal((await admin()).data.emails[0].stats.failed,1);
const attempt = outgoing.at(-1);
const old = (await admin()).data.emails[0];
assert.equal((await admin({...input, enabled:true, expectedVersion:old.version, subject:'Edited after attempt'})).code,200);
assert.equal((await run(1,'am')).sent,1);
assert.deepEqual(outgoing.at(-1),attempt);
assert.equal(db.get(firstPath).data.payload,undefined);
