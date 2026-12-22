import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {db,save,seedWriter,password} from './cohort-fixture.mjs';
import {FOUNDING,NOVEMBER,JANUARY,paymentPath,signupPath} from '../lib/cohorts.js';
import {createWelcomeLinkPreparer} from '../lib/welcome-link.js';

mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-27T20:00:00Z')});
const {getStore}=await import('../lib/store.js');
const {login,validateIdentity,makePasswordReset,activate}=await import('../lib/participant-store.js');
const {nextStatus,joinNext,personInCohort}=await import('../lib/next-cohort.js');
const {community,recordPayout,adminFinances}=await import('../lib/community-store.js');
const store=getStore();
const prepare=createWelcomeLinkPreparer({
  read:async path=>db.get(path), write:async()=>assert.fail('Renewals must reuse the login')
});
const skipped=await seedWriter('Sam Comic',1,{founding:true,november:'skipped'});
const requested=await seedWriter('Dee Writer',2,{founding:true,november:'requested'});
const inactive=await seedWriter('Bo Standup',3,{founding:true,november:'skipped'});
const optedOut='preferences/'+FOUNDING+'/'+skipped.id+'.json';
save(optedOut,{email:false,sms:false});
save(paymentPath(inactive.id),{paid:true,enrolled:false});
await recordPayout(skipped.id,{sent:true,expectedVersion:null,amountCents:15000},FOUNDING);
const original=[...db].filter(([key])=>!key.includes(JANUARY)&&!key.startsWith('funding-locks/'));

for(const writer of [skipped,requested]){
  assert.equal(db.get('accounts/'+writer.id+'.json').data.accountCohort,undefined);
  const byEmail=await login({type:'email',value:writer.email},password,JANUARY);
  assert.deepEqual(await login({type:'phone',value:writer.phone},password,JANUARY),byEmail);
  const person=await validateIdentity(byEmail);
  assert.equal(person.accountCohort,FOUNDING);
  const status=await nextStatus(person);
  assert.equal(status.foundingEnrolled,true);
  assert.equal(status.novemberEnrolled,false);
  assert.equal(status.requested,false);
  assert.equal(status.canJoin,true);
  await assert.rejects(personInCohort(person,NOVEMBER),{status:403});
  await store.add({...writer,source:'new'},JANUARY);
}
assert.deepEqual(await store.adminList(JANUARY),[]);
await assert.rejects(joinNext(inactive),{status:403});
const founder=await validateIdentity(await login({type:'email',value:skipped.email},password,JANUARY));
const requests=await Promise.all(Array.from({length:8},()=>joinNext(founder)));
assert.ok(requests.every(r=>r.requested&&!r.paid&&!r.enrolled));
const records=await store.adminList(JANUARY);
assert.equal(records.length,1);
const [record]=records;
assert.equal(record.id,skipped.id);
assert.equal(record.requestedAt,'2026-12-27T20:00:00.000Z');
assert.equal(record.accountCohort,FOUNDING);
assert.equal(record.renewedFrom,FOUNDING);
assert.equal(record.accountSignupCreatedAt,skipped.createdAt);
assert.equal((await adminFinances(FOUNDING)).records.find(r=>r.id===skipped.id).balanceCents,0);
assert.equal((await nextStatus(requested)).requested,false);
const first=await store.setPayment(skipped.id,true,null,JANUARY,'venmo');
const undo=await store.setPayment(skipped.id,false,first.paymentVersion,JANUARY);
assert.equal((await nextStatus(founder)).paid,false);
assert.equal((await nextStatus(founder)).requested,true);
const second=await store.setPayment(skipped.id,true,undo.paymentVersion,JANUARY,'venmo');
await store.setEnrollment(skipped.id,true,second.paymentVersion,JANUARY);
const january=await personInCohort(founder,JANUARY);
await store.remove(skipped.email,skipped.phone);
assert.equal((await validateIdentity({id:skipped.id,version:'demo'})).id,skipped.id);
const dashboard=await community(january,JANUARY);
assert.equal(dashboard.preferences.email,false);
assert.equal(dashboard.settlement.balanceCents,15000);
assert.equal(dashboard.records[0].written,0);
assert.equal((await joinNext(founder)).enrolled,true);
assert.deepEqual(await prepare({id:skipped.id,cohort:JANUARY,signup:january,origin:'https://example.invalid'}),
  {url:'https://example.invalid/challenge?cohort=january-2027',setup:false});
assert.deepEqual([...db].filter(([key])=>!key.includes(JANUARY)&&!key.startsWith('funding-locks/')),original);

// Older records can share a phone number. Never silently select a different writer.
save(signupPath(inactive.id),{...db.get(signupPath(inactive.id)).data,phone:skipped.phone});
await assert.rejects(login({type:'phone',value:skipped.phone},password,JANUARY),{status:401});
const reset=await makePasswordReset(skipped.email,JANUARY);
assert.equal(reset.id,skipped.id);
const identity=await activate(reset.id,reset.token,'updated demo password',true);
assert.equal((await nextStatus(await validateIdentity(identity))).enrolled,true);
await assert.rejects(activate(reset.id,reset.token,'replay demo password',true),{status:401});
await assert.rejects(login({type:'email',value:skipped.email},password,JANUARY),{status:401});
mock.timers.setTime(Date.parse('2027-01-01T08:00:00Z'));
await assert.rejects(joinNext(requested),{status:409});
assert.equal((await store.adminList(JANUARY)).length,1);
save(signupPath(skipped.id),{...skipped,createdAt:'2026-12-28T01:00:00Z'});
assert.equal(await validateIdentity(identity),null);
mock.timers.reset();
