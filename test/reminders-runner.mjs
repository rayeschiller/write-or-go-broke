import {mock} from 'node:test';
import assert from 'node:assert/strict';
import {FOUNDING,NOVEMBER,NOVEMBER_SCHEDULE,JANUARY,JANUARY_SCHEDULE,signupPath,paymentPath} from '../lib/cohorts.js';

const records=new Map(),messages=[],listed=[],written=[];
let version=0,failProvider=false,changeAfterPreparation=null,failFounding=false;
class BlobPreconditionFailedError extends Error{}
const save=(path,data)=>{const record={data,etag:String(++version)};records.set(path,record);return record;};
const person=(id,overrides={})=>({id,email:id+'@example.invalid',createdAt:'2026-10-19T00:00:00Z',paid:true,enrolled:true,...overrides});
const people=[person('returning'),person('new'),person('done'),person('optout'),person('evening'),person('unpaid',{paid:false}),person('unenrolled',{enrolled:false})];
for(const p of people){save(signupPath(p.id,NOVEMBER),p);save(paymentPath(p.id,NOVEMBER),{signupCreatedAt:p.createdAt,paid:p.paid,enrolled:p.enrolled});}
save('preferences/'+NOVEMBER+'/optout.json',{email:false});
save('preferences/'+NOVEMBER+'/evening.json',{email:true,emailTiming:'evening'});
save('checkins/'+NOVEMBER+'/done/2026-11-24.json',{signupId:'done',signupCreatedAt:people[2].createdAt,date:'2026-11-24'});
// A founding check-in must not suppress a reminder in the new challenge.
save('checkins/'+FOUNDING+'/returning/2026-11-24.json',{signupId:'returning',signupCreatedAt:people[0].createdAt,date:'2026-11-24'});
// Old signup incarnations must not count as a current check-in.
save('checkins/'+NOVEMBER+'/new/2026-11-24.json',{signupId:'new',signupCreatedAt:'2025-01-01T00:00:00Z',date:'2026-11-24'});
mock.module('../lib/participant-store.js',{namedExports:{settings:async cohort=>{
 assert.ok([FOUNDING,NOVEMBER,JANUARY].includes(cohort),'schedule must be explicitly scoped');
 if(cohort===FOUNDING&&failFounding)throw Error('Storage unavailable');
 return cohort===JANUARY?JANUARY_SCHEDULE:cohort===NOVEMBER?NOVEMBER_SCHEDULE:{startDate:'2026-10-19',timezone:'America/Los_Angeles'};
}}});
mock.module('../lib/store.js',{namedExports:{
 read:async path=>records.get(path)||null,
 documents:async prefix=>[...records].filter(([path])=>path.startsWith(prefix)).map(([,record])=>record),
 getStore:()=>({adminList:async cohort=>{listed.push(cohort);return cohort===FOUNDING?[person('founder')]:people;}}),
}});
mock.module('@vercel/blob',{namedExports:{BlobPreconditionFailedError,put:async(path,raw,options)=>{
 const previous=records.get(path);
 if((previous&&options.allowOverwrite===false)||(options.ifMatch&&previous?.etag!==options.ifMatch))throw new BlobPreconditionFailedError();
 written.push(path);const result=save(path,JSON.parse(raw));
 if(changeAfterPreparation&&result.data.status==='pending')changeAfterPreparation(path);
 return result;
}}});
globalThis.fetch=async(url,options)=>{
 assert.equal(url,'https://api.resend.com/emails');
 if(failProvider)return Response.json({message:'Temporary failure'},{status:503});
 messages.push({payload:JSON.parse(options.body),key:options.headers['Idempotency-Key']});
 return Response.json({id:'email-'+messages.length});
};
process.env.RESEND_API_KEY='test-only';process.env.REMINDER_FROM='writer@example.invalid';
const {runReminders,runCohortReminders,reminderIdentity,reminderWindow}=await import('../lib/reminders.js');
const morning=new Date('2026-11-24T17:00:00Z'),evening=new Date('2026-11-25T03:00:00Z');
const dry=await runReminders({now:morning,dryRun:true});
assert.equal(dry.ok,true);assert.equal(dry.cohorts[0].phase,'ended');assert.equal(dry.cohorts[1].eligible,2);
assert.equal(messages.length,0);assert.equal(written.length,0);
const first=await runReminders({now:morning});
assert.equal(first.cohorts[1].sent,2);assert.deepEqual(new Set(listed),new Set([NOVEMBER]));
assert.deepEqual(messages.map(m=>m.payload.to[0]),['returning@example.invalid','new@example.invalid']);
for(const {payload,key} of messages){
 assert.match(payload.text,/https:\/\/write\.rayeschiller\.com\/challenge\?cohort=november-2026/);
 assert.match(payload.html,/href="https:\/\/write\.rayeschiller\.com\/cohort\?cohort=november-2026"/);
 assert.ok(key.includes(NOVEMBER));
}
assert.ok(written.every(path=>path.startsWith('mail/'+NOVEMBER+'/')));
assert.equal((await runReminders({now:morning})).cohorts[1].alreadySent,2);assert.equal(messages.length,2);
assert.equal((await runReminders({now:evening})).cohorts[1].sent,3);assert.equal(messages.length,5);
// Original identities remain stable; the same returning signup cannot collide across cohorts.
const old=reminderIdentity('2026-11-24',people[0],'evening');
assert.equal(old.path,'mail/founding-cohort/2026-11-24/returning.json');
assert.equal(old.idempotencyKey,'wogb-reminder-2026-11-24-returning-20261019000000');
assert.notEqual(old.idempotencyKey,reminderIdentity('2026-11-24',people[0],'evening',NOVEMBER).idempotencyKey);
// A check-in or opt-out during execution still suppresses delivery.
changeAfterPreparation=path=>{
 if(path.endsWith('/returning.json'))save('checkins/'+NOVEMBER+'/returning/2026-11-25.json',{signupCreatedAt:people[0].createdAt,completed:true});
 if(path.endsWith('/new.json'))save('preferences/'+NOVEMBER+'/new.json',{email:false});
};
const changed=await runCohortReminders({cohort:NOVEMBER,now:new Date('2026-11-25T17:00:00Z')});
assert.equal(changed.sent,1);assert.equal(messages.at(-1).payload.to[0],'done@example.invalid');
changeAfterPreparation=null;
// Failed delivery remains retryable with the same identity; dry runs never send.
failProvider=true;
const failed=await runCohortReminders({cohort:NOVEMBER,now:new Date('2026-11-26T17:00:00Z')});
assert.equal(failed.ok,false);assert.ok(failed.failed>0);
failProvider=false;
const retried=await runCohortReminders({cohort:NOVEMBER,now:new Date('2026-11-26T17:00:00Z')});
assert.equal(retried.sent,failed.failed);
// One cohort failing must not prevent the other from being processed.
failFounding=true;
const partial=await runReminders({now:morning,dryRun:true});assert.equal(partial.ok,false);assert.equal(partial.cohorts[1].ok,true);
assert.equal(reminderWindow(NOVEMBER_SCHEDULE,new Date('2026-11-21T17:00:00Z')).due,false);
assert.equal(reminderWindow(NOVEMBER_SCHEDULE,new Date('2026-12-22T17:00:00Z'),NOVEMBER).due,true);
assert.equal(reminderWindow(NOVEMBER_SCHEDULE,new Date('2026-11-24T18:00:00Z')).due,false);
assert.equal(reminderWindow({startDate:'2026-10-19',timezone:'America/Los_Angeles'},new Date('2026-10-20T16:00:00Z')).slot,'morning');

// Historical founding jobs still use the original records and links.
failFounding=false;
const founder=person('founder');save(signupPath(founder.id),founder);save(paymentPath(founder.id),{paid:true,enrolled:true});
const historical=await runReminders({now:new Date('2026-10-20T16:00:00Z')});
assert.equal(historical.cohorts[0].sent,1);assert.equal(historical.cohorts[1].phase,'upcoming');
assert.equal(messages.at(-1).payload.to[0],'founder@example.invalid');
assert.match(messages.at(-1).payload.html,/href="https:\/\/write\.rayeschiller\.com\/challenge"/);

// The paid round has ended. Only today's free check-ins suppress extension mail.
// 'new' opted out while the November job was running. 'evening' skips mornings.
const freeStart=messages.length, beforeDryRun=written.length;
const freeMorning=new Date('2026-12-22T17:00:00Z'),freeEvening=new Date('2026-12-23T03:00:00Z');
save('free-checkins/'+NOVEMBER+'/done/2026-12-22.json',{signupId:'done',signupCreatedAt:people[2].createdAt,date:'2026-12-22'});
save('free-checkins/'+NOVEMBER+'/returning/2026-12-22.json',{signupId:'returning',signupCreatedAt:'older-signup',date:'2026-12-22'});
save('payouts/'+NOVEMBER+'/returning.json',{signupCreatedAt:people[0].createdAt,sent:true});
const preview=await runReminders({now:new Date('2026-12-22T21:00:00Z'),dryRun:true,previewSlot:'evening'});
assert.equal(preview.cohorts[1].free,true);
assert.equal(preview.cohorts[1].eligible,2);
assert.equal(written.length,beforeDryRun);
assert.equal(messages.length,freeStart);
const freeJob=await runReminders({now:freeMorning});
assert.equal(freeJob.cohorts[0].phase,'ended');
assert.equal(freeJob.cohorts[1].eligible,1);
assert.equal(freeJob.cohorts[1].sent,1);
assert.equal(freeJob.cohorts[2].phase,'upcoming');
assert.equal((await runReminders({now:freeMorning})).cohorts[1].alreadySent,1);
save('free-checkins/'+NOVEMBER+'/returning/2026-12-22.json',{signupId:'returning',signupCreatedAt:people[0].createdAt,date:'2026-12-22'});
assert.equal((await runReminders({now:freeEvening})).cohorts[1].sent,1);
assert.equal((await runReminders({now:freeEvening})).cohorts[1].alreadySent,1);
assert.deepEqual(messages.slice(freeStart).map(m=>m.payload.to[0]),['returning@example.invalid','evening@example.invalid']);
for(const {payload,key} of messages.slice(freeStart)){
 assert.ok(key.includes(NOVEMBER+'-2026-12-22'));
 for(const body of [payload.text,payload.html]){
  assert.ok(body.includes('https://write.rayeschiller.com/cohort?cohort='+NOVEMBER));
  assert.ok(body.includes('free through December 31'));
  assert.ok(!body.includes('$')&&!body.includes(JANUARY));
 }
}
// Catch a last-second free check-in and opt-out during preparation on Dec 31.
changeAfterPreparation=path=>{
 if(path.endsWith('/returning.json'))save('free-checkins/'+NOVEMBER+'/returning/2026-12-31.json',{signupId:'returning',signupCreatedAt:people[0].createdAt,date:'2026-12-31'});
 if(path.endsWith('/evening.json'))save('preferences/'+NOVEMBER+'/evening.json',{email:false});
};
const lastFree=await runReminders({now:new Date('2027-01-01T03:00:00Z')});
assert.equal(lastFree.cohorts[1].eligible,3);
assert.equal(lastFree.cohorts[1].sent,1);
assert.equal(messages.at(-1).payload.to[0],'done@example.invalid');
assert.equal(lastFree.cohorts[2].phase,'upcoming');
changeAfterPreparation=null;
save('preferences/'+NOVEMBER+'/evening.json',{email:true,emailTiming:'evening'});

// January uses its own URLs and delivery records, and keeps November opt-outs.
for(const p of people){
 save(signupPath(p.id,JANUARY),p);
 save(paymentPath(p.id,JANUARY),{signupCreatedAt:p.createdAt,paid:p.paid,enrolled:p.enrolled});
}
const start=messages.length;
const january=await runReminders({now:new Date('2027-01-01T17:00:00Z')});
assert.equal(january.cohorts[1].phase,'ended');
assert.equal(january.cohorts[2].sent,2);
assert.deepEqual(messages.slice(start).map(m=>m.payload.to[0]),['returning@example.invalid','done@example.invalid']);
for(const {payload,key} of messages.slice(start)){
 assert.ok(payload.text.includes('/challenge?cohort='+JANUARY));
 assert.ok(payload.html.includes('/cohort?cohort='+JANUARY));
 assert.ok(payload.text.includes('$5')&&payload.html.includes('$5'));
 assert.ok(key.includes(JANUARY));
}
const januaryEvening=await runReminders({now:new Date('2027-01-02T03:00:00Z')});
assert.equal(januaryEvening.cohorts[2].sent,3);

// A late check-in changes only the writer's Day 30 closing copy. A late
// opt-out, lost enrollment, or admin pause prevents a scheduled send.
changeAfterPreparation = path => {
 if (path.endsWith('/returning.json')) save('checkins/'+JANUARY+'/returning/2027-01-30.json', {
  date:'2027-01-30', signupId:'returning', signupCreatedAt:people[0].createdAt
 });
 if (path.endsWith('/done.json')) save('preferences/'+JANUARY+'/done.json',{email:false});
 if (path.endsWith('/evening.json')) save(paymentPath('evening',JANUARY), {
  signupCreatedAt:people[4].createdAt, paid:true, enrolled:false
 });
};
const wrapUp = await runCohortReminders({cohort:JANUARY, now:new Date('2027-01-31T03:00:00Z')});
assert.equal(wrapUp.sent,1);
assert.equal(messages.at(-1).payload.subject,'YOU GUYS!! WE DID IT!!');
assert.deepEqual(messages.at(-1).payload.to,['returning@example.invalid']);
assert.doesNotMatch(messages.at(-1).payload.html,/last check-in/);
changeAfterPreparation = () => save('cohort-emails/'+JANUARY+'/7.json',{enabled:false});
const paused = await runCohortReminders({cohort:JANUARY, now:new Date('2027-01-07T17:00:00Z')});
assert.equal(paused.eligible,1);
assert.equal(paused.sent,0);
